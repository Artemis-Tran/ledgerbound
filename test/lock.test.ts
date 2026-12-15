import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { currentLock, freeLock, LOCK, STALE_MS, takeLock } from "../src/lock.ts";
import { fixtureCopy } from "./helpers.ts";

const CLI = join(import.meta.dirname, "..", "src", "cli.ts");
const lb = (args: string[], cwd: string, env: Record<string, string> = {}) =>
  spawnSync("node", [CLI, ...args], { cwd, encoding: "utf8", env: { ...process.env, LEDGERBOUND_RUN: "", ...env } });

describe("the lock", () => {
  test("a skill takes it, takes it again, and frees it; another skill is refused", () => {
    const dir = fixtureCopy();
    expect(takeLock(dir, { by: "tic-pass", what: "tic pass long-similes" })).toMatchObject({ ok: true, state: "taken" });
    expect(takeLock(dir, { by: "tic-pass", what: "tic pass long-similes, batch 1" })).toMatchObject({ ok: true, state: "refreshed" });
    expect(currentLock(dir)?.what).toBe("tic pass long-similes, batch 1");
    expect(takeLock(dir, { by: "generate-chapter", what: "chapter 1.05" })).toMatchObject({ ok: false, holder: { by: "tic-pass" } });
    expect(freeLock(dir, { by: "generate-chapter" })).toMatchObject({ ok: false });
    expect(freeLock(dir, { by: "tic-pass" })).toEqual({ ok: true, freed: true });
    expect(existsSync(join(dir, LOCK))).toBe(false);
  });

  test("a skill inside the app's run goes on under the run's lock, and leaves it for the app to free", () => {
    const dir = fixtureCopy();
    takeLock(dir, { by: "app", what: "write the next chapter", run: "r1", pid: process.pid });
    expect(takeLock(dir, { by: "generate-chapter", what: "chapter 1.05", run: "r1" })).toMatchObject({ ok: true, state: "under-run" });
    expect(takeLock(dir, { by: "generate-chapter", what: "chapter 1.05" })).toMatchObject({ ok: false });
    expect(takeLock(dir, { by: "generate-chapter", what: "chapter 1.05", run: "r2" })).toMatchObject({ ok: false });
    expect(freeLock(dir, { by: "generate-chapter", run: "r1" })).toEqual({ ok: true, freed: false });
    expect(currentLock(dir)?.run).toBe("r1");
    expect(freeLock(dir, { by: "app", run: "r1", pid: process.pid })).toEqual({ ok: true, freed: true });
  });

  test("a lock whose process is gone, or that nobody took again for a long time, is stale", () => {
    const dir = fixtureCopy();
    mkdirSync(join(dir, "runs"), { recursive: true });
    writeFileSync(join(dir, LOCK), JSON.stringify({ by: "app", what: "old", pid: 999999, host: hostname(), started: new Date().toISOString() }));
    expect(currentLock(dir)).toBeUndefined();
    const r = takeLock(dir, { by: "tic-pass", what: "tic pass" });
    expect(r).toMatchObject({ ok: true, state: "taken", stale: { what: "old" } });

    const now = Date.now();
    expect(currentLock(dir, now + STALE_MS + 1000)).toBeUndefined();
    expect(takeLock(dir, { by: "tic-pass", what: "tic pass" }, now + STALE_MS / 2)).toMatchObject({ state: "refreshed" });
    expect(currentLock(dir, now + STALE_MS + 1000)).toBeDefined();
  });

  test("lb lock take, show and free, with the app's run from LEDGERBOUND_RUN", () => {
    const dir = fixtureCopy();
    spawnSync("git", ["init", "-q"], { cwd: dir });
    expect(lb(["lock"], dir).stdout).toMatch(/^Free/);
    const take = lb(["lock", "take", "tic", "pass", "long-similes", "--by", "tic-pass"], dir);
    expect(take.status).toBe(0);
    expect(take.stdout).toMatch(/Taken: tic pass long-similes/);
    expect(readFileSync(join(dir, ".git/info/exclude"), "utf8")).toContain("runs/app.lock");

    const other = lb(["lock", "take", "chapter", "--by", "generate-chapter"], dir);
    expect(other.status).toBe(1);
    expect(other.stdout).toMatch(/HELD by another run: tic pass long-similes \(tic-pass/);
    expect(JSON.parse(lb(["lock", "--json"], dir).stdout)).toMatchObject({ held: true, lock: { by: "tic-pass" } });
    expect(lb(["lock", "free", "--by", "tic-pass"], dir).stdout).toMatch(/Freed/);

    takeLock(dir, { by: "app", what: "write the next chapter", run: "r9", pid: process.pid });
    const under = lb(["lock", "take", "chapter 1.05", "--by", "generate-chapter"], dir, { LEDGERBOUND_RUN: "r9" });
    expect(under.status).toBe(0);
    expect(under.stdout).toMatch(/goes on under it/);
    expect(lb(["lock", "free", "--by", "generate-chapter"], dir, { LEDGERBOUND_RUN: "r9" }).stdout).toMatch(/Nothing to free/);
    expect(currentLock(dir)?.run).toBe("r9");
  });
});
