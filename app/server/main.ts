#!/usr/bin/env node
/**
 * Starts the app: `node app/server/main.ts <novel repo> [--port 4317] [--host 127.0.0.1]`.
 * Open http://localhost:4317 on this computer. For the phone, use `--host 0.0.0.0` and your Tailscale address.
 */
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { makeServer } from "./server.ts";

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

makeServer({ novel, web }).listen(port, values.host, () => {
  console.log(`Ledgerbound app: http://${values.host === "0.0.0.0" ? "localhost" : values.host}:${port}`);
  console.log(`Novel: ${novel}`);
  if (!existsSync(web)) console.log("The web UI is not built yet: run `npm install && npm run build` in app/.");
});
