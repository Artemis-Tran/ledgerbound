import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { inbox, saveTicAnswer, ticBatch } from "./inbox.ts";
import { LOCK } from "./lock.ts";
import { makeServer } from "./server.ts";
import { load } from "./views.ts";

const EXAMPLE = new URL("../../examples/tiny-standalone", import.meta.url).pathname;

const BEFORE = [
  "---",
  "status: approved",
  "book: 1",
  "chapter: 1",
  "title: Level Three",
  "---",
  "",
  "One stays. The rain fell like a choir of knives. Three stays.",
  "",
  "The rope bent. Eight stays.",
  "",
].join("\n");
const AFTER = BEFORE.replace("The rain fell like a choir of knives.", "The rain fell.").replace("The rope bent.", "It bent.");

/** A copy of the example with a tic pass waiting on batch 0: the chapter as committed, and the revision on the shelf. */
function waiting(): string {
  const dir = mkdtempSync(join(tmpdir(), "lb-app-"));
  cpSync(EXAMPLE, dir, { recursive: true });
  mkdirSync(join(dir, "runs/verify"), { recursive: true });
  mkdirSync(join(dir, "runs/tic-pass"), { recursive: true });
  writeFileSync(join(dir, "books/01/chapters/01.md"), BEFORE);
  writeFileSync(join(dir, "runs/verify/01-01.r1.md"), BEFORE);
  writeFileSync(join(dir, "runs/verify/01-01.proposed.md"), AFTER);
  writeFileSync(join(dir, "runs/verify/01-01.json"), JSON.stringify({ round: 1, verdict: "pass", open: [] }));
  writeFileSync(join(dir, "runs/tic-pass/long-similes.md"), "# long similes\n\n## Strictness\nmedium: Flag each clear case.\n");
  writeFileSync(
    join(dir, "runs/tic-pass/long-similes.json"),
    JSON.stringify({ tic: "long similes", range: "1.01-1.01", chapters: [{ point: "1.01", state: "waiting", round: 1, batch: 0 }] }),
  );
  return dir;
}

const servers: { close(): void }[] = [];
afterEach(() => servers.splice(0).forEach((s) => s.close()));

async function serve(dir: string) {
  const server = makeServer({ novel: dir }).listen(0);
  servers.push(server);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return (path: string, init?: RequestInit) => fetch(base + path, init);
}

describe("inbox", () => {
  it("lists a waiting tic-pass batch, with the numbers of lb changes", () => {
    const loaded = load(waiting());
    const item = inbox(loaded).items.find((i) => i.kind === "tic-pass");
    expect(item).toMatchObject({ slug: "long-similes", batch: 0, points: ["1.01"], strictness: "medium: Flag each clear case.", answer: null });
    const b = ticBatch(loaded, "long-similes", 0)!;
    expect(b.total).toBe(2);
    expect(b.changes[0]).toMatchObject({ n: 1, before: "The rain fell like a choir of knives.", after: "The rain fell." });
    expect(b.chapters).toEqual([{ point: "1.01", title: "Level Three", count: 2 }]);
  });

  it("saves the author's answer in the state file and keeps its other fields", () => {
    const dir = waiting();
    const loaded = load(dir);
    expect(() => saveTicAnswer(loaded, "long-similes", 0, { restore: [3] })).toThrow(/from 1 to 2/);
    expect(() => saveTicAnswer(loaded, "long-similes", 0, { strictness: "fierce" })).toThrow(/light, medium, strict/);
    saveTicAnswer(loaded, "long-similes", 0, { restore: [2, 2] });
    const state = JSON.parse(readFileSync(join(dir, "runs/tic-pass/long-similes.json"), "utf8"));
    expect(state.range).toBe("1.01-1.01");
    expect(state.answers["0"].restore).toEqual([2]);
    // The chapter and the shelf stay as they are: the skill applies the answer.
    expect(readFileSync(join(dir, "books/01/chapters/01.md"), "utf8")).toBe(BEFORE);
    expect(inbox(load(dir)).items.find((i) => i.kind === "tic-pass")).toMatchObject({ answer: { restore: [2] } });
  });

  it("lists a checkpoint that waits for approval, and approves it through lb", async () => {
    const dir = waiting();
    const bible = join(dir, "bible.md");
    writeFileSync(bible, readFileSync(bible, "utf8").replace("status: approved", "status: draft"));
    expect(inbox(load(dir)).items).toContainEqual(expect.objectContaining({ kind: "approve", checkpoint: "bible", files: ["bible.md"] }));
    const api = await serve(dir);
    const r = await api("/api/checkpoints/bible/approve", { method: "POST" });
    expect(r.status).toBe(200);
    expect(readFileSync(bible, "utf8")).toMatch(/status: approved/);
    expect(inbox(load(dir)).items.some((i) => i.kind === "approve")).toBe(false);
    expect(existsSync(join(dir, LOCK))).toBe(false);
  });

  it("refuses to write while another run holds the lock", async () => {
    const dir = waiting();
    writeFileSync(join(dir, LOCK), JSON.stringify({ by: "tic-pass", what: "tic pass long-similes", pid: process.pid, host: hostname(), started: new Date().toISOString() }));
    const api = await serve(dir);
    const r = await api("/api/tic-pass/long-similes/batches/0/answer", { method: "POST", body: JSON.stringify({ restore: [] }) });
    expect(r.status).toBe(423);
    expect((await r.json()).lock.by).toBe("tic-pass");
    expect(JSON.parse(readFileSync(join(dir, "runs/tic-pass/long-similes.json"), "utf8")).answers).toBeUndefined();
  });

  it("takes a stale lock", async () => {
    const dir = waiting();
    writeFileSync(join(dir, LOCK), JSON.stringify({ by: "app", what: "old", pid: 999999, host: hostname(), started: new Date().toISOString() }));
    const api = await serve(dir);
    const r = await api("/api/tic-pass/long-similes/batches/0/answer", { method: "POST", body: JSON.stringify({ restore: [1] }) });
    expect(r.status).toBe(200);
  });
});
