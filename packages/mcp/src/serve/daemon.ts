/**
 * daemon.ts — The Folio server (docs/design/folio-server.md): one process per
 * user, started by the first client that needs it (client.ts), serving one
 * HTTP API on two listeners:
 *
 * - a Unix socket (a named pipe on Windows), mode 0600, for local clients:
 *   the file's permissions are the check;
 * - loopback TCP on a random port, for browser tabs.
 *
 * It counts its clients: a connection held open on the socket, a tab's
 * event stream. With none left it waits `idleMs`, then exits, removing
 * `server.json`, so a client that comes back meanwhile finds it running.
 */

import { existsSync, promises as fs, mkdirSync, rmSync, watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { processAlive, requestStop } from "../../../core/src/agents";
import { CONTENT_SECURITY_POLICY, MIME_TYPES } from "../../../core/src/csp";
import { MarksStore } from "../../../core/src/marks";
import { MAX_IMAGE_BYTES, NOTE_IMAGE_TYPES } from "../../../core/src/noteImages";
import { ReadsStore } from "../../../core/src/reads";
import { GitBases, parseBases } from "../../../core/src/gitBases";
import { installSample } from "../../../core/src/sample";
import type { SampleSource } from "../../../core/src/sample";
import { ViewState } from "../../../core/src/viewState";
import type { ScanOptions } from "../../../core/src/scanner";
import {
  frameworksSetting,
  maxDepthSetting,
  readSharedSettings,
  sharedSettingsPatch,
  sharedSettingsPath,
  sharedSettingsView,
  skipDirsSetting,
  writeSharedSettings,
} from "../../../core/src/settings";
import { watchRecords } from "../../../core/src/watcher";
import { Workspace } from "../../../core/src/workspace";
import { API_VERSION, compareVersions, VERSION } from "../version";
import { callSocket, findServer, VERSION_HEADER } from "./client";
import { readRestart, releaseLock, removeRestart, removeServerInfo, serverFiles, takeLock, writeRestart, writeServerInfo } from "./files";
import type { ServerFiles, ServerInfo } from "./files";
import { ApiError, errorStatus, fields, handleApi } from "./api";
import { EventStreams } from "./events";
import { hostAllowed, originAllowed, SHELL_CORS, SHELL_ORIGIN, shellRoute, TOKEN_HEADER } from "./security";
import { Sessions } from "./sessions";
import { Shells } from "./shells";
import { StoredRoutes } from "./stored";
import { CLOSE_GRACE_MS, Workspaces } from "./workspaces";

export const IDLE_MS = 10 * 60_000;
/** After Restart Folio Server, how long older clients leave starting the next server to the newest (client.ts). */
export const RESTART_WAIT_MS = 20_000;
// A version a client names: "0.12.0", "0.13.0-beta.1"
const VERSION_FORMAT = /^\d+\.\d+\.\d+(?:-[\w.]+)?$/;

/** Which listener a request came in on. */
export type Listener = "socket" | "tcp";

export interface DaemonOptions {
  dataDir: string;
  /** How long to stay with no client (default 10 minutes). */
  idleMs?: number;
  /** Called once it has stopped by itself, when idle or asked to. */
  onStop?: () => void;
  /** The versions it reports; the package's by default. For tests. */
  serverVersion?: string;
  apiVersion?: number;
  /** The user's settings, read again on each scan; the data folder's settings.json by default. */
  settings?: () => Record<string, unknown>;
  /** How long a workspace stays open with no tab on it. */
  closeGraceMs?: number;
  /** The UI's files, the frontend's build; none: no UI is served. */
  uiDir?: string | null;
}

/** The header a client sends the API version it needs in. */
export const API_HEADER = "x-folio-api";

/** What a server too old for its client answers: 426, with this. */
export const TOO_OLD = "This Folio server is older than this client. Restart Folio Server to use the newer one.";

// A request's body: the API's are small JSON
const MAX_BODY = 1024 * 1024;

/** A request's body, refused past `max` bytes. */
async function readBody(req: http.IncomingMessage, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > max) throw new ApiError(413, "Request too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** A request's JSON body, or undefined without one. */
export async function readJson(req: http.IncomingMessage): Promise<unknown> {
  const body = await readBody(req, MAX_BODY);
  if (body.length === 0) return undefined;
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    throw new ApiError(400, "Expected JSON");
  }
}

/** Send a fetch Response (the core's image server answers with one). */
async function sendResponse(res: http.ServerResponse, response: Response): Promise<void> {
  const body = Buffer.from(await response.arrayBuffer());
  res.writeHead(response.status, { ...Object.fromEntries(response.headers), "content-length": body.length, "cache-control": "no-store" });
  res.end(body);
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(text), "cache-control": "no-store" });
  res.end(text);
}

