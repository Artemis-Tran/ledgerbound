/**
 * Chat and runs (docs/app.md, part 3).
 *
 * - **Chat.** Each message of the author is a fresh agent session that gets only the last few turns, what the author
 *   has open, and tools to look facts up. The whole conversation stays here for the author to scroll, and nothing is
 *   ever compacted. The chat reads; it changes no file.
 * - **Runs.** Work that writes is a run: one Ledgerbound skill in its own session, with the plugin loaded, under the
 *   lock of the novel repo. The chat proposes a run as a card, and the author starts it. A run that ends with a question
 *   goes on in the same session when the author replies.
 * - **Questions and permissions.** When a session asks the author something (AskUserQuestion), or a run wants to use a
 *   tool that is not allowed up front, the session waits on a card in the chat and in the Inbox.
 *
 * The SDK itself is behind `Engine` (claude.ts), so the tests can drive the hub with a scripted session.
 */
import type { CanUseTool, McpServerConfig, Options, PermissionResult, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { APP_DIR, excludeFromGit } from "../../src/lock.ts";
import { freeAppLock, LockedError, takeAppLock } from "./lock.ts";
import type { Lookups } from "./lookups.ts";
import type { Skill } from "./skills.ts";

/** What the author has open when they send a message. */
export interface OnScreen {
  /** The chapter in the reader, like 1.07. */
  point?: string;
  title?: string;
  /** The open Codex entry, and the point of the Codex slider. */
  codex?: { kind: "character" | "lore" | "thread"; id: string; name?: string; at?: string | null };
  /** A tic-pass review in the reader pane. */
  review?: { slug: string; batch: number };
}

export interface ChatMessage {
  id: string;
  role: "author" | "claude";
  text: string;
  at: string;
  /** What the author had open (author messages). */
  onScreen?: OnScreen;
  /** The lookups the reply made, in the author's words ("Looked up Ivo at 1.07"). */
  activity?: string[];
  /** A run card in the conversation. */
  runId?: string;
  state?: "streaming" | "done" | "error";
  /** A new topic: the messages after it get none of the turns before it. */
  topic?: true;
}

export type RunState = "proposed" | "running" | "waiting" | "done" | "failed" | "stopped" | "declined";

export interface RunStep {
  at: string;
  kind: "skill" | "agent" | "command" | "edit" | "read" | "note" | "answer";
  text: string;
}

export interface Run {
  id: string;
  title: string;
  skill: string;
  /** The author's request, in their words, for the skill. */
  request: string;
  state: RunState;
  created: string;
  started?: string;
  ended?: string;
  sessionId?: string;
  steps: RunStep[];
  /** The last thing the run said to the author. */
  text: string;
  error?: string;
  cost?: number;
}

export type Question = {
  question: string;
  header: string;
  multiSelect: boolean;
  options: { label: string; description: string }[];
};

export type Pending =
  | { id: string; kind: "question"; source: { chat: true } | { run: string; title: string }; questions: Question[]; asked: string }
  | { id: string; kind: "permission"; source: { run: string; title: string }; tool: string; summary: string; detail: string; asked: string };

export type PendingAnswer = { answers: Record<string, string> } | { allow: boolean };

export type HubEvent =
  | { type: "message"; message: ChatMessage }
  | { type: "run"; run: Run }
  | { type: "pending"; pending: Pending }
  | { type: "pending-gone"; id: string };

/** The chat's tools: the lookups, and a way to propose a run. */
export interface ChatToolHandlers extends Lookups {
  startRun: (a: { skill: string; request: string; title: string }) => Promise<{ code: number; text: string }>;
}

export interface Engine {
  query(params: { prompt: string; options: Options }): AsyncIterable<SDKMessage>;
  /** The in-process MCP server that gives the chat its tools. */
  chatServer(handlers: ChatToolHandlers, skills: string[]): McpServerConfig;
}

export interface HubOptions {
  novel: string;
  engine: Engine;
  lookups: Lookups;
  skills: Skill[];
  /** The Ledgerbound repo, loaded as the plugin of each run. Undefined when the author's Claude Code has it already. */
  plugin?: string;
  /** Extra environment for a run: the `lb` on PATH. */
  runEnv?: Record<string, string>;
}

/** How many turns of the conversation a chat message gets. */
export const RECENT_TURNS = 8;
const MAX_STEPS = 200;
const STORE = join(APP_DIR, "chat.json");

/** The tools that a run uses with no check at all: the files of the novel repo, the agents, and `lb` and git. */
export const RUN_ALLOWED_TOOLS = [
  "Read",
  "Write",
  "Edit",
  "Glob",
  "Grep",
  "Agent",
  "Task",
  "Skill",
  "TodoWrite",
  "Bash(lb:*)",
  "Bash(npx lb:*)",
  "Bash(git status:*)",
  "Bash(git diff:*)",
  "Bash(git log:*)",
  "Bash(git show:*)",
  "Bash(git add:*)",
  "Bash(git commit:*)",
  "Bash(git mv:*)",
  "Bash(git rm:*)",
  "Bash(git rev-parse:*)",
  "Bash(mkdir:*)",
  "Bash(cp:*)",
  "Bash(mv:*)",
  "Bash(ls:*)",
  "Bash(wc:*)",
  "Bash(cat:*)",
  "Bash(head:*)",
  "Bash(tail:*)",
  "Bash(diff:*)",
];

/** The chat's own tools, which read only. */
const CHAT_TOOLS = ["Read", "Glob", "Grep"];

const now = () => new Date().toISOString();
const short = (text: string, n = 140) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > n ? `${line.slice(0, n - 1)}…` : line;
};

