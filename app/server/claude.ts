/**
 * The real engine of chat and runs: the Claude Agent SDK, signed in as the author's own Claude Code (`claude login`)
 * or with their ANTHROPIC_API_KEY. This is the only file that loads the SDK.
 */
import { createSdkMcpServer, query, tool } from "@anthropic-ai/claude-agent-sdk";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { z } from "zod";
import type { ChatToolHandlers, Engine } from "./agent.ts";
import { CLI, LEDGERBOUND_ROOT } from "./lookups.ts";

const point = z.string().regex(/^\d+\.\d{1,2}$/).describe("A chapter point like 1.07 (book 1, chapter 7): the story as at the start of that chapter. Leave out for the story so far.");

const text = async (p: Promise<{ code: number; text: string }>) => {
  const r = await p;
  return { content: [{ type: "text" as const, text: r.text || "(no output)" }], ...(r.code > 1 ? { isError: true } : {}) };
};

export const claudeEngine: Engine = {
  query: (params) => query(params),
  chatServer(h: ChatToolHandlers, skills: string[]) {
    const readOnly = { readOnlyHint: true };
    return createSdkMcpServer({
      name: "ledgerbound",
      version: "1.0.0",
      tools: [
        tool("who", "A character as at the start of a chapter: who they are, their arc so far, voice card, record state, and where they were last seen. Like `lb who <id> --at <point>`.", { id: z.string().describe("The character's ID, like ivo"), at: point.optional() }, (a) => text(h.who(a)), { annotations: readOnly }),
        tool("lore", "A lore entry as at the start of a chapter. Like `lb lore <id> --at <point>`.", { id: z.string().describe("The lore entry's ID"), at: point.optional() }, (a) => text(h.lore(a)), { annotations: readOnly }),
        tool(
          "fold",
          "The record (levels, ranks, items, places, the day) at a point, from the committed ledger. Like `lb fold`.",
          { at: point.optional(), entity: z.string().optional().describe("Only this entity, by ID") },
          (a) => text(h.fold(a)),
          { annotations: readOnly },
        ),
        tool("status", "The checkpoints of the novel and the next step. Like `lb status`.", {}, () => text(h.status()), { annotations: readOnly }),
        tool("run", "The stage of each chapter of a book, and the next step. Like `lb run`.", { book: z.number().int().positive().optional() }, (a) => text(h.run(a)), { annotations: readOnly }),
        tool(
          "chapter_text",
          "The text of a written chapter with line numbers: all of it, or the lines from..to.",
          { point: z.string().describe("The chapter, like 1.07"), from: z.number().int().positive().optional(), to: z.number().int().positive().optional() },
          (a) => text(h.chapterText(a)),
          { annotations: readOnly },
        ),
        tool(
          "start_run",
          "Propose a run of a Ledgerbound skill for work that writes files. The app shows a run card, and the author starts it.",
          {
            skill: z.enum(skills as [string, ...string[]]).describe("The skill to run"),
            request: z.string().describe("The author's request for the skill, in their own words, with every detail they gave"),
            title: z.string().describe("A short title for the run card, like 'Write chapter 1.08'"),
          },
          (a) => text(h.startRun(a)),
        ),
      ],
    });
  },
};

/**
 * Whether the author's Claude Code has the Ledgerbound plugin on already. Then a run uses theirs, and the app does not
 * load this repo a second time under the same name.
 */
export function pluginInstalled(home = homedir()): boolean {
  const file = join(home, ".claude", "settings.json");
  if (!existsSync(file)) return false;
  try {
    const enabled = (JSON.parse(readFileSync(file, "utf8")) as { enabledPlugins?: Record<string, boolean> }).enabledPlugins ?? {};
    return Object.entries(enabled).some(([id, on]) => on && id.split("@")[0] === "ledgerbound");
  } catch {
    return false;
  }
}

/**
 * The environment of a run: an `lb` on PATH that runs this repo's CLI, so the skills find it as in Claude Code.
 * On Windows the author's own `lb` (npm link) stays in use.
 */
export function runEnv(): Record<string, string> {
  if (process.platform === "win32") return {};
  const dir = join(tmpdir(), `ledgerbound-app-bin-${process.getuid?.() ?? "user"}`);
  mkdirSync(dir, { recursive: true });
  const shim = join(dir, "lb");
  writeFileSync(shim, `#!/bin/sh\nexec "${process.execPath}" "${CLI}" "$@"\n`);
  chmodSync(shim, 0o755);
  return { PATH: [dir, process.env.PATH ?? ""].join(delimiter) };
}

export { LEDGERBOUND_ROOT };
