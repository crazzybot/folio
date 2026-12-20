/**
 * client.ts — How a client finds the Folio server, or starts it
 * (docs/design/folio-server.md): the MCP process, the desktop shell,
 * `folio-wait`, `/folio:open`.
 *
 * 1. `server.json` names a live process whose socket answers `GET /health`:
 *    use it.
 * 2. Otherwise take `server.lock`, start `folio-mcp serve` detached, with
 *    its output in `logs/`, and wait for `server.json`.
 * 3. A client that finds the lock taken waits for `server.json` instead.
 */

import { spawn } from "node:child_process";
import { mkdirSync, openSync, closeSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { processAlive } from "../../../core/src/agents";
import { API_VERSION, compareVersions, VERSION } from "../version";
import { readServerInfo, releaseLock, serverFiles, takeLock } from "./files";
import type { ServerInfo } from "./files";

const START_TIMEOUT_MS = 5_000;
const POLL_MS = 50;
const HEALTH_TIMEOUT_MS = 2_000;

/** What `GET /health` answers. */
export interface Health {
  ok: true;
  pid: number;
  serverVersion: string;
  apiVersion: number;
}

/** A server that runs but is too old for this client: the user restarts it (**Restart Folio Server**). */
export class ServerTooOld extends Error {
  constructor(readonly serverVersion: string) {
    super(`The Folio server running is version ${serverVersion}, older than this client needs. Restart Folio Server (in Folio's browser tab), or stop the process, and it starts again in the newer version.`);
  }
}

/**
 * A JSON request to the server's socket; rejects when it doesn't answer
 * within `timeoutMs` of silence, or `signal` aborts. A long-poll gives a
 * timeout past its wait.
 */
export function callSocket<T>(
  socket: string,
  method: string,
  route: string,
  body?: unknown,
  timeoutMs = HEALTH_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<{ status: number; body: T }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const request = http.request(
      {
        socketPath: socket,
        // A call, not a client holding the server: its connection closes after
        agent: false,
        method,
        path: route,
        headers: {
          "x-folio-api": String(API_VERSION),
          ...(payload === undefined ? {} : { "content-type": "application/json", "content-length": Buffer.byteLength(payload) }),
        },
        timeout: timeoutMs,
        ...(signal === undefined ? {} : { signal }),
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let parsed: unknown = null;
          try {
            parsed = text === "" ? null : JSON.parse(text);
          } catch {
            parsed = text;
          }
          resolve({ status: response.statusCode ?? 0, body: parsed as T });
        });
      },
    );
    request.on("timeout", () => request.destroy(new Error("The Folio server didn't answer")));
    request.on("error", reject);
    request.end(payload);
  });
}

/** A running server, with what it says of itself. `older`: a newer Folio is installed than the one serving. */
export interface FoundServer extends ServerInfo {
  apiVersion: number;
  older: boolean;
}

/** The server `server.json` names, when its process runs and its socket answers. */
export async function findServer(
  dataDir: string,
  alive: (pid: number) => boolean = processAlive,
  clientVersion: string = VERSION,
): Promise<FoundServer | null> {
  const info = await readServerInfo(serverFiles(dataDir).json);
  if (info === null || !alive(info.pid)) return null;
  try {
    const { status, body } = await callSocket<Health>(info.socket, "GET", "/health");
    if (status !== 200 || body.pid !== info.pid) return null;
    return { ...info, apiVersion: body.apiVersion ?? 0, older: compareVersions(body.serverVersion, clientVersion) < 0 };
  } catch {
    return null;
  }
}

/** How to start the server: a node and the script whose `serve` command it is. */
export interface ServerCommand {
  node: string;
  script: string;
  /** Flags after `serve`. */
  args?: readonly string[];
  env?: NodeJS.ProcessEnv;
}

/** Start `serve` detached from this process, its output appended to `logs/server.log`. */
function launch(dataDir: string, command: ServerCommand): void {
  const { logs } = serverFiles(dataDir);
  mkdirSync(logs, { recursive: true });
  const log = openSync(path.join(logs, "server.log"), "a");
  try {
    const child = spawn(command.node, [command.script, "serve", "--data-dir", dataDir, ...(command.args ?? [])], {
      detached: true,
      stdio: ["ignore", log, log],
      windowsHide: true,
      // The desktop shell passes ELECTRON_RUN_AS_NODE, to run its Electron as node
      env: command.env ?? process.env,
    });
    child.unref();
  } finally {
    closeSync(log);
  }
}

/** Wait until `server.json` names a server that answers, up to `timeoutMs`. */
async function waitForServer(dataDir: string, timeoutMs: number): Promise<FoundServer | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = await findServer(dataDir);
    if (found !== null || Date.now() >= deadline) return found;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/**
 * The running server, started if there's none. Never replaces one: a
 * server too old for this client's API rejects with ServerTooOld, and the
 * user restarts it. Rejects too when none answers within the time a start
 * takes; the log in `logs/` says why.
 */
export async function ensureServer(dataDir: string, command: ServerCommand, timeoutMs = START_TIMEOUT_MS): Promise<FoundServer> {
  const found = await startedServer(dataDir, command, timeoutMs);
  if (found.apiVersion < API_VERSION) throw new ServerTooOld(found.serverVersion);
  return found;
}

async function startedServer(dataDir: string, command: ServerCommand, timeoutMs: number): Promise<FoundServer> {
  const running = await findServer(dataDir);
  if (running !== null) return running;
  mkdirSync(dataDir, { recursive: true });
  const { lock } = serverFiles(dataDir);
  let started: FoundServer | null;
  if (await takeLock(lock, processAlive)) {
    try {
      // Another client may have started one between our look and the lock
      started = (await findServer(dataDir)) ?? (launch(dataDir, command), await waitForServer(dataDir, timeoutMs));
    } finally {
      releaseLock(lock);
    }
  } else {
    started = await waitForServer(dataDir, timeoutMs);
  }
  if (started === null) throw new Error(`The Folio server didn't start; its log is in ${serverFiles(dataDir).logs}`);
  return started;
}
