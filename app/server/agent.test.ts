import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chatPrompt, Hub, RECENT_TURNS, type ChatMessage, type ChatToolHandlers, type Engine, type HubEvent, type Run } from "./agent.ts";
import { currentLock, LOCK, LockedError, takeAppLock } from "./lock.ts";
import { lookups, nowPoint } from "./lookups.ts";
import { makeServer } from "./server.ts";
import { listSkills } from "./skills.ts";

const EXAMPLE = new URL("../../examples/tiny-standalone", import.meta.url).pathname;

function novel(): string {
  const dir = mkdtempSync(join(tmpdir(), "lb-app-"));
  cpSync(EXAMPLE, dir, { recursive: true });
  mkdirSync(join(dir, "runs"), { recursive: true });
  return dir;
}

type Script = (options: Options, prompt: string) => AsyncGenerator<SDKMessage>;
const msg = (m: unknown) => m as SDKMessage;
const init = (session = "s-1") => msg({ type: "system", subtype: "init", session_id: session });
const assistant = (content: unknown[]) => msg({ type: "assistant", parent_tool_use_id: null, message: { content } });
const result = (text: string) => msg({ type: "result", subtype: "success", result: text, total_cost_usd: 0.12 });
const delta = (text: string) => msg({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });
const start = () => msg({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_start" } });

/** An engine that plays a script for each query, and keeps what each query got. */
function fakeEngine(scripts: Script[]) {
  const calls: { prompt: string; options: Options }[] = [];
  let handlers: ChatToolHandlers | undefined;
  const engine: Engine = {
    query({ prompt, options }) {
      calls.push({ prompt, options });
      const script = scripts.shift();
      if (!script) throw new Error("no script left");
      return script(options, prompt);
    },
    chatServer(h) {
      handlers = h;
      return { type: "sdk", name: "ledgerbound", instance: {} } as never;
    },
  };
  return { engine, calls, handlers: () => handlers! };
}

function hub(dir: string, scripts: Script[]) {
  const fake = fakeEngine(scripts);
  const h = new Hub({ novel: dir, engine: fake.engine, lookups: lookups(dir), skills: listSkills(), plugin: "/plugin" });
  const events: HubEvent[] = [];
  h.subscribe((e) => events.push(e));
  return { hub: h, ...fake, events };
}

/** Waits until `check` holds, for the parts of the hub that run in the background. */
async function until(check: () => boolean, ms = 2000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
}

const closers: (() => void)[] = [];
afterEach(() => {
  while (closers.length) closers.pop()!();
});

describe("chat", () => {
  it("sends the recent turns and what is on screen, and streams the answer", async () => {
    const dir = novel();
    const { hub: h, calls } = hub(dir, [
      async function* () {
        yield start();
        yield delta("Let me check.");
        yield assistant([{ type: "text", text: "Let me check." }, { type: "tool_use", id: "t1", name: "mcp__ledgerbound__who", input: { id: "ivo", at: "1.02" } }]);
        yield start();
        yield delta("Ivo is a ");
        yield delta("rope-runner.");
        yield assistant([{ type: "text", text: "Ivo is a rope-runner." }]);
        yield result("Ivo is a rope-runner.");
      },
    ]);
    await h.send("Who is Ivo?", { point: "1.02", title: "The Cart", codex: { kind: "character", id: "ivo", name: "Ivo", at: "1.02" } });
    await until(() => h.snapshot().messages.at(-1)?.state === "done");

    const [author, reply] = h.snapshot().messages;
    expect(author).toMatchObject({ role: "author", text: "Who is Ivo?" });
    expect(reply).toMatchObject({ role: "claude", text: "Ivo is a rope-runner.", activity: ["Looked up ivo at 1.02"] });
    expect(calls[0].prompt).toContain("The author is reading chapter 1.02 (The Cart).");
    expect(calls[0].prompt).toContain("Open in the Codex: the character Ivo (id ivo), as at the start of 1.02.");
    expect(calls[0].options).toMatchObject({ cwd: dir, persistSession: false, tools: ["Read", "Glob", "Grep", "AskUserQuestion"] });
    expect(await calls[0].options.canUseTool!("mcp__ledgerbound__who", {}, { signal: new AbortController().signal } as never)).toEqual({ behavior: "allow" });
    expect(calls[0].options.systemPrompt).toContain("- tic-pass:");
    h.saveNow();
    expect(JSON.parse(readFileSync(join(dir, "runs/app/chat.json"), "utf8")).messages).toHaveLength(2);
  });

  it("gives the agent only the last few turns, so nothing needs compacting", () => {
    const history: ChatMessage[] = Array.from({ length: 30 }, (_, i) => ({ id: String(i), role: i % 2 ? "claude" : "author", text: `turn ${i}`, at: "" }));
    const p = chatPrompt(history, new Map(), "next");
    expect(p).not.toContain("turn 21\n");
    expect(p).toContain(`turn ${30 - RECENT_TURNS}`);
    expect(p).toContain("turn 29");
    expect(p).toMatch(/<message>\nnext\n<\/message>$/);
  });

  it("refuses a tool that writes, and proposes a run instead", async () => {
    const dir = novel();
    let denied: unknown;
    const { hub: h, handlers } = hub(dir, [
      async function* (options) {
        denied = await options.canUseTool!("Write", { file_path: "x" }, { signal: new AbortController().signal } as never);
        const r = await handlers().startRun({ skill: "generate-chapter", request: "write the next chapter", title: "Write chapter 1.03" });
        yield assistant([{ type: "text", text: r.text }]);
        yield result("I put a run card in the chat.");
      },
    ]);
    await h.send("write the next chapter");
    await until(() => h.snapshot().messages.at(-1)?.state === "done" && h.snapshot().messages.length === 3);
    expect(denied).toMatchObject({ behavior: "deny" });
    const card = h.snapshot().messages.find((m) => m.runId);
    expect(h.run(card!.runId!)).toMatchObject({ skill: "generate-chapter", state: "proposed", title: "Write chapter 1.03" });
  });
  it("says so when Claude Code is not signed in", async () => {
    const dir = novel();
    const { hub: h } = hub(dir, [
      async function* () {
        yield msg({ type: "assistant", parent_tool_use_id: null, error: "authentication_failed", message: { content: [{ type: "text", text: "Not logged in" }] } });
        yield result("Not logged in");
      },
    ]);
    await h.send("hello");
    await until(() => h.snapshot().messages.at(-1)?.state !== "streaming");
    expect(h.snapshot().messages.at(-1)).toMatchObject({ state: "error", text: expect.stringContaining("claude login") });
  });
});

describe("runs", () => {
  it("runs a skill under the lock, and shows its steps", async () => {
    const dir = novel();
    let lockDuring: unknown;
    let env: unknown;
    const { hub: h, calls } = hub(dir, [
      async function* (options) {
        lockDuring = currentLock(dir);
        env = options.env?.LEDGERBOUND_RUN;
        yield init("sess-9");
        yield assistant([{ type: "tool_use", id: "a", name: "Skill", input: { skill: "ledgerbound:generate-chapter" } }]);
        yield assistant([{ type: "tool_use", id: "b", name: "Bash", input: { command: "lb run --json" } }]);
        yield assistant([{ type: "tool_use", id: "c", name: "Agent", input: { subagent_type: "ledgerbound:chapter-writer", description: "Draft 1.03" } }]);
        yield result("Chapter 1.03 is done: 2,140 words, 2 verify rounds.");
      },
    ]);
    const r = h.propose("generate-chapter", "write the next chapter", "Write chapter 1.03");
    h.start(r.id);
    await until(() => h.run(r.id)?.state === "done");

    expect(lockDuring).toMatchObject({ by: "app", run: r.id, pid: process.pid });
    expect(env).toBe(r.id);
    expect(existsSync(join(dir, LOCK))).toBe(false);
    expect(calls[0].prompt).toContain("Use the ledgerbound:generate-chapter skill");
    expect(calls[0].options).toMatchObject({ permissionMode: "auto", askWhenAutoModeCannotCheck: true, plugins: [{ type: "local", path: "/plugin" }] });
    const done = h.run(r.id)!;
    expect(done).toMatchObject({ sessionId: "sess-9", text: "Chapter 1.03 is done: 2,140 words, 2 verify rounds.", cost: 0.12 });
    expect(done.steps.map((s) => s.text)).toEqual(["Skill ledgerbound:generate-chapter", "lb run --json", "chapter-writer: Draft 1.03"]);
  });

  it("keeps its lock when it runs longer than a lock stays fresh", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    closers.push(() => vi.useRealTimers());
    const dir = novel();
    let finish = () => {};
    const work = new Promise<void>((r) => (finish = r));
    const { hub: h } = hub(dir, [
      async function* () {
        yield init();
        await work;
        yield result("Book 1 is written.");
      },
    ]);
    const r = h.propose("generate-book", "the rest of the book", "Write book 1");
    h.start(r.id);
    vi.advanceTimersByTime(5 * 60 * 60 * 1000);
    expect(currentLock(dir)).toMatchObject({ run: r.id });
    expect(() => takeAppLock(dir, "another run", "other")).toThrow(LockedError);
    finish();
    await until(() => h.run(r.id)?.state === "done");
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(existsSync(join(dir, LOCK))).toBe(false);
  });

  it("waits on a question card, and goes on with the author's answer", async () => {
    const dir = novel();
    let allowed: unknown;
    const { hub: h, events } = hub(dir, [
      async function* (options) {
        yield init();
        const question = { question: "How strict?", header: "Strictness", multiSelect: false, options: [{ label: "light", description: "" }, { label: "medium", description: "" }] };
        allowed = await options.canUseTool!("AskUserQuestion", { questions: [question] }, { signal: new AbortController().signal } as never);
        yield result("Started the pilot.");
      },
    ]);
    const r = h.propose("tic-pass", "long similes in 1.01-1.03", "Tic pass: long similes");
    h.start(r.id);
    await until(() => h.pending().length === 1);
    expect(h.run(r.id)!.state).toBe("waiting");
    const p = h.pending()[0];
    expect(p).toMatchObject({ kind: "question", source: { run: r.id }, questions: [{ question: "How strict?" }] });
    expect(h.answer(p.id, { allow: true })).toBe(false);
    expect(h.answer(p.id, { answers: { "How strict?": "medium" } })).toBe(true);
    await until(() => h.run(r.id)?.state === "done");
    expect(allowed).toMatchObject({ behavior: "allow", updatedInput: { answers: { "How strict?": "medium" } } });
    expect(h.run(r.id)!.steps.map((s) => s.text)).toContain("You answered: medium");
    expect(events.some((e) => e.type === "pending-gone")).toBe(true);
  });

  it("asks before a tool that is not allowed up front", async () => {
    const dir = novel();
    let decision: unknown;
    const { hub: h } = hub(dir, [
      async function* (options) {
        yield init();
        decision = await options.canUseTool!("Bash", { command: "pandoc book.docx -t gfm" }, { signal: new AbortController().signal } as never);
        yield result("Done.");
      },
    ]);
    const r = h.propose("import-book", "import my book", "Import book 1");
    h.start(r.id);
    await until(() => h.pending().length === 1);
    expect(h.pending()[0]).toMatchObject({ kind: "permission", tool: "Bash", summary: "pandoc book.docx -t gfm" });
    h.answer(h.pending()[0].id, { allow: false });
    await until(() => h.run(r.id)?.state === "done");
    expect(decision).toMatchObject({ behavior: "deny" });
  });

  it("continues a run that ended with a question, in the same session", async () => {
    const dir = novel();
    const { hub: h, calls } = hub(dir, [
      async function* () {
        yield init("sess-q");
        yield result("Which book is this for: 1 or 2?");
      },
      async function* () {
        yield result("Planned book 2.");
      },
    ]);
    const r = h.propose("plan-book", "plan the next book", "Plan a book");
    h.start(r.id);
    await until(() => h.run(r.id)?.state === "done");
    h.start(r.id, "Book 2");
    await until(() => h.run(r.id)?.text === "Planned book 2.");
    expect(calls[1]).toMatchObject({ prompt: "Book 2", options: { resume: "sess-q" } });
    expect(h.run(r.id)!.steps.at(-1)).toMatchObject({ kind: "answer", text: "You: Book 2" });
  });

  it("refuses to start while another run holds the lock", () => {
    const dir = novel();
    const { hub: h } = hub(dir, []);
    writeFileSync(join(dir, LOCK), JSON.stringify({ by: "tic-pass", what: "tic pass", host: hostname(), started: new Date().toISOString() }));
    const r = h.propose("generate-chapter", "next chapter", "Write the next chapter");
    expect(() => h.start(r.id)).toThrow(LockedError);
    expect(h.run(r.id)!.state).toBe("proposed");
  });

  it("stops a run when the author asks", async () => {
    const dir = novel();
    const { hub: h } = hub(dir, [
      async function* (options) {
        yield init();
        await new Promise((_, reject) => options.abortController!.signal.addEventListener("abort", () => reject(new Error("aborted"))));
      },
    ]);
    const r = h.propose("generate-book", "the rest of the book", "Write book 1");
    h.start(r.id);
    await until(() => h.run(r.id)?.sessionId === "s-1");
    h.stop(r.id);
    await until(() => h.run(r.id)?.state === "stopped");
    expect(existsSync(join(dir, LOCK))).toBe(false);
  });

  it("keeps the chat and the runs when the app starts again; a run that was going is stopped", () => {
    const dir = novel();
    const first = hub(dir, []).hub;
    const r = first.propose("generate-chapter", "next", "Next chapter");
    first.saveNow();
    const data = JSON.parse(readFileSync(join(dir, "runs/app/chat.json"), "utf8")) as { runs: Run[] };
    data.runs[0].state = "running";
    writeFileSync(join(dir, "runs/app/chat.json"), JSON.stringify(data));
    const again = hub(dir, []).hub;
    expect(again.run(r.id)).toMatchObject({ state: "stopped", error: expect.stringContaining("Reply to continue") });
    expect(again.snapshot().messages).toHaveLength(1);
  });
});

describe("lookups", () => {
  it("reads a chapter by lines, and looks a character up as at a chapter", async () => {
    const dir = novel();
    const l = lookups(dir);
    const text = await l.chapterText({ point: "1.01", from: 7, to: 8 });
    expect(text.text.split("\n").slice(0, 2)).toEqual([expect.stringMatching(/^# 1\.01 Level Three .*lines 7-8\)$/), "7\t"]);
    expect((await l.chapterText({ point: "9.01" })).text).toMatch(/not written yet/);
    const who = await l.who({ id: "ivo", at: "1.02" });
    expect(who.code).toBe(0);
    expect(who.text).toMatch(/# Ivo/);
    expect(nowPoint(dir)).toMatch(/^1\.\d\d$/);
  });
});

describe("server", () => {
  async function serve(h: Hub) {
    const server = makeServer({ novel: h.novel, hub: h });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    closers.push(() => server.close());
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return (path: string, body?: unknown) => fetch(base + path, body === undefined ? undefined : { method: "POST", body: JSON.stringify(body) });
  }

  it("serves the chat, starts runs, and answers 423 when another run writes", async () => {
    const dir = novel();
    const { hub: h } = hub(dir, []);
    const api = await serve(h);
    const proposed = await (await api("/api/runs", { skill: "generate-chapter", request: "next chapter", title: "Next chapter" })).json();
    expect(proposed.run.state).toBe("proposed");
    const snap = await (await api("/api/chat")).json();
    expect(snap.runs).toHaveLength(1);
    expect(snap.skills.map((s: { name: string }) => s.name)).toContain("tic-pass");

    writeFileSync(join(dir, LOCK), JSON.stringify({ by: "revise-book", what: "revise book 1", host: hostname(), started: new Date().toISOString() }));
    const locked = await api(`/api/runs/${proposed.run.id}/start`, {});
    expect(locked.status).toBe(423);
    expect((await locked.json()).lock.by).toBe("revise-book");
    expect((await api("/api/runs", { skill: "nope", request: "x", title: "x" })).status).toBe(400);
  });

  it("takes requests only from its own page or a program, not from another website", async () => {
    const { hub: h } = hub(novel(), []);
    const server = makeServer({ novel: h.novel, hub: h });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    closers.push(() => server.close());
    const port = (server.address() as AddressInfo).port;
    // fetch sets its own Host, so this uses node:http.
    const status = (host: string, origin?: string, method = "POST") =>
      new Promise<number>((resolve, reject) => {
        const req = request({ port, host: "127.0.0.1", method, path: method === "POST" ? "/api/runs" : "/api/chat", headers: { host, ...(origin ? { origin } : {}) } }, (res) => (res.resume(), resolve(res.statusCode!)));
        req.on("error", reject);
        req.end(method === "POST" ? JSON.stringify({ skill: "plan-book", request: "x", title: "x" }) : undefined);
      });
    const own = `127.0.0.1:${port}`;
    expect(await status(own)).toBe(200);
    for (const host of [own, `localhost:${port}`, `my-pc:${port}`, `my-pc.tail1234.ts.net:${port}`, `[::1]:${port}`]) expect(await status(host, `http://${host}`), host).toBe(200);
    expect(await status("my-pc.tail1234.ts.net", "https://my-pc.tail1234.ts.net")).toBe(200);
    const before = h.snapshot().runs.length;
    expect(await status(own, "https://evil.example")).toBe(403);
    expect(await status(own, "http://127.0.0.1:1")).toBe(403);
    expect(await status(own, "null")).toBe(403);
    // A domain of another website that points at this computer.
    expect(await status(`evil.example:${port}`, `http://evil.example:${port}`)).toBe(403);
    expect(await status(`evil.example:${port}`, undefined, "GET")).toBe(403);
    expect(h.snapshot().runs).toHaveLength(before);
  });

  it("lists the cards that wait for the author in the Inbox", async () => {
    const dir = novel();
    const { hub: h } = hub(dir, [
      async function* (options) {
        yield init();
        await options.canUseTool!("Bash", { command: "pandoc a.docx" }, { signal: options.abortController!.signal } as never);
        yield result("Done.");
      },
    ]);
    const api = await serve(h);
    const r = h.propose("import-book", "import", "Import");
    h.start(r.id);
    await until(() => h.pending().length === 1);
    const box = await (await api("/api/inbox")).json();
    expect(box.pending).toHaveLength(1);
    expect(box.lock).toMatchObject({ run: r.id });
    expect((await api(`/api/pending/${box.pending[0].id}`, { allow: true })).status).toBe(200);
    await until(() => h.run(r.id)?.state === "done");
  });
});