export class Daemon {
  readonly files: ServerFiles;
  readonly serverVersion: string;
  readonly apiVersion: number;
  private readonly idleMs: number;
  private readonly onStop: () => void;
  private socketServer: http.Server | null = null;
  private tcpServer: http.Server | null = null;
  private held = 0;
  private idleTimer: NodeJS.Timeout | undefined;
  private stopped = false;
  info: ServerInfo | null = null;
  readonly workspaces: Workspaces;
  /** The desktop apps holding the server (`GET /hold`): `/folio:open` and Stored data tell them things. */
  readonly shells = new Shells();
  /** Compare With: the branch each repository is compared with (core/src/gitBases.ts). */
  readonly gitBases: GitBases;
  /** Settings → Stored data, for the desktop app (stored.ts). */
  readonly stored: StoredRoutes;
  /** The newest client that has called, when newer than this server: the UI offers Restart Folio Server. */
  newer: string | null = null;
  /** Whether a desktop app has connected since the server started: the first tidies the data folder. */
  private tidied = false;
  /** The agents' MCP processes attached (sessions.ts). */
  readonly sessions: Sessions;
  readonly marks: MarksStore;
  readonly reads: ReadsStore;
  readonly events = new EventStreams();
  /** The browser's view preferences, the same for every tab (core/src/viewState.ts). */
  readonly viewState: ViewState;
  private stopWatching: (() => void)[] = [];

  constructor(private readonly options: DaemonOptions) {
    this.files = serverFiles(options.dataDir);
    this.idleMs = options.idleMs ?? IDLE_MS;
    this.onStop = options.onStop ?? (() => {});
    this.serverVersion = options.serverVersion ?? VERSION;
    this.apiVersion = options.apiVersion ?? API_VERSION;
    this.marks = new MarksStore(options.dataDir);
    this.reads = new ReadsStore(options.dataDir);
    this.viewState = new ViewState(path.join(options.dataDir, "browser-view-state.json"));
    this.viewState.load();
    this.workspaces = new Workspaces((root, id) => this.backend(root, id), options.closeGraceMs ?? CLOSE_GRACE_MS);
    this.sessions = new Sessions({ dataDir: options.dataDir, workspaces: this.workspaces, settings: () => this.settings() });
    this.gitBases = new GitBases(path.join(options.dataDir, "git-bases.json"));
    this.stored = new StoredRoutes({
      stores: { dataDir: options.dataDir, marks: this.marks, reads: this.reads },
      trash: (folder) => this.shells.trash(folder),
      changed: () => {
        this.events.sendAll("marks:changed");
        this.events.sendAll("reads:changed");
        for (const workspace of this.workspaces.all()) void workspace.backend.requests.refresh();
      },
    });
  }

  private settings(): Record<string, unknown> {
    return this.options.settings?.() ?? readSharedSettings(this.options.dataDir) ?? {};
  }

  /** The scan options from the user's settings, as the app and the MCP server read them. */
  private scanOptions(): ScanOptions {
    const settings = this.settings();
    return {
      skipDirs: new Set(skipDirsSetting(settings["skipDirs"])),
      maxDepth: maxDepthSetting(settings["maxDepth"]),
      frameworks: frameworksSetting(settings["frameworks"]),
    };
  }

