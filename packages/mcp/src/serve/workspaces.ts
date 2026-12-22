/**
 * workspaces.ts — The folders the Folio server has open, keyed by real path
 * (docs/design/folio-server.md, Workspaces). Each has an id for URLs, a token
 * for the tabs on it, made when it opens and kept in memory only (a token
 * opens its own workspace's routes and nothing else), and its backend
 * (packages/core/src/workspace.ts): the scan, a watcher, git, the agents and
 * requests on it.
 *
 * A workspace closes once no tab and no agent's session has been on it for
 * a while: long enough for a reload, or for the tab `/folio:open` opens to
 * connect.
 */

import { createHash } from "node:crypto";
import { realPath } from "../../../core/src/marks";
import type { Workspace } from "../../../core/src/workspace";
import { newToken, tokenMatches } from "./security";

export const CLOSE_GRACE_MS = 2 * 60_000;

export interface OpenWorkspace {
  id: string;
  root: string;
  token: string;
  backend: Workspace;
}

interface Entry extends OpenWorkspace {
  tabs: number;
  sessions: number;
  /** The desktop app's window and main process: clients, but not tabs (`/folio:open --browser` opens one). */
  apps: number;
  closeTimer: NodeJS.Timeout | undefined;
}

/** A workspace's id: from its real path, so the same folder keeps its URLs while the server runs. */
export function workspaceId(root: string): string {
  return createHash("sha256").update(realPath(root)).digest("hex").slice(0, 16);
}

export class Workspaces {
  private readonly open = new Map<string, Entry>();

  constructor(
    /** The backend of a folder just opened, not started yet. */
    private readonly create: (root: string, id: string) => Workspace,
    private readonly closeGraceMs = CLOSE_GRACE_MS,
  ) {}

  /** Open `root` (resolved to its real path), or find it open. */
  add(root: string): OpenWorkspace {
    const real = realPath(root);
    const id = workspaceId(real);
    let entry = this.open.get(id);
    if (entry === undefined) {
      entry = { id, root: real, token: newToken(), backend: this.create(real, id), tabs: 0, sessions: 0, apps: 0, closeTimer: undefined };
      this.open.set(id, entry);
      entry.backend.open();
      // Until a tab comes, it may never: closed after the grace like an empty one
      this.closeLater(entry);
    }
    return entry;
  }

  get(id: string): OpenWorkspace | undefined {
    return this.open.get(id);
  }

  /**
   * Count a tab, an agent's session or the desktop app on workspace `id`
   * until the function returned is called; it closes once none is left.
   */
  attach(id: string, kind: "tab" | "session" | "app" = "tab"): () => void {
    const entry = this.open.get(id);
    if (entry === undefined) return () => {};
    const key = kind === "tab" ? "tabs" : kind === "session" ? "sessions" : "apps";
    entry[key]++;
    clearTimeout(entry.closeTimer);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      entry[key]--;
      if (entry.tabs === 0 && entry.sessions === 0 && entry.apps === 0) this.closeLater(entry);
    };
  }

  tabs(id: string): number {
    return this.open.get(id)?.tabs ?? 0;
  }

  private closeLater(entry: Entry): void {
    clearTimeout(entry.closeTimer);
    entry.closeTimer = setTimeout(() => void this.close(entry.id), this.closeGraceMs);
    entry.closeTimer.unref();
  }

  /**
   * Close workspace `id`: its backend stops, and its token opens nothing
   * any more. Only once its sessions have gone: an agent's loop goes on
   * while its MCP process runs.
   */
  async close(id: string): Promise<void> {
    const entry = this.open.get(id);
    if (entry === undefined) return;
    clearTimeout(entry.closeTimer);
    this.open.delete(id);
    await entry.backend.close();
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.open.keys()].map((id) => this.close(id)));
  }

  /** Whether `token` opens workspace `id`. */
  allows(id: string, token: string | string[] | undefined): boolean {
    const entry = this.open.get(id);
    return entry !== undefined && tokenMatches(token, entry.token);
  }

  /** Whether `token` is any open workspace's. */
  allowsAny(token: string | string[] | undefined): boolean {
    return [...this.open.values()].some((w) => tokenMatches(token, w.token));
  }

  all(): OpenWorkspace[] {
    return [...this.open.values()];
  }
}
