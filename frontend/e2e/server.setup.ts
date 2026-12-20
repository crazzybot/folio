/**
 * Starts a Folio server on a copy of the sample project, with its own data
 * folder (never ~/.folio), and gives the tests the sample's link in
 * FOLIO_E2E_URL. The server stops when the tests end.
 */

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "packages", "mcp", "dist", "folio-mcp.mjs");

export default async function setup(): Promise<() => Promise<void>> {
  if (!existsSync(SCRIPT)) throw new Error(`No ${SCRIPT}: run \`npm run build\` in packages/mcp first`);
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-e2e-"));
  const server = spawn(process.execPath, [SCRIPT, "serve", "--sample", "--data-dir", dataDir, "--idle-seconds", "600"], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const url = await new Promise<string>((resolve, reject) => {
    let out = "";
    server.stdout.setEncoding("utf8");
    server.stdout.on("data", (chunk: string) => {
      out += chunk;
      const found = /^http:\/\/\S+$/m.exec(out)?.[0];
      if (found !== undefined) resolve(found);
    });
    server.on("exit", (code) => reject(new Error(`The Folio server exited (${code}):\n${out}`)));
    setTimeout(() => reject(new Error(`No link from the Folio server in 10 s:\n${out}`)), 10_000);
  });
  process.env["FOLIO_E2E_URL"] = url;
  process.env["FOLIO_E2E_DATA"] = dataDir;
  return async () => {
    server.kill();
    await new Promise((resolve) => server.once("exit", resolve));
    rmSync(dataDir, { recursive: true, force: true });
  };
}
