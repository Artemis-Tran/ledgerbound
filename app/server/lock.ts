/**
 * The app's side of the lock of a novel repo (src/lock.ts): the app holds it while it writes an answer or does a run.
 */
import { currentLock, describeLock, freeLock, LOCK, takeLock, type LockInfo } from "../../src/lock.ts";

export { currentLock, LOCK, type LockInfo };

export class LockedError extends Error {
  readonly holder: LockInfo;
  constructor(holder: LockInfo) {
    super(`another run is writing to this novel: ${describeLock(holder)}`);
    this.holder = holder;
  }
}

/** Takes the lock for the app, for `run` when it is a run. Throws LockedError when another run holds it. */
export function takeAppLock(root: string, what: string, run?: string): LockInfo {
  const r = takeLock(root, { by: "app", what, run, pid: process.pid });
  if (!r.ok) throw new LockedError(r.holder);
  return r.lock;
}

export function freeAppLock(root: string, run?: string) {
  freeLock(root, { by: "app", run, pid: process.pid });
}

/** Runs `fn` while this process holds the lock. Throws LockedError when another run holds it. */
export async function withLock<T>(root: string, what: string, fn: () => T | Promise<T>): Promise<T> {
  takeAppLock(root, what);
  try {
    return await fn();
  } finally {
    freeAppLock(root);
  }
}
