/**
 * The Inbox: each place where the work waits for the author, and the author's answers.
 *
 * The app answers; the skills act. An approval runs `lb approve`, as the skill would after "approve". A tic-pass answer
 * goes into the pass's state file, and the tic-pass skill applies it when it continues the pass (skills/tic-pass).
 */
import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listChanges } from "../../src/changes.ts";
import { firstPlannedBook, gate, isOn, status } from "../../src/checkpoints.ts";
import { parsePoint } from "../../src/record.ts";
import { readVerify, runReport } from "../../src/run.ts";
import type { Checkpoint } from "../../src/schemas.ts";
import { validateProject } from "../../src/validate.ts";
import { currentLock } from "./lock.ts";
import type { Loaded } from "./views.ts";

const CLI = new URL("../../src/cli.ts", import.meta.url).pathname;
export const TIC_DIR = "runs/tic-pass";

/** What each checkpoint's approval covers, in the author's words. */
const COVERS: Record<Checkpoint, string> = {
  bible: "the story bible: premise, tone, the rules of the world",
  world: "the lore entries",
  "series-plan": "the series plan",
  "book-plan": "the book plan",
  "character-arcs": "the character arcs",
  "chapter-plans": "the chapter plans",
  "voice-sample": "the voice sample",
  "chapter-1": "chapter 1, as written and checked",
  replan: "the replan of the chapters ahead",
};

export interface TicState {
  tic: string;
  range: string;
  chapters: { point: string; state: "revising" | "waiting" | "done"; round: number; batch: number }[];
  /** The author's answers from the app, by batch number. */
  answers?: Record<string, TicAnswer>;
}

export type TicAnswer = ({ restore: number[] } | { strictness: string }) & { saved: string };

export type InboxItem =
  | { kind: "approve"; checkpoint: Checkpoint; covers: string; files: string[] }
  | { kind: "blocked"; point: string; title: string | null; note: string | null; errors: { rule: string; line?: number; problem: string; quote?: string }[] }
  | { kind: "tic-pass"; slug: string; tic: string; batch: number; points: string[]; strictness: string | null; answer: TicAnswer | null };

