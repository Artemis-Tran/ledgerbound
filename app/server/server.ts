/**
 * The app server: a JSON API over one novel repo, and the built web UI.
 * It loads the repo again for each request, so it always shows the files as they are now,
 * also after a change from Claude Code or the CLI. Chat and runs live in the hub (agent.ts), and their changes
 * reach the UI as server-sent events (/api/events).
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import type { Hub, OnScreen, PendingAnswer } from "./agent.ts";
import { approveCheckpoint, inbox, saveTicAnswer, ticBatch } from "./inbox.ts";
import { LockedError, withLock } from "./lock.ts";
import { refusal } from "./origin.ts";
import { chapterView, codex, load, overview } from "./views.ts";

export interface Options {
  /** The novel repo. */
  novel: string;
  /** The built web UI (app/web/dist). With none, only the API is served. */
  web?: string;
  /** Chat and runs. With none, the chat API answers 503. */
  hub?: Hub;
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

/** The API's reads. Returns false when the path is not one. */
function read(opts: Options, url: URL, res: ServerResponse): boolean {
  const path = url.pathname;
  const loaded = load(opts.novel);
  if (path === "/api/overview") return send(res, 200, overview(loaded)), true;
  if (path === "/api/codex") return send(res, 200, codex(loaded, url.searchParams.get("at") ?? undefined)), true;
  if (path === "/api/inbox") return send(res, 200, { ...inbox(loaded), pending: opts.hub?.pending() ?? [] }), true;
  if (path === "/api/chat") {
    if (!opts.hub) return send(res, 503, { error: NO_HUB }), true;
    return send(res, 200, { ...opts.hub.snapshot(), skills: opts.hub.skills }), true;
  }
  const m = /^\/api\/chapters\/(\d+)\.(\d+)$/.exec(path);
  if (m) {
    const view = chapterView(loaded, Number(m[1]), Number(m[2]));
    return send(res, view ? 200 : 404, view ?? { error: `no chapter ${m[1]}.${m[2]}` }), true;
  }
  const t = /^\/api\/tic-pass\/([\w.-]+)\/batches\/(\d+)$/.exec(path);
  if (t) {
    const b = ticBatch(loaded, t[1], Number(t[2]));
    return send(res, b ? 200 : 404, b ?? { error: `no waiting batch ${t[2]} in the tic pass ${t[1]}` }), true;
  }
  return false;
}

const NO_HUB = "chat is off in this server";

/** Server-sent events: each change of the chat, a run or a question card. */
function events(hub: Hub, req: IncomingMessage, res: ServerResponse) {
  res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
  res.write(": hello\n\n");
  const off = hub.subscribe((e) => res.write(`data: ${JSON.stringify(e)}\n\n`));
  const ping = setInterval(() => res.write(": ping\n\n"), 25000);
  req.on("close", () => (off(), clearInterval(ping)));
}

/** Chat, runs and answers to cards. Returns false when the path is not one. */
async function chat(hub: Hub, url: URL, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const path = url.pathname;
  const input = (await body(req)) as Record<string, unknown>;
  const str = (k: string) => (typeof input[k] === "string" ? (input[k] as string) : "");
  try {
    if (path === "/api/chat") return send(res, 200, { message: await hub.send(str("text"), input.onScreen as OnScreen | undefined) }), true;
    if (path === "/api/chat/stop") return hub.stopChat(), send(res, 200, { ok: true }), true;
    if (path === "/api/runs") {
      const make = input.start === true ? hub.startNow.bind(hub) : hub.propose.bind(hub);
      return send(res, 200, { run: make(str("skill"), str("request"), str("title")) }), true;
    }
    const r = /^\/api\/runs\/([\w-]+)\/(start|decline|stop|reply)$/.exec(path);
    if (r) {
      const [, id, act] = r;
      if (act === "start") return send(res, 200, { run: hub.start(id) }), true;
      if (act === "reply") return send(res, 200, { run: hub.start(id, str("text") || "Go on.") }), true;
      if (act === "decline") hub.decline(id);
      else hub.stop(id);
      return send(res, 200, { run: hub.run(id) }), true;
    }
    const p = /^\/api\/pending\/([\w-]+)$/.exec(path);
    if (p) {
      const ok = hub.answer(p[1], input as PendingAnswer);
      return send(res, ok ? 200 : 404, ok ? { ok } : { error: "this card is no longer waiting for an answer" }), true;
    }
  } catch (e) {
    if (e instanceof LockedError) throw e;
    return send(res, 400, { error: (e as Error).message }), true;
  }
  return false;
}

