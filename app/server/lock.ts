/**
 * The lock of a novel repo (`runs/app.lock`): one run writes at a time, from the app or from Claude Code.
 * A lock whose process is gone, or that is older than STALE_MS, is stale, and the next run takes it.
 * The lock file stays out of git (`.git/info/exclude`), so a commit never takes it along.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";

export const LOCK = "runs/app.lock";
export const STALE_MS = 2 * 60 * 60 * 1000;

export interface LockInfo {
  /** Who holds it: "app", or the name of a skill. */
  by: string;
  /** What it does, for the author: "approve bible", "tic pass long-similes, batch 2". */
  what: string;
  pid: number;
  host: string;
  started: string;
}

export class LockedError extends Error {
  readonly holder: LockInfo;
  constructor(holder: LockInfo) {
    super(`another run is writing to this novel: ${holder.what} (${holder.by}, since ${holder.started})`);
    this.holder = holder;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The lock that holds now, or undefined when there is none or it is stale. */
export function currentLock(root: string, now = Date.now()): LockInfo | undefined {
  const path = join(root, LOCK);
  if (!existsSync(path)) return undefined;
  let info: LockInfo;
  try {
    info = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
  if (now - Date.parse(info.started) > STALE_MS) return undefined;
  if (info.host === hostname() && !alive(info.pid)) return undefined;
  return info;
}

function excludeFromGit(root: string) {
  const exclude = join(root, ".git", "info", "exclude");
  if (!existsSync(join(root, ".git"))) return;
  const text = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
  if (text.split(/\r?\n/).includes(LOCK)) return;
  mkdirSync(dirname(exclude), { recursive: true });
  appendFileSync(exclude, `${text && !text.endsWith("\n") ? "\n" : ""}${LOCK}\n`);
}

/** Runs `fn` while this process holds the lock. Throws LockedError when another run holds it. */
export async function withLock<T>(root: string, what: string, fn: () => T | Promise<T>): Promise<T> {
  const holder = currentLock(root);
  if (holder) throw new LockedError(holder);
  const path = join(root, LOCK);
  mkdirSync(dirname(path), { recursive: true });
  excludeFromGit(root);
  const info: LockInfo = { by: "app", what, pid: process.pid, host: hostname(), started: new Date().toISOString() };
  writeFileSync(path, `${JSON.stringify(info, null, 2)}\n`);
  try {
    return await fn();
  } finally {
    rmSync(path, { force: true });
  }
}
