/**
 * sessions.ts — Agents' sessions on the Folio server
 * (docs/design/folio-server.md, Sessions). A session is one MCP process: it
 * attaches over the socket with its id, its project root, its client's name
 * and where it runs, and holds that request open for as long as it runs.
 * The server runs the session's Folio (../folio.ts), on the workspace of
 * its root, and the MCP tools call it through the routes below
 * (../remote.ts). When the request closes, the process has gone or let go:
 * the session leaves, as the MCP process did on exit before.
 *
 * The routes are the socket's only: an agent's notes and replies aren't a
 * browser tab's business.
 *
 *   POST /sessions                           { pid, root, client, env }: attach, held open
 *   GET  /api/sessions/<pid>/documents       ?folder&status&tag&withOpenNotes
 *   POST /api/sessions/<pid>/review-notes    { paths, includeSent, includeAddressed, client }
 *   GET  /api/sessions/<pid>/wait            ?since&timeoutMs&client: the notes sent, a long-poll
 *   GET  /api/sessions/<pid>/wait-send       ?since&timeoutMs&client: that some were sent (folio-wait)
 *   POST /api/sessions/<pid>/replies         { noteId | messageId | path, text, …, client }
 *   POST /api/sessions/<pid>/progress        { messageId, text, client }
 *   POST /api/sessions/<pid>/notes           { path, notes, client }
 *
 * The session's presence file in `~/.folio/agents/` is still written, by
 * its Folio: the desktop app reads it.
 */

import { promises as fs } from "node:fs";
import type http from "node:http";
import path from "node:path";
import { Folio, FolioError } from "../folio";
import type { AgentEnv } from "../folio";
import { addNotesInput, notesInput, progressInput, replyInput } from "../schemas";
import type { z } from "zod";
import { ApiError, fields } from "./api";
import type { Workspaces } from "./workspaces";

/** What a long-poll may ask at most: under the agent clients' tool-call timeouts, and folio-wait asks again. */
export const MAX_WAIT_MS = 30 * 60_000;

/** What the server answers for one of Folio's refusals: the agent is told, as it was by its own Folio. */
export const REFUSED = 422;

/** The error for a route this server doesn't have: the client may be newer. */
export const NO_ROUTE = "Not found";

interface Session {
  pid: number;
  folio: Folio;
  /** Its workspace's id. */
  workspace: string;
  /** Lets go of the workspace. */
  detach: () => void;
  /** This attach, so an older connection closing late doesn't end a newer one. */
  attach: symbol;
}

/** The body checked as the MCP tool checks its arguments: refused (400) otherwise. */
function parsed<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body);
  if (!result.success) throw new ApiError(400, result.error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; "));
  return result.data;
}

const text = (value: unknown, name: string): string | undefined => {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new ApiError(400, `${name} must be a string`);
  return value;
};

/** The agent's environment as sent: strings only, nothing else kept. */
function agentEnvOf(value: unknown): AgentEnv {
  const env = value === undefined ? {} : fields(value);
  return {
    panelSession: text(env["panelSession"], "env.panelSession"),
    entrypoint: text(env["entrypoint"], "env.entrypoint"),
    terminal: text(env["terminal"], "env.terminal"),
  };
}

export interface SessionsOptions {
  dataDir: string;
  workspaces: Workspaces;
  /** The user's settings, as the server reads them. */
  settings: () => Record<string, unknown>;
}

export class Sessions {
  private readonly open = new Map<number, Session>();

  constructor(private readonly options: SessionsOptions) {}