async function body(req: IncomingMessage): Promise<unknown> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 100_000) throw new Error("the request is too large");
  }
  return text ? JSON.parse(text) : {};
}

/**
 * The API's writes: the author's answers. Each one holds the lock of the novel repo while it writes.
 * Returns false when the path is not one.
 */
async function write(opts: Options, url: URL, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const path = url.pathname;
  if (/^\/api\/(chat|runs|pending)(\/|$)/.test(path)) {
    if (!opts.hub) return send(res, 503, { error: NO_HUB }), true;
    return chat(opts.hub, url, req, res);
  }
  const a = /^\/api\/checkpoints\/([\w-]+)\/approve$/.exec(path);
  if (a) {
    const r = await withLock(opts.novel, `approve ${a[1]}`, () => approveCheckpoint(opts.novel, a[1]));
    send(res, r.ok ? 200 : 409, r);
    return true;
  }
  const t = /^\/api\/tic-pass\/([\w.-]+)\/batches\/(\d+)\/answer$/.exec(path);
  if (t) {
    const input = await body(req);
    try {
      const answer = await withLock(opts.novel, `tic pass ${t[1]}, answer for batch ${t[2]}`, () => saveTicAnswer(load(opts.novel), t[1], Number(t[2]), input));
      send(res, 200, { answer });
    } catch (e) {
      if (e instanceof LockedError) throw e;
      send(res, 400, { error: (e as Error).message });
    }
    return true;
  }
  return false;
}

/** The API. Returns false when the path is not an API path. */
async function api(opts: Options, url: URL, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  if (!url.pathname.startsWith("/api/")) return false;
  const refused = refusal(req);
  if (refused) return send(res, 403, { error: refused }), true;
  if (url.pathname === "/api/events" && req.method === "GET") {
    if (!opts.hub) return send(res, 503, { error: NO_HUB }), true;
    return events(opts.hub, req, res), true;
  }
  const handled = req.method === "POST" ? await write(opts, url, req, res) : req.method === "GET" ? read(opts, url, res) : false;
  if (!handled) send(res, req.method === "GET" || req.method === "POST" ? 404 : 405, { error: `no API path ${req.method} ${url.pathname}` });
  return true;
}

/** A file of the web UI. A path with no file gets index.html, so the UI can use its own routes. */
function file(web: string, url: URL, res: ServerResponse) {
  const root = resolve(web);
  let p = resolve(join(root, normalize(decodeURIComponent(url.pathname))));
  if (p !== root && !p.startsWith(root + sep)) return send(res, 403, { error: "outside the web folder" });
  if (!existsSync(p) || statSync(p).isDirectory()) p = join(root, "index.html");
  if (!existsSync(p)) return send(res, 404, { error: "the web UI is not built: run `npm run build` in app/" });
  res.writeHead(200, { "content-type": TYPES[extname(p)] ?? "application/octet-stream" });
  res.end(readFileSync(p));
}

export function makeServer(opts: Options): Server {
  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const started = Date.now();
    // A slow API call blocks every other one, so it is worth seeing in the terminal.
    res.on("finish", () => {
      const ms = Date.now() - started;
      if (url.pathname.startsWith("/api/") && ms > 1000) console.log(`slow: ${url.pathname}${url.search} took ${(ms / 1000).toFixed(1)}s`);
    });
    try {
      if (await api(opts, url, req, res)) return;
      if (req.method !== "GET") return send(res, 405, { error: "only GET outside the API" });
      if (opts.web) return file(opts.web, url, res);
      send(res, 404, { error: "not found" });
    } catch (e) {
      if (e instanceof LockedError) return send(res, 423, { error: e.message, lock: e.holder });
      console.error(`${url.pathname}: ${(e as Error).stack ?? e}`);
      send(res, 500, { error: (e as Error).message });
    }
  });
}
