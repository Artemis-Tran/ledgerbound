import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { makeServer } from "./server.ts";
import { chapterView, codex, load, overview } from "./views.ts";

const EXAMPLE = new URL("../../examples/tiny-standalone", import.meta.url).pathname;

describe("app views", () => {
  const loaded = load(EXAMPLE);

  it("lists the book with each planned chapter and its stage", () => {
    const o = overview(loaded);
    expect(o.title).toBeTruthy();
    const book = o.books.find((b) => b.book === 1)!;
    expect(book.chapters.map((c) => c.point)).toEqual(["1.01", "1.02", "1.03", "1.04", "1.05", "1.06"]);
    expect(book.chapters[0]).toMatchObject({ title: "Level Three", written: true });
    expect(book.chapters[1].written).toBe(false);
    // The app is read-only: the stages come from lb run, which must not write its report into the novel repo.
    expect(existsSync(join(EXAMPLE, "runs"))).toBe(false);
  });

  it("gives a chapter's prose and memory", () => {
    const c = chapterView(loaded, 1, 1)!;
    expect(c.prose).toMatch(/^Ivo wanted the token/);
    expect(c.memory?.summary).toBeTruthy();
    expect(chapterView(loaded, 1, 99)).toBeUndefined();
  });

  it("keeps later chapters out of the Codex at a point", () => {
    const start = codex(loaded, "1.01");
    const later = codex(loaded, "1.02");
    // Before 1.01 nothing is planted yet; after it, the threads planted in 1.01 are open.
    expect(start.threads.find((t) => t.id === "red-pages")?.state).toBe("not-yet");
    expect(later.threads.find((t) => t.id === "red-pages")?.state).toBe("open");
    // A character is seen only in chapters before the point.
    const ivo = (x: typeof start) => x.characters.find((c) => c.role === "protagonist")!;
    expect(ivo(start).appearances).toEqual([]);
    expect(ivo(later).appearances).toEqual(["1.01"]);
  });

  it("shows the story so far with no point: after the last chapter written, not after the plans", () => {
    const end = codex(loaded);
    expect(end.point).toBeNull();
    expect(end.threads.find((t) => t.id === "red-pages")?.state).toBe("open");
    expect(end.threads.find((t) => t.id === "cracked-lamp")?.state).toBe("not-yet");
    expect(end.record.entities.length).toBeGreaterThan(0);
  });
});

describe("app server", () => {
  it("serves the API", async () => {
    const server = makeServer({ novel: EXAMPLE }).listen(0);
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const o = await fetch(`${base}/api/overview`);
      expect(o.status).toBe(200);
      expect((await fetch(`${base}/api/chapters/1.01`)).status).toBe(200);
      expect((await fetch(`${base}/api/chapters/1.99`)).status).toBe(404);
      expect((await fetch(`${base}/api/codex?at=1.02`)).status).toBe(200);
      expect((await fetch(`${base}/api/overview`, { method: "POST" })).status).toBe(404);
      expect((await fetch(`${base}/api/overview`, { method: "DELETE" })).status).toBe(405);
    } finally {
      server.close();
    }
  });
});