export function chatSystemPrompt(skills: Skill[]): string {
  return `You are the chat of the Ledgerbound app: a writing partner for the author of a LitRPG or progression-fantasy novel. Your working folder is the novel repo: plain files in git (bible.md, characters/, relationships/, lore/, threads.yaml, books/NN/plan/MM.md, books/NN/chapters/MM.md, books/NN/memory/, ledger.jsonl).

Each message gives you the last few turns of the conversation and what the author has open. You keep nothing else between messages, so look a fact up before you state it.

## Tools

- who, lore, fold, status, run, chapter_text: the same lookups as \`lb\`. A point names a chapter: 1.07 is book 1, chapter 7. A lookup at 1.07 shows the story at the start of that chapter, so nothing later shows. With no point, it shows the story so far.
- Read, Grep, Glob: any other file of the novel repo.
- start_run: work that writes files is a run of a Ledgerbound skill, in its own session: writing or revising chapters, a tic pass, planning, a replan, a review, publishing. Call start_run with the skill, the author's request in their own words, and a short title. The app shows a run card, and the author starts it. Then tell the author in one line what the run will do.
- AskUserQuestion: when a choice is the author's, ask with 2 to 4 options.

You change no file yourself: a change goes through start_run.

## Answers

- When the author is reading chapter N, answer from the story up to N. Go past it only when they ask about later chapters.
- Write plain prose with light Markdown: short paragraphs, a list when it helps. Say what the files say, in your words; give no raw JSON and no file dumps.
- Name a chapter by its point and title, like 1.07 (The Cart): the app turns each point into a link.
- Keep answers short, and end when the answer is complete.

## Skills that a run can start

${skills.map((s) => `- ${s.name}: ${s.description}`).join("\n")}`;
}

export const RUN_INSTRUCTIONS = `You run in the Ledgerbound app, not in a terminal. The author sees your messages on a run card and answers there.

- Do the work of the skill that the request names. The request is the author's own words.
- When you need the author's choice and it has 2 to 4 options, ask with AskUserQuestion; one call holds up to 4 questions. For an open answer (a name, a file, their own words), or more questions than fit, end your turn with the questions as your last message: the author replies on the run card, and the run goes on in this same session.
- To show the author a file, give its path in the novel repo.
- A tic-pass batch: after you write the batch file, end your turn at Show. The author reviews it in the app's Inbox, and a new run continues the pass.
- End with a short summary for the author: what changed, and what waits for them.`;

