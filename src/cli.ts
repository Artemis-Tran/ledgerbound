/**
 * `lb`: the deterministic CLI of Ledgerbound. It exits 1 when a check fails, so a skill can use it as a gate.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { buildBrief, phraseLog } from "./brief.ts";
import { changedRanges } from "./changed.ts";
import { applyChanges, changesMarkdown, listChanges, shelve, spreadExamples } from "./changes.ts";
import { parseArgs } from "node:util";
import { buildPlanIndex } from "./anchors.ts";
import { approve, currentBook, firstPlannedBook, gate, isOn, status } from "./checkpoints.ts";
import { Claims, compareClaims, unplaced } from "./claims.ts";
import { buildEpub } from "./export/epub.ts";
import { importBook } from "./import.ts";
import { initProject } from "./init.ts";
import { currentLock, describeLock, freeLock, takeLock } from "./lock.ts";
import { splitFrontmatter } from "./frontmatter.ts";
import { formatIssues, hasErrors, type Issue } from "./issues.ts";
import { findProjectRoot, lintFile } from "./lint/index.ts";
import { characterText, charactersNamedIn, entryText, lastSeen, loreEntry, loreNamedIn } from "./entries.ts";
import { loadProject, pad2, type Project } from "./project.ts";
import { chapterKey, chapterPath, checkDelta, commitChapter, fold, loadRecord, parsePoint, type Where } from "./record.ts";
import { callbacksTo } from "./callbacks.ts";
import { takeCensus, takeLintCensus } from "./census.ts";
import { measureDialogue } from "./lint/index.ts";
import { discardChapter, reopenChapters } from "./reopen.ts";
import { changeBooks, changeStructure, type StructureOp } from "./structure.ts";
import { RULES } from "./rules.ts";
import { readVerify, roundCopyPath, runReport, verifyPath } from "./run.ts";
import { type Census, type Checkpoint, CHECKPOINTS } from "./schemas.ts";
import { validateProject } from "./validate.ts";

const HELP = `lb: the Ledgerbound CLI. Run it inside a novel repo (or pass --dir).

  lb init [dir] --title T [--format series|standalone]   make a novel repo
  lb status [--json]                     checkpoints and the next step
  lb validate [bible|plan|all] [--json]  check the files and their references (exit 1 on error)
  lb gate <checkpoint> [--book N]        exit 0 when the checkpoint is cleared
  lb approve <checkpoint> [--book N]     mark the checkpoint's files approved (only after the user approves)
  lb lint <file...> [--lines A-B] [--corpus DIR] [--before FILE] [--json]
                                         deterministic prose checks (exit 1 on an unwaived error);
                                         --before: a rule with more findings than in FILE is an error
  lb rules [--json]                      the rule IDs of guidelines/writing.md
  lb lore <file> [--json]                the lore entries that a prose file names by ID, title or alias,
                                         each as it is at the start of that chapter
  lb lore <id> --at <point> [--json]     one lore entry as it is at the start of a chapter
  lb who <file> [--json]                 the characters that a prose file names by ID, name, alias or a
                                         part of the name, each as it is at the start of that chapter
  lb who <id> --at <point> [--json]      one character as it is at the start of a chapter: who it is,
                                         its arc so far, its voice card, its record state and the chapter it was last seen
  lb phrases <file|point> [--json]      the phrase log of the book before a chapter: the similes, images,
                                         gestures, deadpan lines and ending types that the chapter must not use again
  lb where                               the ledgerbound folder (reference/, examples/)
  lb lock [--json]                       who holds the lock of the novel repo (runs/app.lock), if anyone
  lb lock take <what> --by <skill>       take the lock before a skill writes (exit 1 when another run holds it);
                                         take it again to say the skill is still at work
  lb lock free --by <skill>              free the lock when the skill ends or stops
  lb import <manuscript> [--book N] [--heading REGEX] [--dry-run] [--json]
                                         split the Markdown or plain-text manuscript of a book written
                                         without Ledgerbound into books/NN/chapters/ (default book 1)

Generation (a point is 1.07 = book 1, chapter 7):
  lb run [--book N] [--json]             the stage of each chapter, and the next step
  lb brief <point>                       write the context brief to runs/briefs/
  lb delta <point> [--json]              check the staged delta of a chapter (exit 1 on error)
  lb fold [point] [--entity ID] [--committed] [--json]
                                         the state at a point: 1.07 = end of chapter 7, 1.07.0 = its start
  lb claims <point> <claims.json> [--json]
                                         compare the prose's claims with the fold (exit 1 on a mismatch);
                                         each claim moves to the line where its quote is now
  lb changed <point> [--since K] [--json]
                                         the lines that changed since the last verify round, or since round K
                                         (runs/verify/NN-MM.rK.md)
  lb changes <point>... [--since K] [--out FILE] [--json]
                                         each changed sentence since the last verify round, before and after, numbered
                                         across the chapters (the shelf of a tic pass when it exists, else the chapter)
  lb changes <point> --shelve [--json]   a tic pass: move the revision to runs/verify/NN-MM.proposed.md, and put the
                                         round copy back in books/ until the user answers
  lb changes <point>... --apply [--restore N,N] [--json]
                                         write the shelved chapters, with the words of those numbers from the round copy
  lb commit <point> [--json]             append a verified chapter's delta to the ledger and approve it
  lb reopen <point> [--dry-run] [--json] a deep revision: the ledger entries of this chapter and of every later
                                         chapter go back to staged deltas, and those chapters back to draft
  lb chapter insert <point> [--dry-run] [--json]
  lb chapter remove <point> [--dry-run] [--json]
  lb chapter move <point> <to> [--dry-run] [--json]
                                         in a story change: insert, remove or move a chapter that is not approved,
                                         and renumber the later chapters, their files and each point reference
  lb book insert <N> [--dry-run] [--json]
  lb book remove <N> [--dry-run] [--json]
  lb book move <N> <to> [--dry-run] [--json]
                                         in a story change: insert, remove or move a book with no approved
                                         chapter, and renumber the later books, their folders and each reference
  lb callbacks <point> [--json]          the later chapters that refer back to a chapter (the callbacks of their
                                         memory files), and the memory files after it that have no callbacks yet
  lb census <regex>... [--book N] [--json]
  lb census --lint <rule> [--book N] [--json]
  lb census --finding <id> [--book N] [--json]
                                         each place of a pattern in the prose of a book, by chapter and line (case
                                         does not matter); --lint counts the findings of a lint rule (a quip chain);
                                         --finding takes the regexes or the lint rule and the limit of a review
                                         finding, and exits 1 while the census is over its limit
  lb dialogue [file...] [--book N] [--json]
                                         the shape of the dialogue of each chapter of a book, or of any prose
                                         files: turns, median turn length, short and long turns, the longest run
                                         of short turns, quip chains and echo toppers
  lb discard <point> [--dry-run] [--json]
                                         delete the prose, staged delta, memory, brief and verify files of a
                                         chapter that is not approved; its plan stays, and it is written again

Publishing:
  lb export [--book N] [--draft] [--out FILE] [--json]
                                         the book as an EPUB file (default exports/NN-<title>.epub);
                                         needs books/NN/publish.yaml and every chapter approved, or --draft

Checkpoints: ${CHECKPOINTS.join(", ")}`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    json: { type: "boolean", default: false },
    dir: { type: "string" },
    book: { type: "string" },
    title: { type: "string" },
    format: { type: "string" },
    lines: { type: "string" },
    corpus: { type: "string" },
    before: { type: "string" },
    entity: { type: "string" },
    committed: { type: "boolean", default: false },
    draft: { type: "boolean", default: false },
    out: { type: "string" },
    at: { type: "string" },
    heading: { type: "string" },
    "dry-run": { type: "boolean", default: false },
    finding: { type: "string" },
    lint: { type: "string" },
    since: { type: "string" },
    shelve: { type: "boolean", default: false },
    apply: { type: "boolean", default: false },
    restore: { type: "string" },
    by: { type: "string" },
    help: { type: "boolean", short: "h", default: false },
  },
});

const [command, ...args] = positionals;
const out = (human: string, json: unknown) => console.log(values.json ? JSON.stringify(json, null, 2) : human);

function fail(message: string): never {
  console.error(`lb: ${message}`);
  process.exit(2);
}

function load(): { project: Project; issues: Issue[] } {
  const root = values.dir ? resolve(values.dir) : findProjectRoot(process.cwd());
  if (!root) fail("no project.yaml here or in a parent folder. Run `lb init` first, or pass --dir.");
  const { project, issues } = loadProject(root);
  if (!project) {
    out(formatIssues(issues), { ok: false, issues });
    process.exit(1);
  }
  return { project, issues: [...issues, ...validateProject(project)] };
}

function checkpointArg(): Checkpoint {
  const cp = args[0] as Checkpoint;
  if (!CHECKPOINTS.includes(cp)) fail(`unknown checkpoint '${args[0] ?? ""}'. Use one of: ${CHECKPOINTS.join(", ")}`);
  return cp;
}

const bookArg = (project: Project) => (values.book ? Number(values.book) : currentBook(project));

function chapterArg(i = 0): { book: number; chapter: number } {
  const w = args[i] ? parsePoint(args[i]) : undefined;
  if (!w || Number.isFinite(w.index)) fail(`give a chapter as a point like 1.07, not '${args[i] ?? ""}'`);
  return { book: w.book, chapter: w.chapter };
}

/** Commits a chapter: its lint must pass (unless its verify record accepts the open errors), then its delta goes to the ledger. */
function commit(project: Project, book: number, chapter: number) {
  const lint = lintFile(join(project.root, chapterPath(book, chapter)));
  const accepted = readVerify(project.root, book, chapter)?.accepted === true;
  const blocking: Issue[] = lint.findings
    .filter(() => !accepted)
    .filter((f) => f.severity === "error" && !f.waived)
    .map((f) => ({ code: `lint.${f.rule}`, severity: "error", file: lint.file, path: `line ${f.line}`, message: f.message }));
  const r = commitChapter(project, loadRecord(project.root), book, chapter, blocking);
  const human = r.ok
    ? `Committed ${book}.${String(chapter).padStart(2, "0")}: ${r.committed} entr${r.committed === 1 ? "y" : "ies"} appended to ledger.jsonl.${r.replan.length ? `\nREPLAN NEEDED: a later target cannot be reached:\n${r.replan.map((x) => `  ${x}`).join("\n")}` : ""}`
    : `NOT committed:\n${formatIssues(r.issues)}`;
  out(human, r);
  process.exit(r.ok ? 0 : 1);
}