  /** A workspace's backend, over the server's stores. */
  private backend(root: string, id: string): Workspace {
    const send = (name: string) => (data?: unknown) => this.events.send(id, name, data ?? null);
    return new Workspace({
      root,
      dataDir: this.options.dataDir,
      marks: this.marks,
      reads: this.reads,
      scanOptions: () => this.scanOptions(),
      chosenBase: (mainCheckout) => this.gitBases.chosen(mainCheckout),
      events: {
        workspaceChanged: send("workspace:changed"),
        filesChanged: send("files:changed"),
        marksChanged: send("marks:changed"),
        readsChanged: send("reads:changed"),
        agentsChanged: send("agents:changed"),
        requestsChanged: send("requests:changed"),
        // For the desktop app's notification when an agent answers
        requestNews: send("requests:news"),
        gitChanged: send("git:changed"),
      },
    });
  }

  /**
   * Watch what other processes change for every workspace: marks (the
   * desktop app, MCP servers), and the shared settings (the desktop app, the
   * user in an editor).
   */
  private watchShared(): void {
    // Marks and reads written by another process: the desktop app, an MCP server
    this.stopWatching.push(watchRecords(this.marks.folder, (id) => this.marks.changedOutside(id), () => this.events.sendAll("marks:changed")));
    this.stopWatching.push(watchRecords(this.reads.folder, (id) => this.reads.changedOutside(id), () => this.events.sendAll("reads:changed")));
    const settings = sharedSettingsPath(this.options.dataDir);
    let watcher: FSWatcher | null = null;
    try {
      watcher = watch(path.dirname(settings), (_event, filename) => {
        // Written through a temporary file and a rename: either name may be reported, or none
        if (filename !== null && !filename.startsWith(path.basename(settings))) return;
        this.settingsChanged();
      });
      watcher.on("error", () => watcher?.close());
    } catch {
      // An unwatchable data folder: a tab sees settings changes on reload
    }
    this.stopWatching.push(() => {
      clearTimeout(this.settingsTimer);
      watcher?.close();
    });
  }

  private settingsTimer: NodeJS.Timeout | undefined;

  /** The shared settings changed, here or in another process: the tabs are told once the writes settle. */
  private settingsChanged(): void {
    clearTimeout(this.settingsTimer);
    this.settingsTimer = setTimeout(() => {
      if (this.stopped) return;
      this.events.sendAll("settings:changed", sharedSettingsView(this.settings()));
      // New scan options: the tabs scan again, and each workspace watches with them
      for (const workspace of this.workspaces.all()) workspace.backend.rescan();
      this.events.sendAll("workspace:changed");
    }, 200);
  }

  /**
   * Listen and write `server.json`. Resolves to "running" without starting
   * when another server holds `server.pid`: there's one per data folder.
   */
  async start(): Promise<"started" | "running"> {
    mkdirSync(this.options.dataDir, { recursive: true });
    if (!(await takeLock(this.files.pid, processAlive))) return "running";
    try {
      // We hold server.pid: a socket file left is a dead server's
      if (process.platform !== "win32") rmSync(this.files.socket, { force: true });
      this.socketServer = this.listener("socket");
      this.tcpServer = this.listener("tcp");
      // Made with no permissions for others, rather than changed after
      const umask = process.umask(0o077);
      try {
        await listen(this.socketServer, { path: this.files.socket });
      } finally {
        process.umask(umask);
      }
      if (process.platform !== "win32") await fs.chmod(this.files.socket, 0o600);
      await listen(this.tcpServer, { host: "127.0.0.1", port: 0 });
      const { port } = this.tcpServer.address() as AddressInfo;
      const info = { pid: process.pid, serverVersion: this.serverVersion, port, socket: this.files.socket, startedAt: new Date().toISOString() };
      await writeServerInfo(this.files.json, info);
      this.info = { version: 1, ...info };
      // The restart that asked for this version, or an older one, is done
      const wanted = await readRestart(this.files.restart);
      if (wanted !== null && compareVersions(this.serverVersion, wanted.version) >= 0) removeRestart(this.files.restart);
    } catch (err) {
      this.close();
      throw err;
    }
    this.watchShared();
    this.idleCheck();
    return "started";
  }