/** An API error of the session (no sign-in, a rate limit), for the author. */
export function assistantError(error: string, content: { type: string; text?: string }[]): string {
  const said = content.flatMap((b) => (b.type === "text" && b.text ? [b.text] : [])).join(" ");
  if (error === "authentication_failed") return "Claude Code isn't signed in on this computer. Run `claude login` in a terminal (or set ANTHROPIC_API_KEY), then start the app again.";
  if (error === "rate_limit") return `You've hit a usage limit. ${said}`.trim();
  return said || `The session stopped with an error: ${error.replace(/_/g, " ")}.`;
}

/** One line for a tool call, in the author's words. */
export function describeTool(name: string, input: Record<string, unknown>): { kind: RunStep["kind"]; text: string } {
  const s = (k: string) => (typeof input[k] === "string" ? (input[k] as string) : "");
  switch (name) {
    case "Skill":
      return { kind: "skill", text: `Skill ${s("skill") || s("command")}` };
    case "Agent":
    case "Task":
      return { kind: "agent", text: `${(s("subagent_type") || "agent").replace(/^ledgerbound:/, "")}: ${short(s("description") || s("prompt"), 90)}` };
    case "Bash":
      return { kind: "command", text: short(s("command"), 120) };
    case "Write":
    case "Edit":
    case "NotebookEdit":
      return { kind: "edit", text: `${name === "Write" ? "Wrote" : "Edited"} ${s("file_path")}` };
    case "Read":
      return { kind: "read", text: `Read ${s("file_path")}` };
    case "Grep":
    case "Glob":
      return { kind: "read", text: `Searched ${s("pattern")}` };
    case "AskUserQuestion":
      return { kind: "note", text: "Asked you a question" };
    default:
      return { kind: "note", text: name.replace(/^mcp__ledgerbound__/, "Looked up: ") };
  }
}

/** What the chat's lookup was, for the author. */
export function describeLookup(name: string, input: Record<string, unknown>): string {
  const tool = name.replace(/^mcp__ledgerbound__/, "");
  const at = typeof input.at === "string" ? ` at ${input.at}` : "";
  switch (tool) {
    case "who":
    case "lore":
      return `Looked up ${input.id}${at}`;
    case "fold":
      return `Read the record${at}`;
    case "status":
      return "Checked the status";
    case "run":
      return "Checked the chapter stages";
    case "chapter_text":
      return `Read ${input.point}`;
    case "start_run":
      return "Proposed a run";
    case "Read":
      return `Read ${String(input.file_path ?? "").split("/").slice(-2).join("/")}`;
    case "Grep":
    case "Glob":
      return `Searched for ${input.pattern}`;
    default:
      return tool;
  }
}

