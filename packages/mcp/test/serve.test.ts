import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { callSocket, ensureServer, findServer, ServerTooOld } from "../src/serve/client";
import type { Health } from "../src/serve/client";
import { Daemon, TOO_OLD } from "../src/serve/daemon";
import { API_VERSION, compareVersions } from "../src/version";
import { readServerInfo, serverFiles } from "../src/serve/files";
import { ensureServer as ensureAs } from "../../core/src/serverClient";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** A process id that ran and is gone. */
const deadPid = () => spawnSync(process.execPath, ["-e", ""]).pid;

let dataDir = "";
let daemons: Daemon[] = [];

function daemon(options: Partial<ConstructorParameters<typeof Daemon>[0]> = {}): Daemon {
  const d = new Daemon({ dataDir, ...options });
  daemons.push(d);
  return d;
}

beforeEach(() => {
  // Short: a socket's path has a length limit
  dataDir = mkdtempSync(path.join(os.tmpdir(), "fs-"));
  daemons = [];
});

afterEach(async () => {
  for (const d of daemons) d.stop(false);
  // Windows: a workspace's watchers let go of the folder a moment after they close
  await new Promise((resolve) => setTimeout(resolve, 50));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe("the server process", () => {
  it("listens, writes server.json and answers /health on the socket", async () => {
    expect(await daemon().start()).toBe("started");
    const files = serverFiles(dataDir);
    const info = await readServerInfo(files.json);
    expect(info).toMatchObject({ version: 1, pid: process.pid, socket: files.socket });
    expect(info?.port).toBeGreaterThan(0);
    if (process.platform !== "win32") expect(statSync(files.socket).mode & 0o777).toBe(0o600);
    const { status, body } = await callSocket<Health>(files.socket, "GET", "/health");
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true, pid: process.pid });
    expect((await findServer(dataDir))?.pid).toBe(process.pid);
  });

  it("doesn't start a second server on the same data folder", async () => {
    expect(await daemon().start()).toBe("started");
    expect(await daemon().start()).toBe("running");
  });

  it("removes its files when it stops", async () => {
    const d = daemon();
    await d.start();
    d.stop();
    const files = serverFiles(dataDir);
    expect(existsSync(files.json)).toBe(false);
    expect(existsSync(files.pid)).toBe(false);
    if (process.platform !== "win32") expect(existsSync(files.socket)).toBe(false);
    expect(await findServer(dataDir)).toBeNull();
  });

  it("starts over a stale server.pid and socket", async () => {
    const files = serverFiles(dataDir);
    writeFileSync(files.pid, `${deadPid()}\n`);
    if (process.platform !== "win32") writeFileSync(files.socket, "");
    expect(await daemon().start()).toBe("started");
    expect(readFileSync(files.pid, "utf8").trim()).toBe(String(process.pid));
  });

  it("stops once it has had no client for its idle time, and not while one holds it", async () => {
    let stopped = false;
    const d = daemon({ idleMs: 150, onStop: () => (stopped = true) });
    await d.start();
    const release = d.hold();
    await sleep(300);
    expect(stopped).toBe(false);
    release();
    await sleep(100);
    // A client back within the idle time keeps it
    const again = d.hold();
    await sleep(200);
    expect(stopped).toBe(false);
    again();
    await sleep(300);
    expect(stopped).toBe(true);
    expect(existsSync(serverFiles(dataDir).json)).toBe(false);
  });

  it("counts a connection held open on the socket as a client", async () => {
    const d = daemon();
    await d.start();
    const http = await import("node:http");
    const agent = new http.Agent({ keepAlive: true });
    await new Promise<void>((resolve, reject) => {
      http.get({ socketPath: serverFiles(dataDir).socket, path: "/health", agent }, (res) => {
        res.resume();
        res.on("end", resolve);
      }).on("error", reject);
    });
    expect(d.clients).toBe(1);
    agent.destroy();
    await sleep(50);
    expect(d.clients).toBe(0);
  });
});

