/**
 * The skills that a run can start, from skills/<name>/SKILL.md: the same skills as in Claude Code.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LEDGERBOUND_ROOT } from "./lookups.ts";

export interface Skill {
  name: string;
  description: string;
}

/** The skills that only read: the chat does their work itself, so a run never starts them. */
const READ_ONLY = new Set(["check-prose", "check-continuity"]);

export function listSkills(root = LEDGERBOUND_ROOT): Skill[] {
  const dir = join(root, "skills");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => !READ_ONLY.has(name) && existsSync(join(dir, name, "SKILL.md")))
    .sort()
    .map((name) => {
      // Read as Claude Code reads it: a description is one line, and need not be strict YAML (it may hold ": ").
      const m = /^description:\s*(.+)$/m.exec(readFileSync(join(dir, name, "SKILL.md"), "utf8"));
      return { name, description: m ? m[1].trim() : "" };
    });
}