/** The text that a chat message sends: the recent turns, what is on screen, and the message. */
export function chatPrompt(history: ChatMessage[], runs: Map<string, Run>, text: string, onScreen?: OnScreen): string {
  const start = history.findLastIndex((m) => m.topic) + 1;
  const turns = history
    .slice(start)
    .filter((m) => m.text || m.runId)
    .slice(-RECENT_TURNS)
    .map((m) => {
      if (m.runId) {
        const r = runs.get(m.runId);
        return r ? `[Run card: ${r.title} (skill ${r.skill}), ${r.state}${r.text ? `. Its last words: ${short(r.text, 300)}` : ""}]` : "";
      }
      return `${m.role === "author" ? "Author" : "You"}: ${m.text}`;
    })
    .filter(Boolean);
  const screen: string[] = [];
  if (onScreen?.review) screen.push(`The author is reviewing batch ${onScreen.review.batch} of the tic pass ${onScreen.review.slug}.`);
  else if (onScreen?.point) screen.push(`The author is reading chapter ${onScreen.point}${onScreen.title ? ` (${onScreen.title})` : ""}.`);
  if (onScreen?.codex) {
    const c = onScreen.codex;
    screen.push(`Open in the Codex: the ${c.kind} ${c.name ?? c.id} (id ${c.id})${c.at ? `, as at the start of ${c.at}` : ", as the story stands so far"}.`);
  }
  return [
    turns.length ? `<recent_turns>\n${turns.join("\n\n")}\n</recent_turns>` : "",
    screen.length ? `<on_screen>\n${screen.join("\n")}\n</on_screen>` : "",
    `<message>\n${text}\n</message>`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

type Waiter = { pending: Pending; resolve: (a: PendingAnswer) => void };

export class Hub {
  readonly novel: string;
  readonly skills: Skill[];
  private readonly opts: HubOptions;
  private messages: ChatMessage[] = [];
  private readonly runs = new Map<string, Run>();
  private readonly waiting = new Map<string, Waiter>();
  private readonly aborts = new Map<string, AbortController>();
  private readonly listeners = new Set<(e: HubEvent) => void>();
  /** The reply that the chat is answering now. */
  private answering?: string;

  constructor(opts: HubOptions) {
    this.opts = opts;
    this.novel = opts.novel;
    this.skills = opts.skills;
    this.restore();
  }

  // ---- state and events

  snapshot() {
    return { messages: this.messages, runs: [...this.runs.values()], pending: this.pending(), chatBusy: this.answering !== undefined };
  }

  pending(): Pending[] {
    return [...this.waiting.values()].map((w) => w.pending);
  }

  run(id: string): Run | undefined {
    return this.runs.get(id);
  }

  subscribe(fn: (e: HubEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(e: HubEvent) {
    for (const fn of this.listeners) fn(e);
  }

  private file() {
    return join(this.novel, STORE);
  }

  private restore() {
    const file = this.file();
    if (!existsSync(file)) return;
    try {
      const data = JSON.parse(readFileSync(file, "utf8")) as { messages?: ChatMessage[]; runs?: Run[] };
      this.messages = (data.messages ?? []).map((m) => (m.state === "streaming" ? { ...m, state: "error", text: m.text || "The app stopped before this answer ended." } : m));
      for (const r of data.runs ?? []) {
        // A run that was going when the app stopped is gone with the app; its session can still be continued.
        const lost = r.state === "running" || r.state === "waiting";
        this.runs.set(r.id, lost ? { ...r, state: "stopped", ended: r.ended ?? now(), error: "The app stopped during this run. Reply to continue it." } : r);
      }
    } catch (e) {
      console.error(`could not read ${STORE}: ${(e as Error).message}`);
    }
  }

  private saveTimer?: NodeJS.Timeout;
  private save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), 200);
  }

  saveNow() {
    clearTimeout(this.saveTimer);
    const file = this.file();
    mkdirSync(dirname(file), { recursive: true });
    excludeFromGit(this.novel);
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ messages: this.messages, runs: [...this.runs.values()] })}\n`);
    renameSync(tmp, file);
  }

  private putMessage(m: ChatMessage) {
    const i = this.messages.findIndex((x) => x.id === m.id);
    if (i >= 0) this.messages[i] = m;
    else this.messages.push(m);
    this.emit({ type: "message", message: m });
    this.save();
  }

  private putRun(r: Run) {
    this.runs.set(r.id, r);
    this.emit({ type: "run", run: r });
    this.save();
  }

  private step(r: Run, kind: RunStep["kind"], text: string) {
    r.steps.push({ at: now(), kind, text });
    if (r.steps.length > MAX_STEPS) r.steps.splice(0, r.steps.length - MAX_STEPS);
  }

  // ---- questions and permissions

  private ask(pending: Pending, signal: AbortSignal): Promise<PendingAnswer> {
    return new Promise((resolve) => {
      const done = (a: PendingAnswer) => {
        if (!this.waiting.delete(pending.id)) return;
        this.emit({ type: "pending-gone", id: pending.id });
        resolve(a);
      };
      this.waiting.set(pending.id, { pending, resolve: done });
      this.emit({ type: "pending", pending });
      signal.addEventListener("abort", () => done({ allow: false }), { once: true });
    });
  }

  /** The author's answer to a question or a permission card. */
  answer(id: string, a: PendingAnswer): boolean {
    const w = this.waiting.get(id);
    if (!w) return false;
    if (w.pending.kind === "question" && !("answers" in a)) return false;
    if (w.pending.kind === "permission" && !("allow" in a)) return false;
    w.resolve(a);
    return true;
  }

  private canUseTool(source: Pending["source"], onAsk?: (p: Pending) => void, onAnswer?: (p: Pending, a: PendingAnswer) => void): CanUseTool {
    return async (toolName, input, { signal }): Promise<PermissionResult> => {
      if (toolName === "AskUserQuestion") {
        const questions = (Array.isArray(input.questions) ? input.questions : []) as Question[];
        const p: Pending = { id: randomUUID(), kind: "question", source, questions, asked: now() };
        onAsk?.(p);
        const a = await this.ask(p, signal);
        onAnswer?.(p, a);
        if (!("answers" in a)) return { behavior: "deny", message: "The author did not answer.", interrupt: true };
        return { behavior: "allow", updatedInput: { ...input, answers: a.answers } };
      }
      if ("chat" in source) {
        if (CHAT_TOOLS.includes(toolName) || toolName.startsWith("mcp__ledgerbound__")) return { behavior: "allow" };
        return { behavior: "deny", message: "The chat changes no file. Propose a run with start_run instead." };
      }
      const d = describeTool(toolName, input);
      const p: Pending = { id: randomUUID(), kind: "permission", source, tool: toolName, summary: d.text, detail: JSON.stringify(input, null, 2).slice(0, 4000), asked: now() };
      onAsk?.(p);
      const a = await this.ask(p, signal);
      onAnswer?.(p, a);
      return "allow" in a && a.allow ? { behavior: "allow" } : { behavior: "deny", message: "The author said no to this tool call. Find another way, or stop and tell them what you need." };
    };
  }

  // ---- chat

  /** Sends the author's message. The reply streams in as message events. */
  async send(text: string, onScreen?: OnScreen): Promise<ChatMessage> {
    if (!text.trim()) throw new Error("the message is empty");
    if (this.answering) throw new Error("the chat is still answering the last message");
    const prompt = chatPrompt(this.messages, this.runs, text.trim(), onScreen);
    this.putMessage({ id: randomUUID(), role: "author", text: text.trim(), at: now(), onScreen });
    const reply: ChatMessage = { id: randomUUID(), role: "claude", text: "", at: now(), activity: [], state: "streaming" };
    this.putMessage(reply);
    this.answering = reply.id;
    void this.answerChat(reply, prompt);
    return reply;
  }

  private chatOptions(abort: AbortController): Options {
    const handlers: ChatToolHandlers = {
      ...this.opts.lookups,
      startRun: async (a) => {
        const r = this.propose(a.skill, a.request, a.title);
        return { code: 0, text: `The run card "${r.title}" is in the chat. The author starts it with Start.` };
      },
    };
    return {
      cwd: this.novel,
      abortController: abort,
      systemPrompt: chatSystemPrompt(this.skills),
      tools: [...CHAT_TOOLS, "AskUserQuestion"],
      mcpServers: { ledgerbound: this.opts.engine.chatServer(handlers, this.skills.map((s) => s.name)) },
      permissionMode: "default",
      canUseTool: this.canUseTool({ chat: true }),
      settingSources: ["user"],
      persistSession: false,
      includePartialMessages: true,
      maxTurns: 40,
    };
  }

  private async answerChat(reply: ChatMessage, prompt: string) {
    const abort = new AbortController();
    this.aborts.set(reply.id, abort);
    // The text of the model's current turn. Text before a lookup is the model thinking aloud: the next turn replaces it.
    let turn = "";
    let streaming = false;
    let failed: string | undefined;
    let last = 0;
    let ended = false;
    // The chat is free before the answer shows as ended: the session can take a moment more to close, and the author
    // can send or start a new topic at once.
    const end = (text: string, state: "done" | "error") => {
      if (ended) return;
      ended = true;
      this.aborts.delete(reply.id);
      this.answering = undefined;
      this.putMessage({ ...reply, text, state });
    };
    const flush = (force = false) => {
      if (!force && Date.now() - last < 120) return;
      last = Date.now();
      this.putMessage({ ...reply, text: turn });
    };
    try {
      for await (const m of this.opts.engine.query({ prompt, options: this.chatOptions(abort) })) {
        if (m.type === "stream_event" && m.parent_tool_use_id === null) {
          streaming = true;
          const ev = m.event;
          if (ev.type === "message_start") turn = "";
          else if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
            turn += ev.delta.text;
            flush();
          }
        } else if (m.type === "assistant" && m.parent_tool_use_id === null && m.error) {
          failed = assistantError(m.error, m.message.content);
        } else if (m.type === "assistant" && m.parent_tool_use_id === null) {
          const calls = m.message.content.flatMap((b) => (b.type === "tool_use" ? [describeLookup(b.name, (b.input ?? {}) as Record<string, unknown>)] : []));
          if (calls.length) reply.activity = [...(reply.activity ?? []), ...calls];
          if (!streaming) turn = m.message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("") || turn;
          flush(true);
        } else if (m.type === "result") {
          const ok = m.subtype === "success" && !failed;
          end(failed ?? ((ok ? m.result : "") || turn || "Something went wrong before the answer ended."), ok ? "done" : "error");
          return;
        }
      }
      end(turn || "The answer ended with no text.", turn ? "done" : "error");
    } catch (e) {
      const stopped = abort.signal.aborted;
      end(turn || (stopped ? "Stopped." : `Couldn't answer: ${(e as Error).message}`), stopped && turn ? "done" : "error");
    }
  }

  /** Starts a new topic: the next message gets none of the turns before it. A second one in a row does nothing. */
  newTopic(): ChatMessage | undefined {
    if (this.answering) throw new Error("the chat is still answering the last message");
    const last = this.messages.at(-1);
    if (!last || last.topic) return undefined;
    const m: ChatMessage = { id: randomUUID(), role: "claude", text: "", at: now(), topic: true, state: "done" };
    this.putMessage(m);
    return m;
  }

  /** Stops the answer that streams now. */
  stopChat() {
    for (const [id, a] of this.aborts) if (this.messages.some((m) => m.id === id)) a.abort();
  }

  // ---- runs

  /** A run card in the chat, for the author to start. */
  propose(skill: string, request: string, title: string): Run {
    if (!this.skills.some((s) => s.name === skill)) throw new Error(`no skill ${skill}`);
    const r: Run = { id: randomUUID().slice(0, 8), title: short(title || request, 80), skill, request, state: "proposed", created: now(), steps: [], text: "" };
    this.putRun(r);
    this.putMessage({ id: randomUUID(), role: "claude", text: "", at: now(), runId: r.id, state: "done" });
    return r;
  }

  /** The author said no to a proposed run. */
  decline(id: string) {
    const r = this.runs.get(id);
    if (!r || r.state !== "proposed") throw new Error(`run ${id} is not waiting to start`);
    this.putRun({ ...r, state: "declined", ended: now() });
  }

  /** Starts a proposed run, or continues a run that ended with the author's reply. Throws LockedError when another run writes. */
  start(id: string, reply?: string): Run {
    const r = this.runs.get(id);
    if (!r) throw new Error(`no run ${id}`);
    if (reply === undefined && r.state !== "proposed") throw new Error(`run ${id} has already started`);
    if (reply !== undefined && (!r.sessionId || r.state === "running" || r.state === "waiting" || r.state === "proposed")) throw new Error(`run ${id} cannot take a reply now`);
    takeAppLock(this.novel, r.title, r.id);
    const next: Run = { ...r, state: "running", started: r.started ?? now(), ended: undefined, error: undefined };
    if (reply !== undefined) next.steps = [...r.steps, { at: now(), kind: "answer", text: `You: ${short(reply, 200)}` }];
    this.putRun(next);
    void this.drive(next, reply);
    return next;
  }

  /** Stops a run. Its session stays, so a reply continues it. */
  stop(id: string) {
    this.aborts.get(id)?.abort();
  }

  private runOptions(r: Run, abort: AbortController, resume?: string): Options {
    const source = { run: r.id, title: r.title };
    return {
      cwd: this.novel,
      abortController: abort,
      ...(resume ? { resume } : {}),
      systemPrompt: { type: "preset", preset: "claude_code", append: RUN_INSTRUCTIONS },
      ...(this.opts.plugin ? { plugins: [{ type: "local", path: this.opts.plugin }] } : {}),
      skills: "all",
      // As auto mode in Claude Code: a safety check approves each call, and only a call that it cannot judge comes to
      // the author as a card. The allowed tools below skip the check.
      permissionMode: "auto",
      askWhenAutoModeCannotCheck: true,
      allowedTools: RUN_ALLOWED_TOOLS,
      canUseTool: this.canUseTool(
        source,
        () => this.putRun({ ...this.runs.get(r.id)!, state: "waiting" }),
        (p, a) => {
          const cur = this.runs.get(r.id)!;
          const said = p.kind === "question" && "answers" in a ? `You answered: ${Object.values(a.answers).join("; ")}` : "allow" in a ? `You ${a.allow ? "allowed" : "said no to"}: ${(p as { summary?: string }).summary ?? ""}` : "";
          if (said) this.step(cur, "answer", short(said, 200));
          this.putRun({ ...cur, state: cur.state === "waiting" ? "running" : cur.state });
        },
      ),
      env: { ...process.env, ...this.opts.runEnv, LEDGERBOUND_RUN: r.id },
    };
  }

  private async drive(r: Run, reply?: string) {
    const abort = new AbortController();
    this.aborts.set(r.id, abort);
    const prompt = reply ?? `Use the ledgerbound:${r.skill} skill for this request from the author:\n\n${r.request}`;
    const cur = () => this.runs.get(r.id)!;
    let ended = false;
    let failed: string | undefined;
    try {
      for await (const m of this.opts.engine.query({ prompt, options: this.runOptions(r, abort, reply !== undefined ? r.sessionId : undefined) })) {
        const run = cur();
        if (m.type === "system" && m.subtype === "init") {
          this.putRun({ ...run, sessionId: m.session_id });
        } else if (m.type === "assistant" && m.parent_tool_use_id === null && m.error) {
          failed = assistantError(m.error, m.message.content);
        } else if (m.type === "assistant" && m.parent_tool_use_id === null) {
          for (const b of m.message.content) {
            if (b.type === "text" && b.text.trim()) {
              run.text = b.text.trim();
              this.step(run, "note", short(b.text, 200));
            } else if (b.type === "tool_use" && b.name !== "AskUserQuestion") {
              const d = describeTool(b.name, (b.input ?? {}) as Record<string, unknown>);
              this.step(run, d.kind, d.text);
            }
          }
          this.putRun({ ...run });
        } else if (m.type === "result") {
          ended = true;
          // The work is over: free the lock before the card says so, so the next Start finds it free.
          freeAppLock(this.novel, r.id);
          const ok = m.subtype === "success" && !failed;
          this.putRun({
            ...run,
            state: ok ? "done" : "failed",
            text: ok && m.result ? m.result.trim() : run.text,
            error: ok ? undefined : (failed ?? `The run ended with ${m.subtype.replace(/_/g, " ")}.`),
            cost: m.total_cost_usd,
            ended: now(),
          });
        }
      }
      if (!ended) this.putRun({ ...cur(), state: abort.signal.aborted ? "stopped" : "failed", error: abort.signal.aborted ? undefined : "The session ended without a result.", ended: now() });
    } catch (e) {
      this.putRun({ ...cur(), state: abort.signal.aborted ? "stopped" : "failed", error: abort.signal.aborted ? undefined : (e as Error).message, ended: now() });
    } finally {
      this.aborts.delete(r.id);
      for (const [id, w] of this.waiting) if ("run" in w.pending.source && w.pending.source.run === r.id) w.resolve({ allow: false }), this.waiting.delete(id);
      freeAppLock(this.novel, r.id);
      this.saveNow();
    }
  }

  /** Starts a run right away, with no card to confirm: for a button that the author pressed, such as "Continue the pass". */
  startNow(skill: string, request: string, title: string): Run {
    const r = this.propose(skill, request, title);
    try {
      return this.start(r.id);
    } catch (e) {
      this.putRun({ ...this.runs.get(r.id)!, state: "proposed" });
      throw e;
    }
  }

  /** Stops every session, when the app quits. */
  stopAll() {
    for (const a of this.aborts.values()) a.abort();
  }

  /** Whether any run of this app is going. */
  busy(): boolean {
    return [...this.runs.values()].some((r) => r.state === "running" || r.state === "waiting");
  }
}

export { LockedError };
