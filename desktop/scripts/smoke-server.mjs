// Starts the packaged app (electron-builder --dir) with a home of its own,
// and checks that it starts its Folio server, then stops it when it quits.
// Only a packaged app has Electron's fuses: the dev app can't show that the
// way it starts the server works there (docs/design/folio-server.md, The
// desktop app). Run by CI's package job: `node scripts/smoke-server.mjs`.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const release = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "release");
const START_MS = 60_000;
const STOP_MS = 15_000;

/** The unpacked app's executable for this machine. */
function executable() {
  if (process.platform === "darwin") {
    // mac-arm64 for Apple Silicon, mac for Intel
    const dir = path.join(release, process.arch === "arm64" ? "mac-arm64" : "mac");
    return path.join(dir, "Folio.app", "Contents", "MacOS", "Folio");
  }
  const dir = path.join(release, process.platform === "win32" ? "win-unpacked" : "linux-unpacked");
  // Linux names it after the package unless told otherwise
  const names = process.platform === "win32" ? ["Folio.exe"] : ["folio", "Folio", "markdown-previewer-desktop"];
  const name = names.find((n) => readdirSync(dir).includes(n));
  if (name === undefined) throw new Error(`No executable in ${dir}`);
  return path.join(dir, name);
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(what, ms, check) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const value = check();
    if (value) return value;
    await sleep(250);
  }
  throw new Error(`Timed out: ${what}`);
}

const app = executable();
if (!existsSync(app)) throw new Error(`No packaged app at ${app}: run electron-builder --dir first`);
// Short: the server's socket is in it, and a socket's path has a length limit
const home = mkdtempSync(path.join(os.tmpdir(), "fsmoke-"));
const dataDir = path.join(home, ".folio");
const env = { ...process.env, HOME: home, USERPROFILE: home };
delete env.ELECTRON_RUN_AS_NODE;
// The unpacked Linux app's chrome-sandbox isn't setuid, as an installed one is
const args = [`--user-data-dir=${path.join(home, "app-data")}`, ...(process.platform === "linux" ? ["--no-sandbox"] : [])];
const child = spawn(app, args, { env, stdio: ["ignore", "pipe", "pipe"] });
let output = "";
child.stdout.on("data", (d) => (output += d));
child.stderr.on("data", (d) => (output += d));

let failed = false;
try {
  const info = await until("the app's Folio server to start", START_MS, () => {
    try {
      const info = JSON.parse(readFileSync(path.join(dataDir, "server.json"), "utf8"));
      return alive(info.pid) ? info : null;
    } catch {
      return null;
    }
  });
  console.log(`The packaged app started its Folio server ${info.serverVersion} (pid ${info.pid}).`);
  if (process.platform !== "win32") {
    // It quits as on ⌘Q, and the server it started goes with it
    child.kill("SIGTERM");
    await until("the server to stop with the app", STOP_MS, () => !alive(info.pid));
    console.log("It stopped when the app quit.");
  }
} catch (err) {
  failed = true;
  console.error(err.message);
  console.error(`App output:\n${output}`);
  const log = path.join(dataDir, "logs", "server.log");
  console.error(`Server log:\n${existsSync(log) ? readFileSync(log, "utf8") : "(none)"}`);
} finally {
  if (child.exitCode === null) {
    if (process.platform === "win32") execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill("SIGKILL");
  }
  await sleep(500);
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(failed ? 1 : 0);
