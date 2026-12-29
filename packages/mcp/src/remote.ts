/**
 * remote.ts — An MCP process's session on the Folio server
 * (docs/design/folio-server.md, Sessions): the tools (server.ts) call the
 * session's Folio, which the server runs (serve/sessions.ts), over the
 * socket.
 *
 * The process attaches on its first tool call, starting the server if none
 * runs, and holds that request open while it runs: the server counts it as
 * a client, and ends the session when it closes. When the server goes (the
 * user restarted it, or it crashed), the session attaches again, starting
 * the newest server; a wait in progress returns empty and the agent waits
 * again.
 *
 * A server that can't be used (it doesn't start, or it's too old for this
 * client's API) is a refusal the agent is told, with what to do: there's
 * no working over the files here. Older MCP processes still do, and the
 * server watches what they write (`watchRecords`).
 */

import http from "node:http";
import { realPath } from "../../core/src/marks";
import type { StopReason } from "../../core/src/agents";
import { agentEnv, Folio, FolioError } from "./folio";
import type { AddNotesRequest, AgentEnv, FolioSession, ListedDocument, ListFilter, NotesRequest, ProgressRequest, ReplyRequest, ReviewNotes, SentNotes, WaitRequest } from "./folio";
import { callSocket, ensureServer } from "./serve/client";
import type { ServerCommand } from "./serve/client";
import { NO_ROUTE, REFUSED } from "./serve/sessions";
import { API_VERSION } from "./version";

// A call that isn't a wait: the first scan of a large folder takes a while
const CALL_TIMEOUT_MS = 120_000;
// A long-poll's answer comes this long after its wait, at most
const WAIT_SLACK_MS = 30_000;
// An attach that lasted less than this isn't made again on its own: a server that keeps failing
const STEADY_MS = 10_000;

/** The server can't be used for this session: the agent is told why, as for any of Folio's refusals. */
export class ServerUnavailable extends FolioError {}

export interface RemoteOptions {
  root: string;
  dataDir: string;
  /** The session: the MCP process's id. */
  session?: number;
  env?: AgentEnv;
  /** How to start the server: this process's node and bundle. */
  command: ServerCommand;
  /** Finds or starts the server (client.ts ensureServer); for tests. */
  connect?: (dataDir: string, command: ServerCommand) => Promise<{ socket: string }>;
}

interface Attached {
  socket: string;
  request: http.ClientRequest;
}

export class RemoteFolio implements FolioSession {
  readonly root: string;
  readonly dataDir: string;
  readonly session: number;
  private readonly env: AgentEnv;
  private attached: Promise<Attached> | null = null;
  private current: http.ClientRequest | null = null;
  private closed = false;

  constructor(private readonly options: RemoteOptions) {
    this.root = realPath(options.root);
    this.dataDir = options.dataDir;
    this.session = options.session ?? process.pid;
    this.env = options.env ?? agentEnv();
  }

  /** Resolves once attached, attaching (and starting the server) when not; rejects with why it can't. */
  async ready(): Promise<void> {
    await this.connection();
  }

  private connection(): Promise<Attached> {
    if (this.attached === null) {
      const attaching = this.attach();
      this.attached = attaching;
      attaching.catch(() => {
        if (this.attached === attaching) this.attached = null;
      });
    }
    return this.attached;
  }

  private async attach(): Promise<Attached> {
    let socket: string;
    try {
      ({ socket } = await (this.options.connect ?? ensureServer)(this.dataDir, this.options.command));
    } catch (err) {
      throw new ServerUnavailable((err as Error).message);
    }
    const payload = JSON.stringify({ pid: this.session, root: this.root, env: this.env });
    return new Promise((resolve, reject) => {
      const request = http.request({
        socketPath: socket,
        agent: false,
        method: "POST",
        path: "/sessions",
        headers: { "x-folio-api": String(API_VERSION), "content-type": "application/json", "content-length": Buffer.byteLength(payload) },
      });
      const started = Date.now();
      let settled = false;
      // Held for as long as the process runs, but never what keeps it running
      request.on("socket", (s) => s.unref());
      request.on("response", (response) => {
        if (response.statusCode !== 200) {
          // 404: a server from before sessions
          response.resume();
          settled = true;
          reject(new ServerUnavailable(`The Folio server refused the session (${response.statusCode ?? "no status"})`));
          return;
        }
        response.setEncoding("utf8");
        let buffered = "";
        response.on("data", (chunk: string) => {
          if (settled) return;
          buffered += chunk;
          if (!buffered.includes("\n")) return;
          settled = true;
          this.current = request;
          resolve({ socket, request });
        });
        response.on("close", () => this.dropped(request, started));
      });
      request.on("error", (err) => {
        this.dropped(request, started);
        if (!settled) {
          settled = true;
          reject(new ServerUnavailable(err.message));
        }
      });
      request.end(payload);
    });
  }

