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
 * AgentFolio uses the session when it can, and else a Folio in this process
 * over the files, as before the server: a server that doesn't start, or one
 * from before sessions (it answers 404 to the attach). Nothing the agent sees
 * changes either way; older MCP processes work over the files too, and the
 * server watches them (2.4 in the plan, `watchRecords`).
 */

import http from "node:http";
import { realPath } from "../../core/src/marks";
import type { StopReason } from "../../core/src/agents";
import { agentEnv, Folio, FolioError } from "./folio";
import type { AddNotesRequest, AgentEnv, FolioSession, ListedDocument, ListFilter, NotesRequest, ReplyRequest, ReviewNotes, SentNotes, WaitRequest } from "./folio";
import { callSocket, ensureServer } from "./serve/client";
import type { ServerCommand } from "./serve/client";
import { REFUSED } from "./serve/sessions";
import { API_VERSION } from "./version";

// A call that isn't a wait: the first scan of a large folder takes a while
const CALL_TIMEOUT_MS = 120_000;
// A long-poll's answer comes this long after its wait, at most
const WAIT_SLACK_MS = 30_000;
// An attach that lasted less than this isn't made again on its own: a server that keeps failing
const STEADY_MS = 10_000;

/** The server can't be used for this session: AgentFolio works over the files instead. */
export class ServerUnavailable extends Error {}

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
      if (request.signal?.aborted === true || err instanceof ServerUnavailable) return null;
      // The connection dropped mid-wait
      if ((err as NodeJS.ErrnoException).code !== undefined) return null;
      throw err;
    }
  }

  reply(request: ReplyRequest, client: string): Promise<string> {
    return this.call("POST", "/replies", { ...request, client });
  }

  addNotes(request: AddNotesRequest, client: string): Promise<string> {
    return this.call("POST", "/notes", { ...request, client });
  }
}

/**
 * The MCP process's session: on the Folio server when it can be, else a
 * Folio here over the files. Each call tries the server again, so a server
 * that comes back is used again.
 */
export class AgentFolio implements FolioSession {
  private localFolio: Folio | null = null;
  private warned = false;

  constructor(
    private readonly remote: RemoteFolio,
    private readonly makeLocal: () => Folio,
    private readonly warn: (message: string) => void = (message) => process.stderr.write(`${message}\n`),
  ) {}

  get root(): string {
    return this.remote.root;
  }

  get dataDir(): string {
    return this.remote.dataDir;
  }

  get session(): number {
    return this.remote.session;
  }

  private local(): Folio {
    this.localFolio ??= this.makeLocal();
    return this.localFolio;
  }

  private async use(): Promise<FolioSession> {
    try {
      await this.remote.ready();
      return this.remote;
    } catch (err) {
      if (!this.warned) {
        this.warned = true;
        this.warn(`Folio: working over the files in ${this.dataDir}, without the Folio server: ${(err as Error).message}`);
      }
      return this.local();
    }
  }

  async listDocuments(filter?: ListFilter): Promise<ListedDocument[]> {
    return (await this.use()).listDocuments(filter);
  }

  async reviewNotes(request: NotesRequest, client: string): Promise<ReviewNotes | null> {
    return (await this.use()).reviewNotes(request, client);
  }

  async waitForReview(request: WaitRequest, client: string): Promise<SentNotes | StopReason | null> {
    return (await this.use()).waitForReview(request, client);
  }

  async reply(request: ReplyRequest, client: string): Promise<string> {
    return (await this.use()).reply(request, client);
  }

  async addNotes(request: AddNotesRequest, client: string): Promise<string> {
    return (await this.use()).addNotes(request, client);
  }

  /**
   * The process is exiting: let go of the server's session, and remove the
   * presence file here too, synchronously, in case the server can't.
   */
  leave(): void {
    this.remote.close();
    this.local().leave();
  }
}