describe("finding or starting the server", () => {
  let script = "";
  const started: number[] = [];

  beforeAll(async () => {
    // The package as it ships, for a detached `serve`
    const out = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-bundle-"));
    script = path.join(out, "folio-mcp.mjs");
    await build({
      entryPoints: [path.join(__dirname, "..", "src", "index.ts")],
      outfile: script,
      bundle: true,
      platform: "node",
      format: "esm",
      banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
      logLevel: "silent",
    });
  });

  afterEach(async () => {
    for (const pid of started.splice(0)) {
      try {
        process.kill(pid);
      } catch {
        // Gone already
      }
    }
    await sleep(100);
  });

  afterAll(() => rmSync(path.dirname(script), { recursive: true, force: true }));

  const command = () => ({ node: process.execPath, script, args: ["--idle-seconds", "30"] });

  it("starts one detached, with its output in logs/", async () => {
    const info = await ensureServer(dataDir, command());
    started.push(info.pid);
    expect(info.pid).not.toBe(process.pid);
    expect((await findServer(dataDir))?.pid).toBe(info.pid);
    expect(readFileSync(path.join(serverFiles(dataDir).logs, "server.log"), "utf8")).toContain(`(pid ${info.pid})`);
    // A second client uses it
    expect((await ensureServer(dataDir, command())).pid).toBe(info.pid);
  });

  it("starts it the caller's way when it gives one: the desktop app's utility process", async () => {
    const calls: [string[], string][] = [];
    const start = (args: string[], log: string) => {
      calls.push([args, log]);
      spawn(process.execPath, [script, ...args], { detached: true, stdio: "ignore" }).unref();
    };
    const info = await ensureServer(dataDir, { node: "", script, args: ["--idle-seconds", "30"], start });
    started.push(info.pid);
    expect(calls).toEqual([[["serve", "--data-dir", dataDir, "--idle-seconds", "30"], path.join(serverFiles(dataDir).logs, "server.log")]]);
  });

  it("ends with one server when clients start at once", async () => {
    const infos = await Promise.all([0, 1, 2, 3].map(() => ensureServer(dataDir, command())));
    started.push(...new Set(infos.map((i) => i.pid)));
    expect(new Set(infos.map((i) => i.pid)).size).toBe(1);
  });

  it("starts a new one over a stale server.json and server.lock", async () => {
    const files = serverFiles(dataDir);
    const dead = deadPid();
    writeFileSync(files.json, JSON.stringify({ version: 1, pid: dead, serverVersion: "0.1.0", port: 1, socket: files.socket, startedAt: "x" }));
    writeFileSync(files.lock, `${dead}\n`);
    expect(await findServer(dataDir)).toBeNull();
    const info = await ensureServer(dataDir, command());
    started.push(info.pid);
    expect(info.pid).not.toBe(dead);
    expect(existsSync(files.lock)).toBe(false);
  });
});