  /** `POST /sessions`: attach the session the body describes; it stays until `res` closes. */
  async attach(body: unknown, res: http.ServerResponse): Promise<void> {
    const request = fields(body);
    const pid = request["pid"];
    const root = request["root"];
    if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) throw new ApiError(400, "pid must be the MCP process's id");
    if (typeof root !== "string" || !path.isAbsolute(root)) throw new ApiError(400, "Expected the project's absolute path");
    const stat = await fs.stat(root).catch(() => null);
    if (stat === null || !stat.isDirectory()) throw new ApiError(404, "No such folder");
    const env = agentEnvOf(request["env"]);
    // The same process again (it lost its connection): the new attach replaces the old
    this.end(pid, { leave: false });
    const workspace = this.options.workspaces.add(root);
    const folio = new Folio({ root, dataDir: this.options.dataDir, session: pid, agentEnv: env, settings: this.options.settings });
    const session: Session = { pid, folio, workspace: workspace.id, detach: this.options.workspaces.attach(workspace.id, "session"), attach: Symbol(pid) };
    this.open.set(pid, session);
    res.once("close", () => {
      if (this.open.get(pid)?.attach === session.attach) this.end(pid, { leave: true });
    });
    // The first line says it's attached; the rest of the response never comes
    res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" });
    res.write(`${JSON.stringify({ attached: true, workspace: workspace.id, root: folio.root })}\n`);
  }

  /**
   * End session `pid`: its Folio stops watching and the workspace may close.
   * With `leave`, its process has gone, so its presence file goes too and
   * the messages nobody will take now (Folio.leave).
   */
  end(pid: number, { leave }: { leave: boolean }): void {
    const session = this.open.get(pid);
    if (session === undefined) return;
    this.open.delete(pid);
    if (leave) session.folio.leave();
    session.folio.close();
    session.detach();
  }

  get(pid: number): Session | undefined {
    return this.open.get(pid);
  }

  /** The sessions attached now, by process id. */
  pids(): number[] {
    return [...this.open.keys()];
  }

  endAll(): void {
    for (const pid of this.pids()) this.end(pid, { leave: false });
  }

  /**
   * A session route: `route` is what follows `/api/sessions/<pid>`. `signal`
   * aborts when the request closes: the agent was interrupted, or folio-wait
   * stopped.
   */
  async handle(pid: number, method: string, route: string, params: URLSearchParams, body: unknown, signal: AbortSignal): Promise<unknown> {
    const session = this.open.get(pid);
    if (session === undefined) throw new ApiError(404, "No such session");
    const { folio } = session;
    try {
      return await this.route(folio, method, route, params, body, signal);
    } catch (err) {
      if (err instanceof FolioError) throw new ApiError(REFUSED, err.message);
      throw err;
    }
  }

  private async route(folio: Folio, method: string, route: string, params: URLSearchParams, body: unknown, signal: AbortSignal): Promise<unknown> {
    const client = (from: string | null | undefined) => (typeof from === "string" && from !== "" ? from : "Claude Code");
    const timeout = () => {
      const ms = Number(params.get("timeoutMs"));
      if (!Number.isFinite(ms) || ms < 0) throw new ApiError(400, "timeoutMs must be a number of milliseconds");
      return Math.min(ms, MAX_WAIT_MS);
    };
    if (method === "GET" && route === "/documents") {
      const flag = (name: string) => params.get(name) ?? undefined;
      return { result: await folio.listDocuments({ folder: flag("folder"), status: flag("status"), tag: flag("tag"), withOpenNotes: params.get("withOpenNotes") === "true" ? true : undefined }) };
    }
    if (method === "GET" && route === "/wait") {
      const since = params.get("since") ?? undefined;
      return { result: await folio.waitForReview({ since, timeoutMs: timeout(), signal }, client(params.get("client"))) };
    }
    if (method === "GET" && route === "/wait-send") {
      const since = params.get("since");
      if (since === null) throw new ApiError(400, "since is required");
      // The session's MCP process let go: nothing would fetch the notes
      const alive = () => this.open.has(folio.session);
      return { result: await folio.waitForSend({ since, timeoutMs: timeout(), signal, alive }, client(params.get("client"))) };
    }
    const request = fields(body);
    const from = client(text(request["client"], "client"));
    // The client's name isn't an argument of the tool
    const { client: _client, ...input } = request;
    if (method === "POST" && route === "/review-notes") return { result: await folio.reviewNotes(parsed(notesInput, input), from) };
    if (method === "POST" && route === "/replies") return { result: await folio.reply(parsed(replyInput, input), from) };
    if (method === "POST" && route === "/progress") return { result: await folio.progress(parsed(progressInput, input), from) };
    if (method === "POST" && route === "/notes") return { result: await folio.addNotes(parsed(addNotesInput, input), from) };
    throw new ApiError(404, NO_ROUTE);
  }
}
