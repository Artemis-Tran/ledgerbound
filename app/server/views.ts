/**
 * The read-only views of the app: the books and chapters, one chapter, and the Codex at a point.
 * Each view is plain JSON from the same functions that `lb` uses, so the app and the CLI never disagree.
 */
import { buildPlanIndex, comparePos, type PlanIndex, type Pos } from "../../src/anchors.ts";
import {
  appearanceAt,
  beatsSoFar,
  changesBefore,
  characterEntry,
  loreEntry,
  loreNamedIn,
  lastSeen,
  stagesSoFar,
} from "../../src/entries.ts";
import type { Issue } from "../../src/issues.ts";
import { loadProject, type Project } from "../../src/project.ts";
import { chapterKey, fold, loadRecord, parsePoint, type Where } from "../../src/record.ts";
import { readVerify, runReport } from "../../src/run.ts";

export interface Loaded {
  project: Project;
  index: PlanIndex;
  issues: Issue[];
}

/** Loads the novel repo at `root`. Throws when it is not one. */
export function load(root: string): Loaded {
  const { project, issues } = loadProject(root);
  if (!project) throw new Error(issues.map((i) => i.message).join("; ") || `${root} is not a novel repo`);
  const index = buildPlanIndex(project, issues);
  return { project, index, issues };
}

const point = (book: number, chapter: number) => chapterKey(book, chapter);

/** The books, and for each chapter its title and stage. */
export function overview({ project }: Loaded) {
  const numbers = [...new Set([...project.chapters.keys(), ...project.prose.keys()])].sort((a, b) => a - b);
  const books = numbers.map((book) => {
    const plans = project.chapters.get(book) ?? [];
    const prose = project.prose.get(book) ?? [];
    const stages = new Map(plans.length ? runReport(project, book, { write: false }).chapters.map((c) => [c.chapter, c.stage]) : []);
    const chapters = [...new Set([...plans.map((p) => p.data.chapter), ...prose.map((p) => p.data.chapter)])]
      .sort((a, b) => a - b)
      .map((chapter) => {
        const plan = plans.find((p) => p.data.chapter === chapter);
        const text = prose.find((p) => p.data.chapter === chapter);
        return {
          point: point(book, chapter),
          book,
          chapter,
          title: text?.data.title ?? plan?.data.title ?? null,
          stage: stages.get(chapter) ?? (text?.data.status === "approved" ? "done" : "planned"),
          written: Boolean(text),
        };
      });
    return { book, title: project.books.get(book)?.data.title ?? null, chapters };
  });
  return { title: project.bible?.data.title ?? null, books };
}

/** One chapter: the prose, its memory, and the findings that are still open. */
export function chapterView({ project }: Loaded, book: number, chapter: number) {
  const plan = project.chapters.get(book)?.find((p) => p.data.chapter === chapter);
  const text = project.prose.get(book)?.find((p) => p.data.chapter === chapter);
  if (!plan && !text) return undefined;
  const memory = project.memory.get(book)?.find((m) => m.data.chapter === chapter);
  const verify = readVerify(project.root, book, chapter);
  return {
    point: point(book, chapter),
    book,
    chapter,
    title: text?.data.title ?? plan?.data.title ?? null,
    status: text?.data.status ?? null,
    prose: text?.body.trim() ?? null,
    plan: plan ? { pov: project.characters.find((c) => c.data.id === plan.data.pov)?.data.name ?? plan.data.pov, job: plan.data.job, ending: plan.data.ending } : null,
    memory: memory
      ? { summary: memory.data.summary, changed: memory.data.changed, openQuestions: memory.data.open_questions, appeared: memory.data.appeared }
      : null,
    findings: verify?.open ?? [],
  };
}

/**
 * The point as a position at the start of the chapter. With no point: "so far", the start of the chapter after the
 * last one written, so the plans of the chapters not written yet stay out. With no chapter written: the start of the story.
 */
function at(project: Project, pointText: string | undefined): { where: Where; pos: Pos; book: number; chapter: number } {
  let p = pointText ? parsePoint(pointText) : undefined;
  if (!p) {
    const last = [...project.prose.values()].flat().sort((a, b) => a.data.book - b.data.book || a.data.chapter - b.data.chapter).at(-1);
    p = last ? { book: last.data.book, chapter: last.data.chapter + 1, index: 0 } : { book: Math.min(1, ...project.chapters.keys()), chapter: 1, index: 0 };
  }
  return { where: { book: p.book, chapter: p.chapter, index: 0 }, pos: [p.book, p.chapter, 0], book: p.book, chapter: p.chapter };
}