  private listener(via: Listener): http.Server {
    const server = http.createServer((req, res) => {
      void this.handle(req, res, via).catch((err: unknown) => {
        if (res.headersSent) res.destroy();
        else sendJson(res, errorStatus(err), { error: err instanceof Error ? err.message : String(err) });
      });
    });
    // A local client holds a connection open for as long as it uses the server
    if (via === "socket") {
      server.on("connection", (socket) => {
        const release = this.hold();
        socket.once("close", release);
      });
    }
    return server;
  }

  /** Count a client until the function returned is called. */
  hold(): () => void {
    this.held++;
    clearTimeout(this.idleTimer);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.held--;
      this.idleCheck();
    };
  }

  get clients(): number {
    return this.held;
  }

  private idleCheck(): void {
    clearTimeout(this.idleTimer);
    if (this.held > 0 || this.stopped) return;
    this.idleTimer = setTimeout(() => this.stop(), this.idleMs);
  }

  /** Why a request on the TCP listener is refused before routing, or null (security.ts). */
  private refusal(req: http.IncomingMessage, route: string): string | null {
    const port = this.info?.port ?? 0;
    const { host, origin } = req.headers;
    if (!hostAllowed(host, port)) return "Wrong host";
    // The desktop app's page, cross-site by its scheme: a workspace's API only
    if (origin === SHELL_ORIGIN) return shellRoute(route) ? null : "Wrong origin";
    if (!originAllowed(origin, host ?? "")) return "Wrong origin";
    // Sent by browsers on every request: a page of another site, even
    // through an <img> or a form, is refused
    const site = req.headers["sec-fetch-site"];
    if (site !== undefined && site !== "same-origin" && site !== "none") return "Cross-site request";
    return null;
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse, via: Listener): Promise<void> {
    const url = new URL(req.url ?? "/", "http://folio");
    const route = url.pathname;
    if (via === "tcp") {
      const refused = this.refusal(req, route);
      if (refused !== null) throw new ApiError(403, refused);
      if (req.headers.origin === SHELL_ORIGIN) {
        for (const [name, value] of Object.entries(SHELL_CORS)) res.setHeader(name, value);
        if (req.method === "OPTIONS") {
          res.writeHead(204).end();
          return;
        }
      }
    }
    const token = req.headers[TOKEN_HEADER];
    // Only a local client's version counts: a page could name any
    if (via === "socket") this.clientVersion(req.headers[VERSION_HEADER]);
    if (req.method === "GET" && route === "/health") {
      sendJson(res, 200, { ok: true, pid: process.pid, serverVersion: this.serverVersion, apiVersion: this.apiVersion, newer: this.newer });
      return;
    }
    // A client that needs a newer API is refused, and says so: the user
    // restarts the server, and the newest client starts it again
    const needs = Number(req.headers[API_HEADER]);
    if (Number.isInteger(needs) && needs > this.apiVersion) {
      sendJson(res, 426, { error: TOO_OLD, serverVersion: this.serverVersion, apiVersion: this.apiVersion });
      return;
    }
    // Restart Folio Server, from a tab too: then with a token of its own
    if (req.method === "POST" && route === "/shutdown") {
      if (via === "tcp" && !this.workspaces.allowsAny(token)) throw new ApiError(401, "Token required");
      this.restart(res);
      return;
    }
    // The socket only: agents' sessions, opening a folder, a workspace's token for a tab, and asking its tabs for attention
    if (via === "socket") {
      // A client that holds the server without being a session: the desktop shell.
      // Its open connection is what counts (listener); the answer never ends,
      // and carries the events for it, one JSON line each
      if (req.method === "GET" && route === "/hold") {
        res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" });
        res.write(`${JSON.stringify({ held: true, pid: process.pid })}\n`);
        this.shells.add(res);
        if (!this.tidied) {
          this.tidied = true;
          void this.stored.tidy().catch(() => {});
        }
        return;
      }
      // The app's answer to a `trash` event (shells.ts)
      if (req.method === "POST" && route === "/desktop/trashed") {
        const f = fields(await readJson(req));
        this.shells.trashed(String(f["id"]), typeof f["error"] === "string" ? f["error"] : null);
        sendJson(res, 200, { ok: true });
        return;
      }
      // Try It on a Sample in the desktop app: the sample in the folder it chose, with its notes
      if (req.method === "POST" && route === "/sample") {
        const folder = fields(await readJson(req))["folder"];
        if (typeof folder !== "string" || !path.isAbsolute(folder)) throw new ApiError(400, "Expected the folder's absolute path");
        try {
          await installSample(sampleSource(), folder, this.marks, this.reads);
        } catch (err) {
          // EEXIST comes only from making the folder: it's made before anything is copied
          if ((err as NodeJS.ErrnoException).code === "EEXIST") throw new ApiError(409, "exists");
          throw err;
        }
        sendJson(res, 200, { ok: true });
        return;
      }
      // Compare With in the desktop app's branch menu: every workspace compares again
      if (req.method === "POST" && route === "/git-base") {
        const f = fields(await readJson(req));
        const repository = f["repository"];
        const base = f["base"];
        if (typeof repository !== "string" || !path.isAbsolute(repository)) throw new ApiError(400, "Expected the repository's absolute path");
        if (base !== null && (typeof base !== "string" || base === "")) throw new ApiError(400, "Expected a branch, or null");
        this.gitBases.choose(repository, base);
        for (const workspace of this.workspaces.all()) void workspace.backend.git.reread();
        sendJson(res, 200, { ok: true });
        return;
      }
      // The desktop app's choices from before, kept in its own data folder: handed over once
      if (req.method === "POST" && route === "/git-base/adopt") {
        this.gitBases.adopt(parseBases(JSON.stringify(fields(await readJson(req))["bases"] ?? {})));
        for (const workspace of this.workspaces.all()) void workspace.backend.git.reread();
        sendJson(res, 200, { ok: true });
        return;
      }
      // Settings → Stored data (stored.ts)
      if (route === "/stored" || route.startsWith("/stored/")) {
        const result = await this.stored.handle(req.method ?? "GET", route, url.searchParams, req.method === "GET" ? undefined : await readJson(req));
        if (result === null) throw new ApiError(404, "Not found");
        sendJson(res, 200, result);
        return;
      }
      // `/folio:open` with the desktop app running: it opens the folder, as Open Folder does
      if (req.method === "POST" && route === "/desktop/open") {
        const root = fields(await readJson(req))["root"];
        if (typeof root !== "string" || !path.isAbsolute(root)) throw new ApiError(400, "Expected the folder's absolute path");
        sendJson(res, 200, { opened: this.shells.send({ event: "open", root }) });
        return;
      }
      if (req.method === "POST" && route === "/sessions") {
        await this.sessions.attach(await readJson(req), res);
        return;
      }
      const session = /^\/api\/sessions\/(\d+)(\/.*)$/.exec(route);
      if (session !== null) {
        // A long-poll ends when its caller goes: the agent was interrupted, or folio-wait stopped
        const abort = new AbortController();
        res.once("close", () => {
          if (!res.writableFinished) abort.abort();
        });
        const body = req.method === "GET" ? undefined : await readJson(req);
        const result = await this.sessions.handle(Number(session[1]), req.method ?? "GET", session[2] ?? "", url.searchParams, body, abort.signal);
        if (!res.destroyed) sendJson(res, 200, result);
        return;
      }
      if (req.method === "POST" && route === "/w") {
        sendJson(res, 200, await this.openWorkspace(await readJson(req)));
        return;
      }
      // `/folio:open` with a tab already on the workspace: that tab asks for attention
      const attention = /^\/w\/([0-9a-f]{16})\/attention$/.exec(route);
      if (req.method === "POST" && attention !== null) {
        const id = attention[1] ?? "";
        if (this.workspaces.get(id) === undefined) throw new ApiError(404, "No such workspace");
        this.events.send(id, "workspace:attention", null);
        sendJson(res, 200, { tabs: this.workspaces.tabs(id) });
        return;
      }
      const tokenRoute = /^\/w\/([0-9a-f]{16})\/token$/.exec(route);
      if (req.method === "GET" && tokenRoute !== null) {
        const workspace = this.workspaces.get(tokenRoute[1] ?? "");
        if (workspace === undefined) throw new ApiError(404, "No such workspace");
        sendJson(res, 200, { token: workspace.token });
        return;
      }
    }
    const api = /^\/api\/w\/([^/]+)(\/.*)?$/.exec(route);
    if (api !== null) {
      const id = api[1] ?? "";
      if (via === "tcp" && !this.workspaces.allows(id, token)) throw new ApiError(401, "Token required");
      const workspace = this.workspaces.get(id);
      if (workspace === undefined) throw new ApiError(404, "No such workspace");
      // A tab's events: it's a client, and on the workspace, while the stream is open.
      // The desktop app's (its window's page, its main process on the socket) count, but not as tabs
      // The desktop app ends review loops (socket only): End Review Loop, `pids` among the
      // workspace's sessions; or `leaving` the workspace (it quits, or opens another
      // folder), all of them, unless a tab is still open on it to send them notes
      if (via === "socket" && api[2] === "/agents/end" && req.method === "POST") {
        const f = fields(await readJson(req));
        const leaving = f["leaving"] === "quit" || f["leaving"] === "closed" ? f["leaving"] : null;
        const sessions =
          leaving === null ? workspace.backend.liveSessions(f["pids"]) : this.workspaces.tabs(id) > 0 ? [] : workspace.backend.sessions();
        for (const session of sessions) await requestStop(this.options.dataDir, session.pid, leaving ?? undefined).catch(() => {});
        if (sessions.length > 0) await workspace.backend.agents.refresh();
        sendJson(res, 200, { ended: sessions.map((s) => s.pid) });
        return;
      }
      if (api[2] === "/events" && req.method === "GET") {
        const release = this.hold();
        const detach = this.workspaces.attach(id, via === "socket" || req.headers.origin === SHELL_ORIGIN ? "app" : "tab");
        this.events.open(id, res, () => {
          detach();
          release();
        });
        return;
      }
      // A note's screenshots (note-screenshots.md §5): bytes, not JSON. The store
      // reads what they are from the bytes, whatever the request says
      if (api[2] === "/images" && req.method === "POST") {
        sendJson(res, 200, await workspace.backend.addImage(await readBody(req, MAX_IMAGE_BYTES)));
        return;
      }
      const shot = /^\/images\/([0-9a-f]{40})$/.exec(api[2] ?? "");
      if (shot !== null && req.method === "GET") {
        const image = await workspace.backend.noteImage(shot[1]);
        if (image === null) throw new ApiError(404, "Not found");
        res.writeHead(200, {
          "content-type": NOTE_IMAGE_TYPES[image.type],
          "content-length": image.bytes.length,
          "x-content-type-options": "nosniff",
          "cache-control": "no-store",
        });
        res.end(image.bytes);
        return;
      }
      const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readJson(req);
      // The user's settings, shared with the desktop app and the MCP server
      // (packages/core/src/settings.ts): the same from any workspace
      if (api[2] === "/settings" && (req.method === "GET" || req.method === "PATCH")) {
        if (req.method === "PATCH") {
          writeSharedSettings(this.options.dataDir, sharedSettingsPatch(body));
          this.settingsChanged();
        }
        sendJson(res, 200, sharedSettingsView(this.settings()));
        return;
      }
      // The server itself: a newer Folio installed than the one serving, and
      // Restart Folio Server from a tab (the desktop app asks over the socket)
      if (api[2] === "/server" && req.method === "GET") {
        sendJson(res, 200, { serverVersion: this.serverVersion, newer: this.newer });
        return;
      }
      if (api[2] === "/server/restart" && req.method === "POST") {
        this.restart(res);
        return;
      }
      // The browser's view preferences: all at once when a page loads, then one by one
      if (api[2] === "/view-state" && req.method === "GET") {
        sendJson(res, 200, this.viewState.snapshot());
        return;
      }
      if (api[2] === "/view-state" && req.method === "PATCH") {
        for (const [key, value] of Object.entries(fields(body))) this.viewState.set(key, value);
        res.writeHead(204, { "cache-control": "no-store" });
        res.end();
        return;
      }
      const result = await handleApi(workspace.backend, req.method ?? "GET", api[2] ?? "", url.searchParams, body);
      if (result === undefined) {
        res.writeHead(204, { "cache-control": "no-store" });
        res.end();
      } else sendJson(res, 200, result);
      return;
    }
    if (via === "tcp" && req.method === "GET" && (await this.serveUi(route, res))) return;
    // Images documents embed, as app://bundle/@workspace/ serves them. An
    // <img> can't send the token: refusal() keeps other sites out
    const file = /^\/w\/([0-9a-f]{16})\/@workspace\/(.+)$/.exec(url.pathname);
    if (req.method === "GET" && file !== null) {
      const workspace = this.workspaces.get(file[1] ?? "");
      let location: string;
      try {
        location = decodeURIComponent(file[2] ?? "");
      } catch {
        throw new ApiError(404, "Not found");
      }
      if (workspace === undefined) throw new ApiError(404, "Not found");
      await sendResponse(res, await workspace.backend.image(location));
      return;
    }
    throw new ApiError(404, "Not found");
  }

  /**
   * The UI's files, with the CSP. A workspace's pages (`/w/<id>`,
   * `/w/<id>/doc/…`) are the app's index.html: its router reads the rest.
   * The page takes its token from the URL's fragment, which never reaches
   * the server. Resolves to whether it answered.
   */
  private async serveUi(route: string, res: http.ServerResponse): Promise<boolean> {
    const dir = this.options.uiDir;
    if (dir === undefined || dir === null) return false;
    let file: string;
    if (/^\/w\/[0-9a-f]{16}(\/(?!@workspace\/).*)?$/.test(route)) file = path.join(dir, "index.html");
    else {
      let decoded: string;
      try {
        decoded = decodeURIComponent(route);
      } catch {
        return false;
      }
      file = path.join(dir, path.normalize(decoded));
      if (!file.startsWith(dir + path.sep) || path.basename(file) === "index.html") return false;
    }
    const type = MIME_TYPES[path.extname(file)];
    if (type === undefined) return false;
    const body = await fs.readFile(file).catch(() => null);
    if (body === null) return false;
    res.writeHead(200, {
      "content-type": type,
      "content-length": body.length,
      "content-security-policy": CONTENT_SECURITY_POLICY,
      "x-content-type-options": "nosniff",
      // Hashed names: the assets never change; the page does, with each version
      "cache-control": route.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-store",
    });
    res.end(body);
    return true;
  }

  /** A client named its version: newer than this server's, the pages are told once, with each newer one. */
  private clientVersion(header: string | string[] | undefined): void {
    if (typeof header !== "string" || !VERSION_FORMAT.test(header)) return;
    if (compareVersions(header, this.newer ?? this.serverVersion) <= 0) return;
    this.newer = header;
    this.events.sendAll("server:newer", { version: header });
  }

  /**
   * Restart Folio Server: answer, then exit. With a newer client seen,
   * `server.restart` names it for a while, so older clients leave starting
   * the next server to it (client.ts); the server isn't started here.
   */
  private restart(res: http.ServerResponse): void {
    if (this.newer !== null) {
      try {
        writeRestart(this.files.restart, { version: this.newer, until: Date.now() + RESTART_WAIT_MS });
      } catch {
        // Not written: the first client to come back starts the next one, as after any stop
      }
    }
    sendJson(res, 200, { ok: true });
    res.once("finish", () => setImmediate(() => this.stop()));
  }

  /** `POST /w` over the socket: open a folder, by its absolute path. */
  private async openWorkspace(body: unknown): Promise<{ id: string; token: string; url: string; tabs: number }> {
    const root = typeof body === "object" && body !== null ? (body as { root?: unknown }).root : undefined;
    if (typeof root !== "string" || !path.isAbsolute(root)) throw new ApiError(400, "Expected the folder's absolute path");
    const stat = await fs.stat(root).catch(() => null);
    if (stat === null || !stat.isDirectory()) throw new ApiError(404, "No such folder");
    return this.openFolder(root);
  }

  /** Open folder `root` (checked by the caller), with its page's link and how many tabs show it. */
  openFolder(root: string): { id: string; token: string; url: string; tabs: number } {
    const { id, token } = this.workspaces.add(root);
    return { id, token, url: `http://127.0.0.1:${this.info?.port ?? 0}/w/${id}#token=${token}`, tabs: this.workspaces.tabs(id) };
  }

  private close(): void {
    clearTimeout(this.idleTimer);
    for (const stop of this.stopWatching.splice(0)) stop();
    this.events.close();
    this.shells.endAll();
    this.stored.close();
    this.sessions.endAll();
    void this.workspaces.closeAll();
    this.socketServer?.close();
    this.socketServer?.closeAllConnections();
    this.tcpServer?.close();
    this.tcpServer?.closeAllConnections();
    removeServerInfo(this.files.json, process.pid);
    if (process.platform !== "win32" && this.socketServer !== null) rmSync(this.files.socket, { force: true });
    releaseLock(this.files.pid);
  }

  /**
   * Stop listening and remove the files that say it runs. Synchronous, so it
   * can run on exit; `tell: false` there, as the process ends anyway.
   */
  stop(tell = true): void {
    if (this.stopped) return;
    this.stopped = true;
    this.viewState.save();
    this.close();
    if (tell) this.onStop();
  }
}