switch (command) {
  case "init": {
    const format = (values.format ?? "series") as "series" | "standalone";
    if (format !== "series" && format !== "standalone") fail("--format must be series or standalone");
    if (!values.title) fail("--title is required");
    const dir = resolve(args[0] ?? ".");
    const created = initProject(dir, values.title, format);
    out(`Created in ${dir}:\n${created.map((c) => `  ${c}`).join("\n") || "  (nothing: all files exist)"}`, { dir, created });
    break;
  }

  case "import": {
    if (!args[0]) fail("give the manuscript: lb import book-1.md");
    if (!existsSync(args[0])) fail(`'${args[0]}' does not exist`);
    let heading: RegExp | undefined;
    try {
      heading = values.heading ? new RegExp(values.heading, "i") : undefined;
    } catch {
      fail(`--heading '${values.heading}' is not a valid regular expression`);
    }
    const { project } = load();
    const book = values.book ? Number(values.book) : 1;
    if (!Number.isInteger(book) || book < 1) fail("--book must be a book number like 1");
    const r = importBook(project, book, readFileSync(args[0], "utf8"), { heading, dryRun: values["dry-run"] });
    const rows = r.chapters.map((c) => `  ${c.file}  ${String(c.words).padStart(6)} words  ${c.heading}${c.title && c.title !== c.heading ? ` → title "${c.title}"` : ""}`);
    const human = [
      r.ok ? `${values["dry-run"] ? "Would import" : "Imported"} book ${book}: ${r.chapters.length} chapter(s).` : `NOT imported:\n${r.errors.map((e) => `  ERROR ${e}`).join("\n")}`,
      rows.join("\n"),
      r.warnings.map((w) => `WARN ${w}`).join("\n"),
      r.next ? `Next: ${r.next}` : "",
    ];
    out(human.filter(Boolean).join("\n"), r);
    process.exit(r.ok ? 0 : 1);
  }

  case "validate": {
    const { issues } = load();
    const scope = args[0] ?? "all";
    const bibleFiles = ["project.yaml", "bible.md", "schema.yaml", "facts.yaml"];
    const shown =
      scope === "all" ? issues : scope === "bible" ? issues.filter((i) => bibleFiles.includes(i.file)) : scope === "plan" ? issues.filter((i) => !bibleFiles.includes(i.file)) : fail("scope must be bible, plan or all");
    out(formatIssues(shown), { ok: !hasErrors(shown), issues: shown });
    process.exit(hasErrors(shown) ? 1 : 0);
  }

  case "status": {
    const { project, issues } = load();
    const s = status(project, issues);
    if (s.checkpoints.every((g) => g.cleared)) s.next = runReport(project, s.book).next.step;
    const rows = s.checkpoints.map((g) => `  ${g.cleared ? "✔" : "·"} ${g.checkpoint.padEnd(15)} ${(g.on ? "on" : "off").padEnd(4)} ${g.state.padEnd(9)} ${g.reason}`);
    out(`Mode: ${s.mode}. Current book: ${s.book}.\n${rows.join("\n")}\n\nNext: ${s.next}`, s);
    break;
  }

  case "gate": {
    const cp = checkpointArg();
    const { project, issues } = load();
    const g = gate(project, issues, cp, bookArg(project));
    out(`${g.cleared ? "CLEARED" : "BLOCKED"} ${cp}: ${g.reason}${g.errors.length ? `\n${formatIssues(g.errors)}` : ""}`, g);
    process.exit(g.cleared ? 0 : 1);
  }

  case "approve": {
    const cp = checkpointArg();
    const { project, issues } = load();
    if (cp === "chapter-1") commit(project, firstPlannedBook(project), 1);
    const g = approve(project, issues, cp, bookArg(project));
    const ok = g.state === "approved";
    out(ok ? `Approved ${cp}.` : `NOT approved ${cp}: ${g.reason}${g.errors.length ? `\n${formatIssues(g.errors)}` : ""}`, g);
    process.exit(ok ? 0 : 1);
  }

  case "lint": {
    if (args.length === 0) fail("give at least one file");
    let lines: [number, number] | undefined;
    if (values.lines) {
      const m = /^(\d+)-(\d+)$/.exec(values.lines);
      if (!m) fail("--lines must look like 40-52");
      lines = [Number(m[1]), Number(m[2])];
    }
    const results = args.map((f) => lintFile(f, { lines, corpusDir: values.corpus, before: values.before }));
    const blocking = results.flatMap((r) => r.findings.filter((f) => f.severity === "error" && !f.waived));
    const human = results
      .map(
        (r) =>
          `${r.file} (${r.words} words): ${r.findings.length} finding(s)\n` +
          r.findings.map((f) => `  ${String(f.line).padStart(4)} ${f.waived ? "WAIVED" : f.severity.toUpperCase()} ${f.rule}: ${f.message}\n        "${f.text}"`).join("\n"),
      )
      .join("\n");
    out(human, { ok: blocking.length === 0, errors: blocking.length, results });
    process.exit(blocking.length ? 1 : 0);
  }

  case "lore": {
    if (!args[0]) fail("give a prose file (lb lore books/01/chapters/07.md) or an entry ID (lb lore harvest-day --at 1.07)");
    const { project } = load();
    const index = buildPlanIndex(project, []);
    const view = (id: string, book: number, chapter: number) => {
      const e = project.lore.get(id)!;
      return { id, title: e.data.title, file: e.file, text: entryText(index, loreEntry(id, e), book, chapter) };
    };
    if (project.lore.has(args[0])) {
      const w = values.at ? parsePoint(values.at) : undefined;
      if (!w || Number.isFinite(w.index)) fail("give the chapter with --at, as a point like 1.07");
      const e = view(args[0], w.book, w.chapter);
      out(`# ${e.title} (${e.file}, at the start of ${values.at})\n\n${e.text}`, e);
      break;
    }
    if (!existsSync(args[0])) fail(`'${args[0]}' is not a file or a lore entry ID`);
    const { data, body } = splitFrontmatter(readFileSync(args[0], "utf8"));
    const { book, chapter } = (data ?? {}) as { book?: unknown; chapter?: unknown };
    if (typeof book !== "number" || typeof chapter !== "number") fail(`${args[0]} has no book and chapter in its frontmatter`);
    const entries = loreNamedIn(project, body).map((id) => view(id, book, chapter));
    out(
      `${args[0]} names ${entries.length} lore entr${entries.length === 1 ? "y" : "ies"}.${entries.map((e) => `\n\n## ${e.title} (${e.file})\n\n${e.text}`).join("")}`,
      { file: args[0], entries },
    );
    break;
  }

  case "who": {
    if (!args[0]) fail("give a prose file (lb who books/01/chapters/07.md) or a character ID (lb who sabine --at 1.07)");
    const { project } = load();
    const index = buildPlanIndex(project, []);
    const rec = loadRecord(project.root);
    const view = (id: string, book: number, chapter: number) => {
      const c = project.characters.find((x) => x.data.id === id);
      const state = fold(project, rec, { book, chapter, index: 0 }).state.entities[id];
      if (!c && !state) return undefined;
      const record = state ? { name: state.name, ...state.fields, beliefs: state.beliefs } : null;
      const text = c ? characterText(project, index, c, book, chapter) : "";
      return { id, name: c?.data.name ?? state!.name, role: c?.data.role ?? null, file: c?.file ?? null, text, voice: c?.data.voice ?? null, last_seen: lastSeen(project, id, book, chapter) ?? null, record };
    };
    const human = (v: NonNullable<ReturnType<typeof view>>, at: string) =>
      [
        `# ${v.name} (${v.file ?? "no character file"}, at the start of ${at})`,
        v.text,
        `Last seen: ${v.last_seen ?? "not yet"}.`,
        `Record:\n${v.record ? JSON.stringify(v.record, null, 2) : "(no entity yet)"}`,
      ]
        .filter(Boolean)
        .join("\n\n");
    if (!existsSync(args[0])) {
      const w = values.at ? parsePoint(values.at) : undefined;
      if (!w || Number.isFinite(w.index)) fail("give the chapter with --at, as a point like 1.07");
      const v = view(args[0], w.book, w.chapter) ?? fail(`'${args[0]}' is not a file, a character file or an entity at the start of ${values.at}`);
      out(human(v, values.at!), v);
      break;
    }
    const { data, body } = splitFrontmatter(readFileSync(args[0], "utf8"));
    const { book, chapter } = (data ?? {}) as { book?: unknown; chapter?: unknown };
    if (typeof book !== "number" || typeof chapter !== "number") fail(`${args[0]} has no book and chapter in its frontmatter`);
    const characters = charactersNamedIn(project, body).flatMap((id) => view(id, book, chapter) ?? []);
    const at = `${book}.${String(chapter).padStart(2, "0")}`;
    out(`${args[0]} names ${characters.length} character(s).${characters.map((v) => `\n\n${human(v, at)}`).join("")}`, { file: args[0], characters });
    break;
  }

  case "phrases": {
    if (!args[0]) fail("give a prose file (lb phrases books/01/chapters/07.md) or a chapter (lb phrases 1.07)");
    let at: { book: number; chapter: number };
    if (existsSync(args[0])) {
      const { book, chapter } = (splitFrontmatter(readFileSync(args[0], "utf8")).data ?? {}) as { book?: unknown; chapter?: unknown };
      if (typeof book !== "number" || typeof chapter !== "number") fail(`${args[0]} has no book and chapter in its frontmatter`);
      at = { book, chapter };
    } else at = chapterArg();
    const { project } = load();
    const log = phraseLog(project, at.book, at.chapter);
    const list = (title: string, xs: string[]) => `## ${title}\n\n${xs.length ? xs.map((x) => `- ${x}`).join("\n") : "(none)"}`;
    out(
      [
        `# Phrase log of book ${at.book} before chapter ${at.chapter} (${log.ending_types.length} chapters)`,
        list("Similes", log.similes),
        list("Images", log.images),
        ...Object.entries(log.gestures).map(([who, gs]) => list(`Gestures: ${who}`, gs)),
        list(`Deadpan category lines (${log.deadpan.length} of at most 2)`, log.deadpan),
        list("Ending types", log.ending_types),
      ].join("\n\n"),
      { book: at.book, chapter: at.chapter, ...log },
    );
    break;
  }

  case "rules": {
    out(RULES.map((r) => `${r.id.padEnd(28)} §${r.section.padEnd(5)} ${r.check.join("+").padEnd(11)} ${(r.max ?? "").padEnd(5)} ${r.summary}`).join("\n"), RULES);
    break;
  }

  case "lock": {
    // Before `lb init` there is no project.yaml yet: then the lock is in this folder, where the novel repo will be.
    const root = values.dir ? resolve(values.dir) : (findProjectRoot(process.cwd()) ?? process.cwd());
    // A skill that the app started has the app's run in LEDGERBOUND_RUN, so it goes on under the run's lock.
    const run = process.env.LEDGERBOUND_RUN || undefined;
    const sub = args[0];
    if (!sub) {
      const lock = currentLock(root);
      out(lock ? `Held: ${describeLock(lock)}.` : "Free: no run holds the lock.", { held: Boolean(lock), lock: lock ?? null });
      break;
    }
    if (sub !== "take" && sub !== "free") fail("use lb lock, lb lock take <what> --by <skill>, or lb lock free --by <skill>");
    if (!values.by) fail("give the skill with --by, for example --by tic-pass");
    const held = (holder: Parameters<typeof describeLock>[0]) =>
      `HELD by another run: ${describeLock(holder)}. Stop, and tell the user which run holds it; when that run is gone, the lock goes stale and the next take gets it.`;
    if (sub === "take") {
      const what = args.slice(1).join(" ") || values.by;
      const r = takeLock(root, { by: values.by, what, run });
      if (!r.ok) {
        out(held(r.holder), r);
        process.exit(1);
      }
      const stale = r.stale ? ` It took over a stale lock (${describeLock(r.stale)}): tell the user.` : "";
      const human = r.state === "under-run" ? `Taken: the app's run ${r.lock.run} holds the lock, and this skill goes on under it.` : `Taken: ${what}.${stale}`;
      out(human, r);
      break;
    }
    const r = freeLock(root, { by: values.by, run });
    if (!r.ok) {
      out(held(r.holder), r);
      process.exit(1);
    }
    out(r.freed ? "Freed." : "Nothing to free.", r);
    break;
  }

  case "where": {
    console.log(resolve(import.meta.dirname, ".."));
    break;
  }

  case "run": {
    const { project } = load();
    const r = runReport(project, bookArg(project));
    const rows = r.chapters.map((c) => `  ${String(c.chapter).padStart(2, "0")} ${c.stage.padEnd(10)} ${c.note ?? ""}`);
    const acc = r.accepted.map((a) => `${String(a.chapter).padStart(2, "0")} (${a.errors.length})`).join(", ");
    out(`Book ${r.book}:\n${rows.join("\n")}${acc ? `\n\nAccepted open errors: ${acc}` : ""}\n\nNext: ${r.next.step}`, r);
    break;
  }

  case "brief": {
    const { book, chapter } = chapterArg();
    const { project } = load();
    const r = buildBrief(project, loadRecord(project.root), book, chapter);
    out(`Wrote ${r.file} (${r.chars} characters).${r.dropped.length ? `\nDropped to fit brief_chars: ${r.dropped.join("; ")}` : ""}${r.warnings.map((w) => `\nWARN: ${w}`).join("")}${r.over ? "\nWARN: still over brief_chars." : ""}`, r);
    break;
  }

  case "delta": {
    const { book, chapter } = chapterArg();
    const { project } = load();
    const c = checkDelta(project, loadRecord(project.root), book, chapter);
    const changes = c.entries.map((l, i) => `  ${i + 1}. ${l.entry.op} ${l.entry.entity}${l.entry.field ? `.${l.entry.field}` : ""} ${JSON.stringify(l.entry.value)}${c.lines[i] ? ` (line ${c.lines[i]})` : ""}`);
    out(`${changes.join("\n") || "  (no entries)"}\n${formatIssues(c.issues)}`, { ok: !hasErrors(c.issues), issues: c.issues, entries: c.entries.map((l, i) => ({ ...l.entry, line: c.lines[i] })), before: c.before, after: c.after });
    process.exit(hasErrors(c.issues) ? 1 : 0);
  }

  case "fold": {
    const { project } = load();
    const at: Where = args[0] ? (parsePoint(args[0]) ?? fail(`'${args[0]}' is not a point like 1.07 or 1.07.3`)) : { book: Infinity, chapter: 0, index: 0 };
    const f = fold(project, loadRecord(project.root), at, { staged: !values.committed });
    const state = values.entity ? { day: f.state.day, time: f.state.time, entities: { [values.entity]: f.state.entities[values.entity] ?? fail(`no entity '${values.entity}'`) } } : f.state;
    out(JSON.stringify(state, null, 2) + (f.issues.length ? `\n${formatIssues(f.issues)}` : ""), { state, issues: f.issues });
    break;
  }

  case "claims": {
    const { book, chapter } = chapterArg();
    if (!args[1]) fail("give the claims file: lb claims 1.07 claims.json");
    const { project } = load();
    const parsed = Claims.safeParse(JSON.parse(readFileSync(args[1], "utf8")));
    if (!parsed.success) fail(`the claims file is not valid: ${parsed.error.issues.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ")}`);
    // An approved chapter (a revision) is checked against its committed entries.
    const c = checkDelta(project, loadRecord(project.root), book, chapter, { committed: true });
    const chapterFile = join(project.root, chapterPath(book, chapter));
    const text = existsSync(chapterFile) ? readFileSync(chapterFile, "utf8") : undefined;
    const results = compareClaims(project, c, parsed.data, text);
    const bad = results.filter((r) => r.verdict !== "ok");
    const errors = bad.filter((r) => r.severity === "error").length;
    const lost = results.filter((r) => !r.quote_found);
    const nowhere = text === undefined ? [] : unplaced(project, c, parsed.data, text);
    out(
      `${results.length} claim(s), ${errors} error(s), ${bad.length - errors} to compare.\n${bad.map((r) => `  ${String(r.line).padStart(4)} ${r.verdict.toUpperCase()} ${r.entity}.${r.field}: prose ${JSON.stringify(r.value)}, record ${JSON.stringify(r.record ?? null)}\n        "${r.quote}"`).join("\n")}` +
        (lost.length ? `\nQuote not in the chapter (take the claim again from the prose): ${lost.map((r) => `line ${r.line} "${r.quote}"`).join("; ")}` : "") +
        (nowhere.length ? `\nWARN: named in the chapter, with no location in the record and no location claim: ${nowhere.map((u) => `${u.name} (${u.entity})`).join(", ")}` : ""),
      { ok: errors === 0, errors, results, unplaced: nowhere, delta_issues: c.issues },
    );
    process.exit(errors ? 1 : 0);
  }

  case "changed": {
    const { book, chapter } = chapterArg();
    const { project } = load();
    // --since K: the changes since round K, for example of a whole revision run (the seam check).
    const round = values.since ? Number(values.since) : (readVerify(project.root, book, chapter)?.round ?? fail(`${verifyPath(book, chapter)} does not exist: round 1 checks the whole chapter`));
    const copy = roundCopyPath(book, chapter, round);
    if (!existsSync(join(project.root, copy))) fail(`${copy} does not exist: check the whole chapter`);
    const ranges = changedRanges(readFileSync(join(project.root, copy), "utf8"), readFileSync(join(project.root, chapterPath(book, chapter)), "utf8"));
    const lines = ranges.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`));
    out(ranges.length ? `Changed since round ${round}: lines ${lines.join(", ")}` : `No change since round ${round}.`, { round, copy, ranges });
    break;
  }

  case "changes": {
    if (!args.length) fail("give a chapter (lb changes 1.07) or several (lb changes 1.07 1.08)");
    const points = args.map((_, i) => chapterArg(i));
    const { project } = load();
    try {
      if (values.shelve) {
        if (points.length > 1) fail("--shelve takes one chapter");
        const r = shelve(project, points[0].book, points[0].chapter);
        out(r.changes ? `${r.point}: ${r.changes} change(s) moved to ${r.proposed}; the chapter is the round copy again.` : `${r.point}: no change.`, r);
      } else if (values.apply) {
        const restore = values.restore ? values.restore.split(",").map((n) => Number(n.trim())) : [];
        const r = applyChanges(project, points, restore);
        const warn = r.warnings.map((w) => `WARN ${w.point} line ${w.line}: restored ${w.n} is next to ${w.neighbor}, which stays. Read them together:\n  ${w.context}`);
        const stale = r.chapters.flatMap((c) => c.stale_log.map((s) => `STALE ${c.point} phrase_log.${s.list}: ${s.entry}`));
        out([...r.chapters.map((c) => `${c.point}: ${c.changes - c.restored} change(s) kept, ${c.restored} restored.`), ...warn, ...stale].join("\n"), r);
      } else {
        if (values.since && points.length > 1) fail("--since takes one chapter");
        const list = listChanges(project, points, values.since ? Number(values.since) : undefined);
        if (values.out) {
          const file = resolve(values.out);
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, changesMarkdown(list));
          out(`${list.total} change(s) in ${file}`, { file: values.out, total: list.total, chapters: list.chapters, examples: spreadExamples(list.changes) });
        } else out(changesMarkdown(list), list);
      }
    } catch (e) {
      fail((e as Error).message);
    }
    break;
  }

  case "commit": {
    const { book, chapter } = chapterArg();
    const { project } = load();
    if (book === firstPlannedBook(project) && chapter === 1 && isOn(project, "chapter-1")) fail(`chapter ${book}.01 needs the user's approval: run \`lb approve chapter-1\` after they approve`);
    commit(project, book, chapter);
    break;
  }

  case "reopen": {
    const { book, chapter } = chapterArg();
    const { project } = load();
    const r = reopenChapters(project, loadRecord(project.root), book, chapter, { dryRun: values["dry-run"] });
    const verb = values["dry-run"] ? "Would reopen" : "Reopened";
    const later = r.chapters.length - 1;
    out(
      r.ok
        ? `${verb} ${r.chapters[0]}: ${r.entries} ledger entr${r.entries === 1 ? "y goes" : "ies go"} back to staged deltas, and ${r.chapters.length} chapter(s) (${r.words} words) back to draft: ${r.chapters.join(", ")}.` +
            (later ? `\nThe ${later} later chapter(s) get the continuity check again, in order.` : "")
        : `NOT reopened:\n${r.errors.map((e) => `  ERROR ${e}`).join("\n")}`,
      r,
    );
    process.exit(r.ok ? 0 : 1);
  }

  case "chapter": {
    const kind = args[0];
    if (kind !== "insert" && kind !== "remove" && kind !== "move") fail(`use \`lb chapter insert|remove|move <point>\`, not '${kind ?? ""}'`);
    const { book, chapter } = chapterArg(1);
    let op: StructureOp = { kind, at: chapter } as StructureOp;
    if (kind === "move") {
      const to = chapterArg(2);
      if (to.book !== book) fail("a chapter moves inside its book");
      op = { kind, from: chapter, to: to.chapter };
    }
    const { project } = load();
    const r = changeStructure(project, book, op, { dryRun: values["dry-run"] });
    const lines = r.renumbered.map((c) => `  ${c.from} → ${c.to ?? "removed"}`);
    const human = r.ok
      ? [
          r.renumbered.length ? `${values["dry-run"] ? "Would renumber" : "Renumbered"}:\n${lines.join("\n")}` : "No chapter changes its number.",
          r.references.length ? `Point references: ${r.references.join(", ")}` : "",
          kind === "insert" ? `Write the plan of the new chapter: books/${pad2(book)}/plan/${pad2(chapter)}.md.` : "",
          "Run `lb validate`.",
        ]
          .filter(Boolean)
          .join("\n")
      : `NOT changed:\n${r.errors.map((e) => `  ERROR ${e}`).join("\n")}`;
    out(human, r);
    process.exit(r.ok ? 0 : 1);
  }

  case "book": {
    const kind = args[0];
    if (kind !== "insert" && kind !== "remove" && kind !== "move") fail(`use \`lb book insert|remove|move <N>\`, not '${kind ?? ""}'`);
    const num = (i: number) => {
      const n = Number(args[i]);
      if (!Number.isInteger(n) || n < 1) fail(`give a book number like 2, not '${args[i] ?? ""}'`);
      return n;
    };
    const op: StructureOp = kind === "move" ? { kind, from: num(1), to: num(2) } : { kind, at: num(1) };
    const { project } = load();
    const r = changeBooks(project, op, { dryRun: values["dry-run"] });
    const lines = r.renumbered.map((b) => `  book ${b.from} → ${b.to === null ? "removed" : `book ${b.to}`}`);
    const human = r.ok
      ? [
          r.renumbered.length ? `${values["dry-run"] ? "Would renumber" : "Renumbered"}:\n${lines.join("\n")}` : "No book changes its number.",
          r.references.length ? `References: ${r.references.join(", ")}` : "",
          op.kind === "insert" ? `Write the plan of the new book: books/${pad2(op.at)}/plan.md.` : "",
          "Run `lb validate`.",
        ]
          .filter(Boolean)
          .join("\n")
      : `NOT changed:\n${r.errors.map((e) => `  ERROR ${e}`).join("\n")}`;
    out(human, r);
    process.exit(r.ok ? 0 : 1);
  }

  case "callbacks": {
    const { book, chapter } = chapterArg();
    const { project } = load();
    const r = callbacksTo(project, book, chapter);
    out(
      [
        r.callbacks.length ? r.callbacks.map((c) => `${c.from} refers back to ${r.point}: ${c.what}`).join("\n") : `No later chapter refers back to ${r.point}.`,
        r.missing.length ? `${r.missing.length} memory file(s) after ${r.point} have no callbacks yet: ${r.missing.join(", ")}. The memory writer writes them first (callbacks only).` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      r,
    );
    break;
  }

  case "census": {
    const { project } = load();
    const book = bookArg(project);
    let match = args;
    let rule = values.lint;
    let limit: Census["limit"] | undefined;
    if (values.finding) {
      const f = project.reviews.get(book)?.data.findings.find((x) => x.id === values.finding);
      if (!f) fail(`book ${book} has no review finding '${values.finding}'`);
      if (!f.census?.match.length && !f.census?.lint) fail(`finding '${f.id}' has no census regexes and no lint rule: checker agents take its census (look_for)`);
      match = f.census.match;
      rule = f.census.lint;
      limit = f.census.limit;
    }
    if (rule && !RULES.some((r) => r.id === rule && r.check.includes("lint"))) fail(`'${rule}' is not a rule that lb lint checks (see \`lb rules\`)`);
    if (!match.length && !rule) fail("give one regex or more, --lint <rule>, or --finding <id>");
    for (const m of match) {
      try {
        new RegExp(m, "giu");
      } catch (e) {
        fail(`not a regex: ${m} (${(e as Error).message})`);
      }
    }
    const r = rule ? takeLintCensus(project, book, rule, limit) : takeCensus(project, book, match, limit);
    const lines = r.chapters.flatMap((c) => [`${c.point}: ${c.count}${r.over.includes(c.point) ? " (over the limit)" : ""}`, ...c.matches.map((m) => `  line ${m.line}: ${m.text}`)]);
    const lim = limit ? ` Limit: ${[limit.per_chapter !== undefined ? `${limit.per_chapter} per chapter` : "", limit.per_book !== undefined ? `${limit.per_book} in the book` : ""].filter(Boolean).join(", ")}: ${r.within ? "inside" : "OVER"}.` : "";
    out([...lines, `Total: ${r.total} in ${r.chapters.length} chapter(s) of book ${book}.${lim}`].join("\n"), r);
    process.exit(r.within ? 0 : 1);
  }

  case "dialogue": {
    let files = args;
    if (!files.length) {
      const { project } = load();
      const book = bookArg(project);
      files = (project.prose.get(book) ?? []).map((c) => join(project.root, c.file));
      if (!files.length) fail(`book ${book} has no chapters`);
    }
    const rows = files.map((f) => measureDialogue(f));
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    out(
      [
        "file: turns, median words, turns of 6 words or fewer, turns of 25 or more, longest run of short turns, quip chains, echo toppers",
        ...rows.map((r) => `${r.file}: ${r.turns} turns, median ${r.median}, ${pct(r.shortShare)} short, ${pct(r.longShare)} long, longest run ${r.longestRun}, ${r.quipChains.length} quip chain(s), ${r.toppers.length} topper(s)`),
      ].join("\n"),
      rows,
    );
    break;
  }

  case "discard": {
    const { book, chapter } = chapterArg();
    const { project } = load();
    const r = discardChapter(project, book, chapter, { dryRun: values["dry-run"] });
    const verb = values["dry-run"] ? "Would delete" : "Deleted";
    out(
      r.ok
        ? r.deleted.length
          ? `${verb}: ${r.deleted.join(", ")}. The plan stays: \`lb run\` gives the chapter as planned.`
          : `Chapter ${chapterKey(book, chapter)} has no files to delete.`
        : `NOT discarded:\n${r.errors.map((e) => `  ERROR ${e}`).join("\n")}`,
      r,
    );
    process.exit(r.ok ? 0 : 1);
  }

  case "export": {
    const { project } = load();
    const book = bookArg(project);
    const r = buildEpub(project, book, { draft: values.draft });
    const { epub, ...report } = r;
    if (epub) {
      const target = values.out ? resolve(values.out) : join(project.root, r.file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, epub);
      report.file = values.out ? target : r.file;
    }
    const human = r.ok
      ? `Wrote ${report.file} (${Math.round(epub!.length / 1024)} KB): ${r.chapters.length} chapter(s), ${r.words} words.` +
        `${r.missing.length ? `\nNot in this draft: chapter(s) ${r.missing.join(", ")}.` : ""}` +
        `${r.issues.length ? `\n${formatIssues(r.issues)}` : ""}`
      : `NOT exported:\n${formatIssues(r.issues)}`;
    out(human, report);
    process.exit(r.ok ? 0 : 1);
  }

  default:
    console.log(HELP);
    process.exit(command && !values.help ? 2 : 0);
}
