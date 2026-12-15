/**
 * The app server: a read-only JSON API over one novel repo, and the built web UI.
 * It loads the repo again for each request, so it always shows the files as they are now,
 * also after a change from Claude Code or the CLI.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { chapterView, codex, load, overview } from "./views.ts";

export interface Options {
  /** The novel repo. */
  novel: string;
  /** The built web UI (app/web/dist). With none, only the API is served. */
  web?: string;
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

/** The API. Returns false when the path is not an API path. */
function api(opts: Options, url: URL, res: ServerResponse): boolean {
  const path = url.pathname;
  if (!path.startsWith("/api/")) return false;
  const loaded = load(opts.novel);
  if (path === "/api/overview") return send(res, 200, overview(loaded)), true;
  if (path === "/api/codex") return send(res, 200, codex(loaded, url.searchParams.get("at") ?? undefined)), true;
  const m = /^\/api\/chapters\/(\d+)\.(\d+)$/.exec(path);
  if (m) {
    const view = chapterView(loaded, Number(m[1]), Number(m[2]));
    return send(res, view ? 200 : 404, view ?? { error: `no chapter ${m[1]}.${m[2]}` }), true;
  }
  send(res, 404, { error: `no API path ${path}` });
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
  return createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const started = Date.now();
    // A slow API call blocks every other one, so it is worth seeing in the terminal.
    res.on("finish", () => {
      const ms = Date.now() - started;
      if (url.pathname.startsWith("/api/") && ms > 1000) console.log(`slow: ${url.pathname}${url.search} took ${(ms / 1000).toFixed(1)}s`);
    });
    if (req.method !== "GET") return send(res, 405, { error: "the app is read-only for now" });
    try {
      if (api(opts, url, res)) return;
      if (opts.web) return file(opts.web, url, res);
      send(res, 404, { error: "not found" });
    } catch (e) {
      console.error(`${url.pathname}: ${(e as Error).stack ?? e}`);
      send(res, 500, { error: (e as Error).message });
    }
  });
}