function ticStates(root: string): [string, TicState][] {
  const dir = join(root, TIC_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .flatMap((f): [string, TicState][] => {
      try {
        const s = JSON.parse(readFileSync(join(dir, f), "utf8")) as TicState;
        return Array.isArray(s.chapters) ? [[f.slice(0, -5), s]] : [];
      } catch {
        return [];
      }
    });
}

/** The first line of `## Strictness` in the calibration file. */
function strictnessOf(root: string, slug: string): string | null {
  const file = join(root, TIC_DIR, `${slug}.md`);
  if (!existsSync(file)) return null;
  const m = /^## Strictness\s*\n+(.+)$/m.exec(readFileSync(file, "utf8"));
  return m ? m[1].trim() : null;
}

/** The points of a waiting batch, in the order of the state file: the order that gives the numbers. */
export function batchPoints(state: TicState, batch: number): string[] {
  return state.chapters.filter((c) => c.batch === batch && c.state === "waiting").map((c) => c.point);
}

export function readTicState(root: string, slug: string): TicState | undefined {
  return ticStates(root).find(([s]) => s === slug)?.[1];
}

export function inbox({ project }: Loaded) {
  const issues = validateProject(project);
  const items: InboxItem[] = [];

  const s = status(project, issues);
  const waiting = s.checkpoints.find((g) => !g.cleared);
  const replan = gate(project, issues, "replan");
  const draftGates = [waiting, replan.state === "draft" && isOn(project, "replan") ? replan : undefined];
  for (const g of draftGates) {
    if (!g || g.state !== "draft" || g.cleared) continue;
    // Chapter 1 waits for the author only once it has passed its checks.
    if (g.checkpoint === "chapter-1") {
      const book = firstPlannedBook(project);
      if (runReport(project, book, { write: false }).chapters.find((c) => c.chapter === 1)?.stage !== "reviewed") continue;
    }
    const files = g.reason.replace(/^waiting for user approval: /, "").split(", ").filter(Boolean);
    items.push({ kind: "approve", checkpoint: g.checkpoint, covers: COVERS[g.checkpoint], files });
  }

  for (const book of [...project.chapters.keys()].sort((a, b) => a - b)) {
    for (const c of runReport(project, book, { write: false }).chapters) {
      if (c.stage !== "blocked") continue;
      const prose = project.prose.get(book)?.find((p) => p.data.chapter === c.chapter);
      const plan = project.chapters.get(book)?.find((p) => p.data.chapter === c.chapter);
      const open = readVerify(project.root, book, c.chapter)?.open ?? [];
      items.push({
        kind: "blocked",
        point: `${book}.${String(c.chapter).padStart(2, "0")}`,
        title: prose?.data.title ?? plan?.data.title ?? null,
        note: c.note ?? null,
        errors: open.filter((f) => f.severity === "error"),
      });
    }
  }

  for (const [slug, state] of ticStates(project.root)) {
    const batches = [...new Set(state.chapters.filter((c) => c.state === "waiting").map((c) => c.batch))].sort((a, b) => a - b);
    for (const batch of batches) {
      items.push({
        kind: "tic-pass",
        slug,
        tic: state.tic,
        batch,
        points: batchPoints(state, batch),
        strictness: strictnessOf(project.root, slug),
        answer: state.answers?.[String(batch)] ?? null,
      });
    }
  }

  return { items, lock: currentLock(project.root) ?? null };
}

/** The numbered before-and-after list of a waiting batch: the same list, and the same numbers, as `lb changes`. */
export function ticBatch({ project }: Loaded, slug: string, batch: number) {
  const state = readTicState(project.root, slug);
  if (!state) return undefined;
  const points = batchPoints(state, batch);
  if (!points.length) return undefined;
  const list = listChanges(
    project,
    points.map((p) => {
      const w = parsePoint(p)!;
      return { book: w.book, chapter: w.chapter };
    }),
  );
  const title = (point: string) => {
    const w = parsePoint(point)!;
    return project.prose.get(w.book)?.find((c) => c.data.chapter === w.chapter)?.data.title ?? null;
  };
  return {
    slug,
    tic: state.tic,
    batch,
    strictness: strictnessOf(project.root, slug),
    answer: state.answers?.[String(batch)] ?? null,
    chapters: list.chapters.map((c) => ({ point: c.point, title: title(c.point), count: c.count })),
    changes: list.changes,
    total: list.total,
  };
}

export const STRICTNESS = ["light", "medium", "strict"] as const;

/** Checks an answer against the batch, and writes it into the state file. Throws with a message for the author. */
export function saveTicAnswer(loaded: Loaded, slug: string, batch: number, body: unknown): TicAnswer {
  const b = ticBatch(loaded, slug, batch);
  if (!b) throw new Error(`no waiting batch ${batch} in the tic pass ${slug}`);
  const input = (body ?? {}) as { restore?: unknown; strictness?: unknown };
  let answer: TicAnswer;
  if (input.strictness !== undefined) {
    if (!STRICTNESS.includes(input.strictness as (typeof STRICTNESS)[number])) throw new Error(`strictness must be one of ${STRICTNESS.join(", ")}`);
    answer = { strictness: input.strictness as string, saved: new Date().toISOString() };
  } else {
    const restore = input.restore;
    if (!Array.isArray(restore) || !restore.every((n) => Number.isInteger(n) && n >= 1 && n <= b.total)) {
      throw new Error(`restore must be a list of change numbers from 1 to ${b.total}`);
    }
    answer = { restore: [...new Set(restore as number[])].sort((x, y) => x - y), saved: new Date().toISOString() };
  }
  const file = join(loaded.project.root, TIC_DIR, `${slug}.json`);
  const state = JSON.parse(readFileSync(file, "utf8")) as TicState;
  state.answers = { ...state.answers, [String(batch)]: answer };
  writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
  return answer;
}

/** Runs `lb approve <checkpoint>` in the novel repo, as the skill does after the author approves. */
export function approveCheckpoint(root: string, checkpoint: string): Promise<{ ok: boolean; message: string }> {
  if (!(checkpoint in COVERS)) return Promise.resolve({ ok: false, message: `no checkpoint ${checkpoint}` });
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, "approve", checkpoint], { cwd: root, encoding: "utf8" }, (err, stdout, stderr) => {
      resolve({ ok: !err, message: (stdout || stderr).trim() });
    });
  });
}