  /** The held request closed: the server went. Attach again, unless it had only just attached. */
  private dropped(request: http.ClientRequest, started: number): void {
    if (this.current !== request) return;
    this.current = null;
    this.attached = null;
    if (!this.closed && Date.now() - started >= STEADY_MS) void this.connection().catch(() => undefined);
  }

  /**
   * The process is exiting: let go of the server's session, and remove the
   * presence file here too, synchronously, in case the server can't.
   */
  leave(): void {
    this.close();
    new Folio({ root: this.root, dataDir: this.dataDir, session: this.session, watch: false }).leave();
  }

  /** Let go of the session: the server ends it as when the process exits. */
  close(): void {
    this.closed = true;
    this.current?.destroy();
    this.current = null;
    this.attached = null;
  }

  /** A session route's result; Folio's refusals reach the agent as before. */
  private async call<T>(method: string, route: string, body?: unknown, timeoutMs = CALL_TIMEOUT_MS, signal?: AbortSignal): Promise<T> {
    const { socket } = await this.connection();
    const { status, body: answer } = await callSocket<{ result?: T; error?: string }>(
      socket,
      method,
      `/api/sessions/${this.session}${route}`,
      body,
      timeoutMs,
      signal,
    );
    if (status === REFUSED) throw new FolioError(answer.error ?? "Refused");
    if (status === 404 && answer.error === NO_ROUTE) {
      throw new FolioError("The Folio server that's running is older than this tool: carry on without it.");
    }
    if (status !== 200) throw new Error(`The Folio server answered ${status}${answer.error === undefined ? "" : `: ${answer.error}`}`);
    return answer.result as T;
  }

  listDocuments(filter: ListFilter = {}): Promise<ListedDocument[]> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filter)) if (value !== undefined) params.set(key, String(value));
    return this.call("GET", `/documents?${params}`);
  }

  reviewNotes(request: NotesRequest, client: string): Promise<ReviewNotes | null> {
    return this.call("POST", "/review-notes", { ...request, client });
  }

  /**
   * A long-poll. Resolves to null when the server went meanwhile, as at a
   * timeout: the agent waits again, on the server started anew.
   */
  async waitForReview(request: WaitRequest, client: string): Promise<SentNotes | StopReason | null> {
    // Fixed here, so the server's clock and this one agree on "from now"
    const since = request.since ?? new Date().toISOString();
    if (Number.isNaN(Date.parse(since))) throw new FolioError(`${since} isn't a time: pass the since value Folio gave you, or leave it out`);
    const params = new URLSearchParams({ since, timeoutMs: String(request.timeoutMs), client });
    try {
      return await this.call("GET", `/wait?${params}`, undefined, request.timeoutMs + WAIT_SLACK_MS, request.signal);
    } catch (err) {
      if (err instanceof FolioError) throw err;
      if (request.signal?.aborted === true) return null;
      // The connection dropped mid-wait
      if ((err as NodeJS.ErrnoException).code !== undefined) return null;
      throw err;
    }
  }

  reply(request: ReplyRequest, client: string): Promise<string> {
    return this.call("POST", "/replies", { ...request, client });
  }

  progress(request: ProgressRequest, client: string): Promise<string> {
    return this.call("POST", "/progress", { ...request, client });
  }

  addNotes(request: AddNotesRequest, client: string): Promise<string> {
    return this.call("POST", "/notes", { ...request, client });
  }
}
