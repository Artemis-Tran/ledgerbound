/**
 * The chat's lookups: the same answers as `lb who`, `lb lore`, `lb fold`, `lb status` and `lb run`, and the text of a
 * chapter by lines. The chat looks facts up with these instead of holding them, so it never needs compacting.
 * Each lookup runs the CLI in the novel repo and returns its text for the agent.
 */
import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { splitFrontmatter } from "../../src/frontmatter.ts";
import { chapterKey, chapterPath, parsePoint } from "../../src/record.ts";

export const CLI = new URL("../../src/cli.ts", import.meta.url).pathname;
export const LEDGERBOUND_ROOT = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");

/** Runs `lb <args>` in the novel repo and gives its output, also when it exits 1 (a failed check is an answer too). */
export function lb(root: string, args: string[], env: Record<string, string> = {}): Promise<{ code: number; text: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024, env: { ...process.env, ...env } }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      resolve({ code, text: [stdout.trim(), stderr.trim()].filter(Boolean).join("\n") });
    });
  });
}

/** The chapter after the last one written: "now" in the story, so a lookup there shows everything written so far. */
export function nowPoint(root: string): string {
  let last: [number, number] | undefined;
  const books = join(root, "books");
  if (existsSync(books)) {
    for (const b of readdirSync(books).filter((d) => /^\d+$/.test(d))) {
      const dir = join(books, b, "chapters");
      if (!existsSync(dir)) continue;
      for (const f of readdirSync(dir).filter((x) => /^\d+\.md$/.test(x))) {
        const p: [number, number] = [Number(b), Number(f.slice(0, -3))];
        if (!last || p[0] > last[0] || (p[0] === last[0] && p[1] > last[1])) last = p;
      }
    }
  }
  return last ? chapterKey(last[0], last[1] + 1) : "1.01";
}

function chapterPoint(text: string): { book: number; chapter: number } | undefined {
  const w = parsePoint(text);
  return w && !Number.isFinite(w.index) ? { book: w.book, chapter: w.chapter } : undefined;
}

const notPoint = (text: string) => ({ code: 2, text: `'${text}' is not a chapter point like 1.07` });

export function lookups(root: string) {
  const at = (point?: string) => point || nowPoint(root);
  return {
    /** A character as at the start of a chapter. */
    who: (a: { id: string; at?: string }) => lb(root, ["who", a.id, "--at", at(a.at)]),
    /** A lore entry as at the start of a chapter. */
    lore: (a: { id: string; at?: string }) => lb(root, ["lore", a.id, "--at", at(a.at)]),
    /** The record (levels, items, places, the day) at a point, or after the last commit. */
    fold: (a: { at?: string; entity?: string }) => lb(root, ["fold", ...(a.at ? [a.at] : []), "--committed", ...(a.entity ? ["--entity", a.entity] : [])]),
    status: () => lb(root, ["status"]),
    run: (a: { book?: number }) => lb(root, ["run", ...(a.book ? ["--book", String(a.book)] : [])]),
    /** The text of a written chapter, with line numbers, all of it or the lines from..to. */
    chapterText: async (a: { point: string; from?: number; to?: number }) => {
      const p = chapterPoint(a.point);
      if (!p) return notPoint(a.point);
      const file = join(root, chapterPath(p.book, p.chapter));
      if (!existsSync(file)) return { code: 1, text: `Chapter ${a.point} is not written yet (no ${chapterPath(p.book, p.chapter)}).` };
      const { data, body, bodyOffset } = splitFrontmatter(readFileSync(file, "utf8"));
      const first = bodyOffset + 1;
      const lines = body.split("\n");
      const from = Math.max(1, a.from ?? first);
      const to = a.to ?? first + lines.length - 1;
      const shown = lines.map((l, i) => [first + i, l] as const).filter(([n]) => n >= from && n <= to);
      const title = (data as { title?: string } | undefined)?.title;
      return { code: 0, text: `# ${a.point}${title ? ` ${title}` : ""} (${chapterPath(p.book, p.chapter)}, lines ${from}-${Math.min(to, first + lines.length - 1)})\n${shown.map(([n, l]) => `${n}\t${l}`).join("\n")}` };
    },
  };
}

export type Lookups = ReturnType<typeof lookups>;