function listen(server: http.Server, at: { path: string } | { host: string; port: number }): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(at, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

/** The UI and the sample shipped beside the bundled script (build.mjs), or null from source. */
export function shippedDir(name: "ui" | "sample"): string | null {
  const script = process.argv[1];
  if (script === undefined) return null;
  const dir = path.join(path.dirname(path.resolve(script)), name);
  return existsSync(dir) ? dir : null;
}

/**
 * `folio-mcp serve`: run the server until it's idle, or a signal stops it.
 * With `sample`, a copy of the sample repository is opened too, and its
 * page's link printed (`serve --sample`, docs/design/folio-server.md).
 */
export async function serve(dataDir: string, { idleMs = IDLE_MS, sample = false }: { idleMs?: number | undefined; sample?: boolean } = {}): Promise<void> {
  const daemon = new Daemon({ dataDir, idleMs, onStop: () => process.exit(0), uiDir: shippedDir("ui") });
  if ((await daemon.start()) === "running") {
    const running = await findServer(dataDir);
    process.stdout.write(`A Folio server already runs${running === null ? "" : ` (pid ${running.pid})`}.\n`);
    if (sample && running !== null) {
      const { body } = await callSocket<{ url: string }>(running.socket, "POST", "/w", { root: await copySample(dataDir) });
      process.stdout.write(`${body.url}\n`);
    }
    return;
  }
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => daemon.stop());
  // A crash still removes the files that say it runs
  process.on("exit", () => daemon.stop(false));
  process.stdout.write(`${new Date().toISOString()} Folio server ${daemon.serverVersion} (pid ${process.pid}) on 127.0.0.1:${daemon.info?.port}\n`);
  if (sample) process.stdout.write(`${daemon.openFolder(await copySample(dataDir)).url}\n`);
}

/** The sample shipped with the server (build.mjs). */
function sampleSource(): SampleSource {
  const source = shippedDir("sample");
  if (source === null) throw new Error("This build has no sample: run `npm run demo:bundle` in desktop/, then build again");
  return { files: path.join(source, "relay"), bundle: path.join(source, "bundle.json"), readme: path.join(source, "README.md") };
}

/** A new copy of the sample repository, with the notes a coding agent left on it (core/src/sample.ts). */
async function copySample(dataDir: string): Promise<string> {
  const target = path.join(await fs.mkdtemp(path.join(os.tmpdir(), "folio-sample-")), "relay");
  await installSample(sampleSource(), target, new MarksStore(dataDir), new ReadsStore(dataDir));
  return target;
}
