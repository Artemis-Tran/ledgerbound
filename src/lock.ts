/**
 * The lock of a novel repo (`runs/app.lock`): one run writes at a time, from the app or from Claude Code.
 *
 * A holder is a run of the app (`run` set, from LEDGERBOUND_RUN) or a skill in Claude Code (`by`, with no run). A skill
 * that the app started takes the lock with the run's ID, so it finds the app's lock and goes on under it.
 * A lock is stale when its process is gone, or when nobody took it again for STALE_MS; the next run takes it over.
 * The lock file stays out of git (`.git/info/exclude`), so a commit never takes it along.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";

export const LOCK = "runs/app.lock";
/** The app's own files in a novel repo: the chat and the runs. Git ignores them too. */
export const APP_DIR = "runs/app/";
export const STALE_MS = 2 * 60 * 60 * 1000;

export interface LockInfo {
  /** Who holds it: "app", or the name of a skill. */
  by: string;
  /** What it does, for the author: "approve bible", "tic pass long-similes, batch 2". */
  what: string;
  /** The app's run that holds it, when the app started the work. */
  run?: string;
  /** The process that holds it, when it lives as long as the lock (the app). A skill's lock has none. */
  pid?: number;
  host: string;
  started: string;
  /** The last time the holder took the lock again. */
  refreshed?: string;
}

export interface Holder {
  by: string;
  run?: string;
}

export type TakeResult =
  | { ok: true; lock: LockInfo; state: "taken" | "refreshed" | "under-run"; stale?: LockInfo }
  | { ok: false; holder: LockInfo };

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function readLock(root: string): LockInfo | undefined {
  const path = join(root, LOCK);
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as LockInfo;
  } catch {
    return undefined;
  }
}

function isStale(info: LockInfo, now: number): boolean {
  if (now - Date.parse(info.refreshed ?? info.started) > STALE_MS) return true;
  return info.pid !== undefined && info.host === hostname() && !alive(info.pid);
}

/** The lock that holds now, or undefined when there is none or it is stale. */
export function currentLock(root: string, now = Date.now()): LockInfo | undefined {
  const info = readLock(root);
  return info && !isStale(info, now) ? info : undefined;
}

/** The same holder: the same run of the app, or the same skill in Claude Code. */
export function sameHolder(lock: LockInfo, who: Holder): boolean {
  if (lock.run || who.run) return lock.run === who.run;
  return lock.by === who.by;
}

/** Keeps the lock file and the app's files out of git, in `.git/info/exclude`. */
export function excludeFromGit(root: string) {
  const exclude = join(root, ".git", "info", "exclude");
  if (!existsSync(join(root, ".git"))) return;
  const text = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
  const lines = text.split(/\r?\n/);
  const missing = [LOCK, APP_DIR].filter((p) => !lines.includes(p));
  if (!missing.length) return;
  mkdirSync(dirname(exclude), { recursive: true });
  appendFileSync(exclude, `${text && !text.endsWith("\n") ? "\n" : ""}${missing.join("\n")}\n`);
}

/**
 * Takes the lock for `who`. The same holder takes it again to say it is still at work ("refreshed"). A skill inside
 * the app's run finds the run's lock and leaves it as it is ("under-run"). Fails when another run holds it.
 */
export function takeLock(root: string, who: Holder & { what: string; pid?: number }, now = Date.now()): TakeResult {
  const found = readLock(root);
  const stale = found && isStale(found, now) ? found : undefined;
  const holder = stale ? undefined : found;
  const at = new Date(now).toISOString();
  if (holder && !sameHolder(holder, who)) return { ok: false, holder };
  if (holder?.pid !== undefined && who.pid === undefined) return { ok: true, lock: holder, state: "under-run" };
  const lock: LockInfo = holder
    ? { ...holder, what: who.what, refreshed: at }
    : { by: who.by, what: who.what, ...(who.run ? { run: who.run } : {}), ...(who.pid !== undefined ? { pid: who.pid } : {}), host: hostname(), started: at };
  mkdirSync(dirname(join(root, LOCK)), { recursive: true });
  excludeFromGit(root);
  writeFileSync(join(root, LOCK), `${JSON.stringify(lock, null, 2)}\n`);
  return { ok: true, lock, state: holder ? "refreshed" : "taken", ...(stale ? { stale } : {}) };
}

/**
 * Frees the lock of `who`. A skill inside the app's run leaves the run's lock: the app frees it when the run ends.
 * Fails when another run holds it; with no lock, there is nothing to free.
 */
export function freeLock(root: string, who: Holder & { pid?: number }, now = Date.now()): { ok: true; freed: boolean } | { ok: false; holder: LockInfo } {
  const holder = currentLock(root, now);
  if (!holder) {
    rmSync(join(root, LOCK), { force: true });
    return { ok: true, freed: false };
  }
  if (!sameHolder(holder, who)) return { ok: false, holder };
  if (holder.pid !== undefined && who.pid === undefined) return { ok: true, freed: false };
  rmSync(join(root, LOCK), { force: true });
  return { ok: true, freed: true };
}

/** The holder in the author's words: "tic pass long-similes (tic-pass, since 2026-12-15T04:13:08Z)". */
export function describeLock(lock: LockInfo): string {
  return `${lock.what} (${lock.run ? `the app's run ${lock.run}` : lock.by}, since ${lock.started})`;
}
