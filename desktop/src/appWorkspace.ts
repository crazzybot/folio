/**
 * appWorkspace.ts — The app's open folder on the Folio server, for what main
 * does itself: the agent panel's review loop, End Review Loop, the branch
 * menus, notifications when an agent answers. Its API and events over the
 * server's socket (no token: the socket's permissions are the check),
 * where the window's page uses HTTP (docs/design/folio-server.md, The
 * desktop app). Main keeps no data of its own: the server is the only
 * writer.
 */

import http from "node:http";
import type { AgentSession } from "../../packages/core/src/agents";
import type { GitState } from "../../packages/core/src/git";
import { callSocket } from "../../packages/core/src/serverClient";

/** Why the app leaves a workspace: it quits, or opens another folder. */
export type Leaving = "quit" | "closed";

export interface AppWorkspaceOptions {
  socket: string;
  root: string;
  /** Each event the workspace sends (`agents:changed`, `requests:news`, …), after this keeps what it needs. */
  onEvent?: (name: string, data: unknown) => void;
}

/** Parse an event stream's text: each complete event; the rest is left for the next chunk. */
export function parseEvents(buffer: string): { events: { name: string; data: unknown }[]; rest: string } {
  const events: { name: string; data: unknown }[] = [];
  let rest = buffer;
  let end: number;
  while ((end = rest.indexOf("\n\n")) >= 0) {
    const block = rest.slice(0, end);
    rest = rest.slice(end + 2);
    const name = /^event: (.+)$/m.exec(block)?.[1];
    const data = /^data: (.*)$/m.exec(block)?.[1];
    if (name === undefined) continue;
    try {
      events.push({ name, data: data === undefined || data === "" ? null : JSON.parse(data) });
    } catch {
      // A malformed event is skipped
    }
  }
  return { events, rest };
}

export class AppWorkspace {
  /** The workspace's id on the server, once open. */
  id: string | null = null;
  /** The agents in a review loop on it, as the server last told. */
  sessions: AgentSession[] = [];
  /** Its git state, as the server last told. */
  git: GitState | null = null;
  private stream: http.ClientRequest | null = null;
  private closed = false;

  constructor(private readonly options: AppWorkspaceOptions) {}

  get root(): string {
    return this.options.root;
  }

  /** Open it on the server, and follow its events. */
  async open(): Promise<void> {
    const opened = await callSocket<{ id?: string; error?: string }>(this.options.socket, "POST", "/w", { root: this.options.root });
    if (opened.status !== 200 || opened.body.id === undefined) throw new Error(opened.body.error ?? `The Folio server refused the folder (${opened.status})`);
    this.id = opened.body.id;
    this.follow();
    const [sessions, git] = await Promise.all([this.call<AgentSession[]>("GET", "agents"), this.call<{ state: GitState | null }>("GET", "git")]);
    this.sessions = sessions;
    this.git = git.state;
  }

  /** `method route` of the workspace's API; rejects with the server's error. */
  async call<T>(method: string, route: string, body?: unknown): Promise<T> {
    if (this.id === null) throw new Error("The folder isn't open on the Folio server");
    const { status, body: answer } = await callSocket<T & { error?: string }>(this.options.socket, method, `/api/w/${this.id}/${route}`, body);
    if (status >= 400) throw new Error(answer.error ?? `The Folio server answered ${status}`);
    return answer;
  }

  /** The live sessions among `pids` (from the page, so checked against the sessions we know). */
  liveSessions(pids: unknown): AgentSession[] {
    if (!Array.isArray(pids)) return [];
    return this.sessions.filter((s) => pids.includes(s.pid));
  }

  /** End Review Loop for these sessions. */
  async endLoops(pids: readonly number[]): Promise<void> {
    await this.call("POST", "agents/end", { pids });
  }

  /** The app leaves the workspace: its loops end, unless a tab is open on it (the server checks). */
  async leave(reason: Leaving): Promise<void> {
    await this.call("POST", "agents/end", { leaving: reason }).catch(() => {});
  }

  refreshGit(): Promise<void> {
    return this.call("POST", "git/refresh");
  }

  /** Stop following its events: the server keeps it open while it has other clients. */
  close(): void {
    this.closed = true;
    this.stream?.destroy();
    this.stream = null;
  }

  /** The workspace's events over the socket: the server counts the app on it while it's open. */
  private follow(): void {
    if (this.closed || this.id === null) return;
    const request = http.request({ socketPath: this.options.socket, method: "GET", path: `/api/w/${this.id}/events`, agent: false }, (res) => {
      let buffer = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        const parsed = parseEvents(buffer + chunk);
        buffer = parsed.rest;
        for (const { name, data } of parsed.events) this.received(name, data);
      });
    });
    request.on("error", () => {});
    request.end();
    this.stream = request;
  }

  private received(name: string, data: unknown): void {
    if (name === "agents:changed" && Array.isArray(data)) this.sessions = data as AgentSession[];
    if (name === "git:changed") this.git = (data as GitState | null) ?? null;
    this.options.onEvent?.(name, data);
  }
}