/** Each approved chapter before the point, with the IDs that its prose or memory names. */
function chaptersBefore(project: Project, pos: Pos) {
  return [...project.prose.values()]
    .flat()
    .filter((c) => comparePos([c.data.book, c.data.chapter, 0], pos) < 0)
    .sort((a, b) => a.data.book - b.data.book || a.data.chapter - b.data.chapter);
}

/**
 * The Codex at the start of a chapter (or after everything): each character, lore entry and thread as the story stands
 * there, and the record. Nothing from a later chapter is in it, so the author can read it without spoilers.
 */
export function codex(loaded: Loaded, pointText?: string) {
  const { project, index } = loaded;
  const { where, pos, book, chapter } = at(project, pointText);
  const before = chaptersBefore(project, pos);
  const memories = [...project.memory.values()].flat().filter((m) => comparePos([m.data.book, m.data.chapter, 0], pos) < 0);
  const name = (id: string) => project.characters.find((c) => c.data.id === id)?.data.name ?? id;
  const b = book;
  const ch = chapter;

  const characters = project.characters.map((c) => {
    const d = c.data;
    const appearances = memories.filter((m) => m.data.appeared.includes(d.id)).map((m) => point(m.data.book, m.data.chapter));
    return {
      id: d.id,
      name: d.name,
      role: d.role,
      aliases: d.aliases,
      body: c.body.trim(),
      want: d.want ?? null,
      need: d.need ?? null,
      lie: d.lie ?? null,
      wound: d.wound ?? null,
      contradiction: d.contradiction ?? null,
      appearance: appearanceAt(index, c, b, ch),
      voice: d.voice,
      beats: beatsSoFar(project, c, b, ch).map((x) => ({ book: x.book, act: x.act, beat: x.beat })),
      changes: changesBefore(index, characterEntry(c), b, ch).map((x) => ({ since: x.label, text: x.text })),
      relationships: [...project.relationships]
        .filter(([, r]) => r.data.between.includes(d.id))
        .map(([id, r]) => {
          const other = r.data.between.find((x) => x !== d.id) ?? d.id;
          const stages = stagesSoFar(project, id, r, b, ch);
          return { id, with: other, withName: name(other), romance: r.data.romance ?? false, now: stages.at(-1)?.state ?? null };
        }),
      lastSeen: lastSeen(project, d.id, book, chapter) ?? null,
      appearances,
    };
  });

  // Which lore each chapter names: once per chapter, not once per entry and chapter, which is slow on a long novel.
  const named = before.map((c) => ({ point: point(c.data.book, c.data.chapter), ids: new Set(loreNamedIn(project, c.body)) }));
  const lore = [...project.lore].map(([id, e]) => {
    const entry = loreEntry(id, e);
    return {
      id,
      title: e.data.title,
      category: e.data.category,
      aliases: e.data.aliases,
      body: e.body.trim(),
      changes: changesBefore(index, entry, b, ch).map((x) => ({ since: x.label, text: x.text })),
      chapters: named.filter((c) => c.ids.has(id)).map((c) => c.point),
    };
  });

  const resolved = (ref: string) => {
    const r = index.resolve(ref);
    return "error" in r ? undefined : r.pos;
  };
  const threads = project.threads.data.map((t) => {
    const plant = resolved(t.plant);
    const payoff = resolved(t.payoff);
    const state = plant && comparePos(plant, pos) >= 0 ? "not-yet" : payoff && comparePos(payoff, pos) < 0 ? "paid-off" : "open";
    return { id: t.id, kind: t.kind, summary: t.summary, plant: t.plant, beats: t.beats, payoff: t.payoff, state };
  });

  const f = fold(project, loadRecord(project.root), where, { staged: false });
  const record = {
    day: f.state.day ?? null,
    time: f.state.time ?? null,
    entities: Object.entries(f.state.entities).map(([id, e]) => ({ id, type: e.type, name: e.name, fields: e.fields })),
  };

  return { point: pointText ? point(book, chapter) : null, characters, lore, threads, record };
}
