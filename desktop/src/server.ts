/**
 * server.ts — The desktop app as a client of the Folio server
 * (docs/design/folio-server.md, The desktop app): it finds the server, or
 * starts it from its own copy of the MCP package, so the app never depends
 * on the plugin or npm. Then it holds a connection to the socket for as
 * long as it runs, so the server counts it as a client and stays up.
 *
 * The app's copy runs in a utility process of the app (main.ts), not as a
 * detached Node: the packaged app's `runAsNode` fuse is off, so its
 * executable can't run as Node, and a utility process doesn't need it. So
 * a server the app started ends when the app quits; one an agent started
 * runs on, detached.
 *
 * The server sends events on that connection: `/folio:open` asks the app to
 * open a folder (docs/design/folio-server.md, `/folio:open`). When the
 * connection drops (the server was restarted, or crashed), the app
 * connects again, which starts the newest server.
 *
 * Restart Folio Server, when a newer Folio is installed than the server
 * running: the app asks it to exit and starts its own copy at once
 * (`restart`).
 */

import { readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { processAlive } from "../../packages/core/src/agents";
import { callSocket, ensureServer, findServer, VERSION_HEADER } from "../../packages/core/src/serverClient";
import type { FoundServer, ServerCommand } from "../../packages/core/src/serverClient";

// Not again sooner than this after a connection that dropped: a server that keeps failing
const RETRY_MS = 5_000;
// How long a server asked to exit takes, at most
const GONE_MS = 5_000;

/** Where the app's copy of the MCP package's bundle is: its resources, or the repository's build. */
export function serverScript(packaged: boolean, resourcesPath: string, appPath: string): string {
  return packaged
    ? path.join(resourcesPath, "server", "folio-mcp.mjs")
    : // `npm run build` in packages/mcp
      path.join(appPath, "..", "packages", "mcp", "dist", "folio-mcp.mjs");
}

/** The version of the app's copy, which its build writes beside it (packages/mcp/build.mjs); "0.0.0" when it can't be read. */
export function bundledVersion(script: string): string {
  try {
    const { version } = JSON.parse(readFileSync(path.join(path.dirname(script), "version.json"), "utf8")) as { version?: unknown };
    return typeof version === "string" ? version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

/** Runs `script` with `args` as a child of the app, its output appended to file `log`: Electron's utilityProcess, in main.ts. */
export type ForkServer = (script: string, args: string[], log: string) => void;

/** How to start the server: the bundle's `serve`, forked by the app. */
export function serverCommand(script: string, fork: ForkServer): ServerCommand {
  // `node` is for a detached start, which `start` replaces
  return { node: "", script, start: (args, log) => fork(script, args, log) };
}

/** What the server tells the app on its held request. */
export type ServerEvent = { event: "open"; root: string } | { event: "trash"; id: string; folder: string };

/** Whether `folder` is one Stored data set aside in the data folder (`removing-…`), the only kind the app trashes for the server. */
export function trashable(dataDir: string, folder: string): boolean {
  const inside = path.relative(dataDir, folder);
  const first = inside.split(/[\\/]/)[0] ?? "";
  return !path.isAbsolute(inside) && !inside.startsWith("..") && /^removing-\d+-[0-9a-f]+$/.test(first) && inside !== first;
}

/** An event from one line of the held request, or null for anything else (the first line, a newer server's events). */
export function serverEvent(line: string): ServerEvent | null {
  try {
    const value = JSON.parse(line) as { event?: unknown; root?: unknown; id?: unknown; folder?: unknown };
    if (value.event === "open" && typeof value.root === "string" && path.isAbsolute(value.root)) return { event: "open", root: value.root };
    // A folder the server set aside in its data folder, for the Trash (packages/mcp/src/serve/shells.ts)
    if (value.event === "trash" && typeof value.id === "string" && typeof value.folder === "string" && path.isAbsolute(value.folder)) {
      return { event: "trash", id: value.id, folder: value.folder };
    }
  } catch {
    // Not JSON: ignored
  }
  return null;
}

export interface ServerClientOptions {
  dataDir: string;
  command: ServerCommand;
  /** The version of the app's copy (bundledVersion): the server tells its pages when it's newer than itself. */
  clientVersion?: string;
  /** Told each time the app is connected to a server, a new one after a restart. */
  onConnected?: (server: FoundServer) => void;
  /** An event the server sends the app: `{ event: "open", root }` from `/folio:open`. */
  onEvent?: (event: ServerEvent) => void;
  /** Told why the app couldn't connect; it tries again on the next drop or `connect`. */
  onError?: (error: Error) => void;
  /** Finds or starts the server (client.ts); for tests. */
  ensure?: typeof ensureServer;
  retryMs?: number;
}

export class ServerClient {
  private held: http.ClientRequest | null = null;
  private connecting: Promise<FoundServer | null> | null = null;
  private closed = false;
  private retry: NodeJS.Timeout | undefined;
  /** The server the app is connected to now. */
  server: FoundServer | null = null;

  constructor(private readonly options: ServerClientOptions) {}

  /** The server connected now, or the one being connected to, waiting at most `ms`. */
  async ready(ms: number): Promise<FoundServer | null> {
    if (this.server !== null) return this.server;
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms)));
    try {
      return await Promise.race([this.connect(), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Connect, starting the server if none runs; resolves to it, or null when it couldn't (onError says why). */
  connect(): Promise<FoundServer | null> {
    this.connecting ??= this.attempt().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async attempt(): Promise<FoundServer | null> {
    if (this.closed) return null;
    // Held already: a retry after a restart that connected sooner
    if (this.held !== null && this.server !== null) return this.server;
    try {
      const server = await (this.options.ensure ?? ensureServer)(this.options.dataDir, this.options.command, undefined, this.options.clientVersion);
      await this.hold(server);
      this.server = server;
      this.options.onConnected?.(server);
      return server;
    } catch (err) {
      this.options.onError?.(err as Error);
      return null;
    }
  }

  /** Hold `GET /hold` open on the server's socket; resolves once it answers. */
  private hold(server: FoundServer): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = http.request({ socketPath: server.socket, agent: false, method: "GET", path: "/hold" });
      let answered = false;
      request.on("response", (response) => {
        if (response.statusCode !== 200) {
          response.resume();
          reject(new Error(`The Folio server refused the app (${response.statusCode ?? "no status"})`));
          return;
        }
        answered = true;
        this.held = request;
        resolve();
        let buffer = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          buffer += chunk;
          let end;
          while ((end = buffer.indexOf("\n")) >= 0) {
            const event = serverEvent(buffer.slice(0, end));
            buffer = buffer.slice(end + 1);
            if (event !== null) this.options.onEvent?.(event);
          }
        });
        response.on("close", () => this.dropped(request));
      });
      request.on("error", (err) => {
        if (!answered) reject(err);
        else this.dropped(request);
      });
      request.end();
    });
  }

  /** The held connection closed: the server went. Connect again, a little later. */
  private dropped(request: http.ClientRequest): void {
    if (this.held !== request) return;
    this.held = null;
    this.server = null;
    if (this.closed) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => void this.connect(), this.options.retryMs ?? RETRY_MS);
  }

  /**
   * Restart Folio Server: the server running exits, connected or too old
   * to connect to, and the app connects again at once, starting its own
   * copy; older clients leave the start to it (packages/core/src/serverClient.ts).
   * Resolves to the new server, or null when it didn't start (onError says why).
   */
  async restart(): Promise<FoundServer | null> {
    const version = this.options.clientVersion ?? "0.0.0";
    const running = this.server ?? (await findServer(this.options.dataDir, processAlive, version));
    if (running !== null) {
      const { status } = await callSocket(running.socket, "POST", "/shutdown", undefined, undefined, undefined, { [VERSION_HEADER]: version });
      if (status !== 200) throw new Error(`The Folio server answered ${status}`);
      // Let go now, so the connect below doesn't find the old one still held
      const held = this.held;
      this.held = null;
      this.server = null;
      held?.destroy();
      await this.gone(running.pid);
    }
    clearTimeout(this.retry);
    return this.connect();
  }

  /** Wait until server.json no longer names process `pid`, a few seconds at most. */
  private async gone(pid: number): Promise<void> {
    const deadline = Date.now() + GONE_MS;
    while (Date.now() < deadline) {
      const found = await findServer(this.options.dataDir, processAlive);
      if (found === null || found.pid !== pid) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  /** The app is quitting: let go of the server, which stays up for its other clients. */
  close(): void {
    this.closed = true;
    clearTimeout(this.retry);
    this.held?.destroy();
    this.held = null;
    this.server = null;
  }
}
