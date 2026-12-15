#!/usr/bin/env node
/**
 * Starts the app: `node app/server/main.ts <novel repo> [--port 4317] [--host 127.0.0.1]`.
 * Open http://localhost:4317 on this computer. For the phone, use `--host 0.0.0.0` and your Tailscale address.
 */
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Hub } from "./agent.ts";
import { claudeEngine, LEDGERBOUND_ROOT, pluginInstalled, runEnv } from "./claude.ts";
import { lookups } from "./lookups.ts";
import { makeServer } from "./server.ts";
import { listSkills } from "./skills.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { port: { type: "string", default: "4317" }, host: { type: "string", default: "127.0.0.1" } },
});

const novel = resolve(positionals[0] ?? process.cwd());
if (!existsSync(join(novel, "project.yaml"))) {
  console.error(`${novel} is not a novel repo: it has no project.yaml. Give the path of a novel repo.`);
  process.exit(1);
}
const web = join(dirname(fileURLToPath(import.meta.url)), "..", "web", "dist");
const port = Number(values.port);

const plugin = pluginInstalled() ? undefined : LEDGERBOUND_ROOT;
const hub = new Hub({ novel, engine: claudeEngine, lookups: lookups(novel), skills: listSkills(), plugin, runEnv: runEnv() });
const quit = () => {
  hub.stopAll();
  hub.saveNow();
  process.exit(0);
};
process.on("SIGINT", quit);
process.on("SIGTERM", quit);

makeServer({ novel, web, hub }).listen(port, values.host, () => {
  console.log(`Ledgerbound app: http://${values.host === "0.0.0.0" ? "localhost" : values.host}:${port}`);
  console.log(`Novel: ${novel}`);
  console.log(`Chat and runs sign in as your Claude Code (claude login), or with ANTHROPIC_API_KEY. Runs load ${plugin ? "this repo as the plugin" : "your installed Ledgerbound plugin"}.`);
  if (!existsSync(web)) console.log("The web UI is not built yet: run `npm install && npm run build` in app/.");
});