/** A request to the TCP listener, with the headers given as they are (Host included). */
function callTcp(port: number, method: string, route: string, headers: Record<string, string> = {}): Promise<number> {
  return new Promise((resolve, reject) => {
    import("node:http").then((http) => {
      const request = http.request({ host: "127.0.0.1", port, method, path: route, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      request.on("error", reject);
      request.end();
    }, reject);
  });
}

describe("security", () => {
  let port = 0;
  let socket = "";
  let one = { id: "", token: "" };
  let two = { id: "", token: "" };

  beforeEach(async () => {
    const d = daemon();
    await d.start();
    port = d.info?.port ?? 0;
    socket = serverFiles(dataDir).socket;
    const folders = [mkdtempSync(path.join(dataDir, "one-")), mkdtempSync(path.join(dataDir, "two-"))];
    const opened = await Promise.all(folders.map(async (root) => (await callSocket<{ id: string; token: string }>(socket, "POST", "/w", { root })).body));
    one = opened[0] ?? one;
    two = opened[1] ?? two;
  });

  it("listens on loopback only", async () => {
    const info = await readServerInfo(serverFiles(dataDir).json);
    expect(info?.port).toBe(port);
    const server = daemons[0] as unknown as { tcpServer: import("node:http").Server };
    expect((server.tcpServer.address() as import("node:net").AddressInfo).address).toBe("127.0.0.1");
  });

  it("refuses a wrong Host, a foreign Origin and a cross-site request", async () => {
    const api = `/api/w/${one.id}/documents`;
    expect(await callTcp(port, "GET", "/health")).toBe(200);
    expect(await callTcp(port, "GET", "/health", { host: `localhost:${port}` })).toBe(200);
    expect(await callTcp(port, "GET", "/health", { host: `evil.example:${port}` })).toBe(403);
    expect(await callTcp(port, "GET", "/health", { host: "127.0.0.1" })).toBe(403);
    expect(await callTcp(port, "GET", api, { "x-folio-token": one.token, origin: "https://evil.example" })).toBe(403);
    expect(await callTcp(port, "GET", api, { "x-folio-token": one.token, origin: `http://localhost:${port}` })).toBe(403);
    expect(await callTcp(port, "GET", api, { "x-folio-token": one.token, "sec-fetch-site": "cross-site" })).toBe(403);
    expect(await callTcp(port, "GET", api, { "x-folio-token": one.token, origin: `http://127.0.0.1:${port}`, "sec-fetch-site": "same-origin" })).not.toBe(403);
  });

  it("lets the desktop app's page call a workspace's API, and nothing else", async () => {
    const api = `/api/w/${one.id}/documents`;
    const shell = { origin: "app://bundle", "sec-fetch-site": "cross-site" };
    // Its preflight, then the call itself, with the CORS answer for that origin only
    const preflight = await fetch(`http://127.0.0.1:${port}${api}`, {
      method: "OPTIONS",
      headers: { ...shell, "access-control-request-method": "GET", "access-control-request-headers": "x-folio-token" },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("app://bundle");
    expect(preflight.headers.get("access-control-allow-headers")).toContain("x-folio-token");
    const called = await fetch(`http://127.0.0.1:${port}${api}`, { headers: { ...shell, "x-folio-token": one.token } });
    expect(called.status).toBe(200);
    expect(called.headers.get("access-control-allow-origin")).toBe("app://bundle");
    // Still its token, and that workspace's
    expect(await callTcp(port, "GET", api, shell)).toBe(401);
    expect(await callTcp(port, "GET", api, { ...shell, "x-folio-token": two.token })).toBe(401);
    // Not the UI's pages, the files, shutting down or the socket's routes
    expect(await callTcp(port, "POST", "/shutdown", { ...shell, "x-folio-token": one.token })).toBe(403);
    expect(await callTcp(port, "GET", `/w/${one.id}`, shell)).toBe(403);
    expect(await callTcp(port, "GET", `/w/${one.id}/@workspace/a.png`, shell)).toBe(403);
    expect(await callTcp(port, "OPTIONS", "/shutdown", shell)).toBe(403);
    // Another origin gets no CORS answer
    const other = await fetch(`http://127.0.0.1:${port}${api}`, { headers: { origin: "https://evil.example", "x-folio-token": one.token } });
    expect(other.status).toBe(403);
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("opens a workspace's routes with its own token only", async () => {
    const api = `/api/w/${one.id}/documents`;
    expect(await callTcp(port, "GET", api)).toBe(401);
    expect(await callTcp(port, "GET", api, { "x-folio-token": two.token })).toBe(401);
    expect(await callTcp(port, "GET", api, { "x-folio-token": `${one.token}x` })).toBe(401);
    expect(await callTcp(port, "GET", api, { "x-folio-token": one.token })).not.toBe(401);
    expect(await callTcp(port, "GET", "/api/w/0000000000000000/documents", { "x-folio-token": one.token })).toBe(401);
  });

  it("keeps opening a folder and getting a token to the socket", async () => {
    expect(await callTcp(port, "POST", "/w", { "x-folio-token": one.token })).toBe(404);
    expect(await callTcp(port, "GET", `/w/${one.id}/token`, { "x-folio-token": one.token })).toBe(404);
    expect((await callSocket<{ token: string }>(socket, "GET", `/w/${one.id}/token`)).body.token).toBe(one.token);
    expect((await callSocket(socket, "POST", "/w", { root: "relative/folder" })).status).toBe(400);
    expect((await callSocket(socket, "POST", "/w", { root: path.join(dataDir, "missing") })).status).toBe(404);
    // The same folder twice is one workspace, with one token
    const again = await callSocket<{ id: string; token: string }>(socket, "POST", "/w", { root: daemons[0]?.workspaces.get(one.id)?.root });
    expect(again.body).toMatchObject(one);
  });

  it("shuts down from a tab only with a token", async () => {
    expect(await callTcp(port, "POST", "/shutdown")).toBe(401);
    expect(await callTcp(port, "POST", "/shutdown", { "x-folio-token": one.token })).toBe(200);
    await sleep(50);
    expect(existsSync(serverFiles(dataDir).json)).toBe(false);
  });
});

describe("versions", () => {
  const command = { node: process.execPath, script: "unused.mjs" };

  it("compares versions", () => {
    expect(compareVersions("0.12.0", "0.13.0")).toBe(-1);
    expect(compareVersions("0.13.0", "0.12.9")).toBe(1);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("0.0.0-dev", "0.1.0")).toBe(-1);
  });

  it("reports its versions, and that a newer Folio is installed than the one serving", async () => {
    await daemon({ serverVersion: "0.0.1" }).start();
    const { body } = await callSocket<{ apiVersion: number; serverVersion: string }>(serverFiles(dataDir).socket, "GET", "/health");
    expect(body).toMatchObject({ apiVersion: API_VERSION, serverVersion: "0.0.1" });
    expect(await findServer(dataDir, undefined, "0.12.0")).toMatchObject({ older: true, apiVersion: API_VERSION });
    expect(await findServer(dataDir, undefined, "0.0.1")).toMatchObject({ older: false });
    expect((await ensureServer(dataDir, command)).pid).toBe(process.pid);
  });

  it("refuses a client that needs a newer API, which says to restart it", async () => {
    await daemon({ serverVersion: "0.0.1", apiVersion: API_VERSION - 1 }).start();
    const { status, body } = await callSocket<{ error: string }>(serverFiles(dataDir).socket, "POST", "/w", { root: dataDir });
    expect(status).toBe(426);
    expect(body.error).toBe(TOO_OLD);
    const refused = await ensureServer(dataDir, command).catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(ServerTooOld);
    expect((refused as Error).message).toContain("Restart Folio Server");
    // It's never replaced on its own
    expect((await findServer(dataDir))?.pid).toBe(process.pid);
  });

  it("hears of a newer client on the socket, and tells the pages once", async () => {
    const d = daemon({ serverVersion: "0.0.1" });
    await d.start();
    const socket = serverFiles(dataDir).socket;
    const { body: opened } = await callSocket<{ id: string; token: string }>(socket, "POST", "/w", { root: dataDir });
    const told: unknown[] = [];
    const send = d.events.sendAll.bind(d.events);
    d.events.sendAll = (name, data) => {
      if (name === "server:newer") told.push(data);
      send(name, data);
    };
    await findServer(dataDir, undefined, "0.5.0");
    await findServer(dataDir, undefined, "0.5.0");
    // An older one, or one that isn't a version, changes nothing
    await findServer(dataDir, undefined, "0.4.0");
    await callSocket(socket, "GET", "/health", undefined, undefined, undefined, { "x-folio-version": "latest" });
    expect(told).toEqual([{ version: "0.5.0" }]);
    const { body: health } = await callSocket<Health>(socket, "GET", "/health");
    expect(health.newer).toBe("0.5.0");
    const { body } = await callSocket<{ serverVersion: string; newer: string | null }>(socket, "GET", `/api/w/${opened.id}/server`);
    expect(body).toEqual({ serverVersion: "0.0.1", newer: "0.5.0" });
  });

  it("doesn't take a page's word for a newer version", async () => {
    const d = daemon({ serverVersion: "0.0.1" });
    await d.start();
    const { body: opened } = await callSocket<{ id: string; token: string }>(serverFiles(dataDir).socket, "POST", "/w", { root: dataDir });
    const port = d.info?.port ?? 0;
    expect(await callTcp(port, "GET", `/api/w/${opened.id}/server`, { "x-folio-token": opened.token, "x-folio-version": "9.0.0" })).toBe(200);
    expect(d.newer).toBeNull();
  });

  it("restarts from a tab, leaving the next start to the newest client it saw", async () => {
    const d = daemon({ serverVersion: "0.0.1" });
    await d.start();
    const files = serverFiles(dataDir);
    const { body: opened } = await callSocket<{ id: string; token: string }>(files.socket, "POST", "/w", { root: dataDir });
    await findServer(dataDir, undefined, "0.5.0");
    expect(await callTcp(d.info?.port ?? 0, "POST", `/api/w/${opened.id}/server/restart`, { "x-folio-token": opened.token })).toBe(200);
    await sleep(50);
    expect(existsSync(files.json)).toBe(false);
    expect(JSON.parse(readFileSync(files.restart, "utf8"))).toMatchObject({ version: "0.5.0" });
    // An older client waits for the newer one, rather than start its own
    // (its command would fail: there's no such script)
    const older = ensureAs(dataDir, command, 5_000, "0.4.0");
    await sleep(200);
    const newer = daemon({ serverVersion: "0.5.0" });
    await newer.start();
    expect((await older).serverVersion).toBe("0.5.0");
    expect(existsSync(files.restart)).toBe(false);
  });

  it("restarts without a newer client seen as it stops", async () => {
    const d = daemon({ serverVersion: "0.0.1" });
    await d.start();
    const files = serverFiles(dataDir);
    expect((await callSocket(files.socket, "POST", "/shutdown")).status).toBe(200);
    await sleep(50);
    expect(existsSync(files.json)).toBe(false);
    expect(existsSync(files.restart)).toBe(false);
  });
});
