/**
 * agents.ts — Agents in a review loop with Folio. While an agent waits for
 * the user's notes (the MCP server's folio_wait_for_review), its server keeps
 * a presence file in the data folder's agents/, named by its process id; the
 * app reads them to show where an agent is listening.
 *
 * Files only say what a session last wrote, so a reader decides what's live:
 * the process still runs, and a wait hasn't passed its deadline.
 *
 * The app ends a loop by writing `<pid>.stop` beside it: the session's wait
 * returns, tells the agent to stop, and removes both files. It does so when
 * the user ends the loop, and for the sessions it shows when it closes their
 * workspace or quits: nothing can send them notes then.
 *
 * A message from the Send dialog (docs/design/send-message.md) goes to a
 * session as `<pid>.message-<id>.json`, one file each, for its wait to take:
 * it belongs to no document, so it can't be a round in the marks.
 */

import { randomUUID } from "node:crypto";
import { mkdirSync, promises as fs, readdirSync, rmSync, watch, writeFileSync } from "node:fs";
import type { FSWatcher } from "node:fs";
import path from "node:path";
import type { AgentSession } from "./desktopState";
import { realPath } from "./marks";
import type { MessageAbout } from "./reviewNotes";
import { hostName } from "./sessionLabels";

const VERSION = 1;
// Between one wait and the next the agent replies or calls again: a waiting
// session stays live this long past its deadline
const WAIT_GRACE_MS = 60_000;
// A session working on notes longer than this was most likely stopped
const WORK_LIMIT_MS = 30 * 60_000;

export type { AgentSession, AgentState } from "./desktopState";
import type { AgentState } from "./desktopState";
/** Why a loop ends: the user ended it, closed its workspace, or the app quit. */
export type StopReason = "ended" | "closed" | "quit";
const REASONS: readonly string[] = ["ended", "closed", "quit"] satisfies StopReason[];

/** What a session writes. */
export interface AgentPresence {
  version: number;
  pid: number;
  /** The folder the agent works in: its notes come from documents under it. */
  root: string;
  /** "Claude Code". */
  client: string;
  state: AgentState;
  /** Notes sent after this are the next ones it takes. */
  since: string;
  /** While waiting: when this wait ends. */
  until?: string;
  /**
   * The Folio agent panel session the agent runs in (FOLIO_AGENT_SESSION),
   * so the panel knows its own loop; absent elsewhere.
   */
  panelSession?: string;
  /** Claude Code's CLAUDE_CODE_ENTRYPOINT ("cli", "claude-vscode"): where the agent runs. */
  entrypoint?: string;
  /** The TERM_PROGRAM of the terminal the agent runs in ("iTerm.app"). */
  terminal?: string;
  /** When this loop started: its first wait. Kept as the session waits again. */
  started?: string;
  updated: string;
}

export function agentsFolder(dataDir: string): string {
  return path.join(dataDir, "agents");
}

export function presenceFile(dataDir: string, pid: number): string {
  return path.join(agentsFolder(dataDir), `${pid}.json`);
}

export function stopFile(dataDir: string, pid: number): string {
  return path.join(agentsFolder(dataDir), `${pid}.stop`);
}

function stopRecord(reason: StopReason): string {
  return JSON.stringify({ requested: new Date().toISOString(), reason }) + "\n";
}

/** Ask session `pid` to end its loop; it no longer counts as live. */
export async function requestStop(dataDir: string, pid: number, reason: StopReason = "ended"): Promise<void> {
  const file = stopFile(dataDir, pid);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, stopRecord(reason), "utf8");
}

/** `requestStop`, for the app's last moments, when nothing async gets to finish. */
export function requestStopSync(dataDir: string, pid: number, reason: StopReason): void {
  const file = stopFile(dataDir, pid);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, stopRecord(reason), "utf8");
}

/** Why session `pid` was asked to stop, or null when it wasn't. */
export async function stopRequested(dataDir: string, pid: number): Promise<StopReason | null> {
  let text: string;
  try {
    text = await fs.readFile(stopFile(dataDir, pid), "utf8");
  } catch {
    return null;
  }
  try {
    const reason = (JSON.parse(text) as { reason?: unknown }).reason;
    return typeof reason === "string" && REASONS.includes(reason) ? (reason as StopReason) : "ended";
  } catch {
    // Half written, or by an older app: a stop all the same
    return "ended";
  }
}

/** A message the user sent a session from the Send dialog. */
export interface AgentMessage {
  id: string;
  /** When it was sent (ISO 8601). */
  at: string;
  text: string;
  /** What it's about: a document or a folder; absent, the session's whole root. */
  about?: MessageAbout;
  /** The request it answers (request-answers.md): the user's answer to the agent's question. */
  inReplyTo?: string;
}

const MESSAGE = /^(\d+)\.message-([\w-]+)\.json$/;

function messageFile(dataDir: string, pid: number, id: string): string {
  return path.join(agentsFolder(dataDir), `${pid}.message-${id}.json`);
}

/**
 * Leave a message for session `pid`, whole (its wait never reads half a file).
 * `id` and `at`: the request's, when it goes to several sessions, so each
 * takes the same request (request-answers.md).
 */
export async function postMessage(
  dataDir: string,
  pid: number,
  text: string,
  about?: MessageAbout,
  { id = randomUUID(), at = new Date().toISOString(), inReplyTo }: { id?: string; at?: string; inReplyTo?: string | undefined } = {},
): Promise<AgentMessage> {
  const message: AgentMessage = { id, at, text, ...(about === undefined ? {} : { about }), ...(inReplyTo === undefined ? {} : { inReplyTo }) };
  const file = messageFile(dataDir, pid, message.id);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.tmp`, JSON.stringify(message) + "\n", "utf8");
  await fs.rename(`${file}.tmp`, file);
  return message;
}

/** The messages waiting for session `pid`, oldest first; with `take`, they're removed. */
export async function messagesFor(dataDir: string, pid: number, { take = false }: { take?: boolean } = {}): Promise<AgentMessage[]> {
  const folder = agentsFolder(dataDir);
  let names: string[];
  try {
    names = await fs.readdir(folder);
  } catch {
    return [];
  }
  const found: AgentMessage[] = [];
  for (const name of names) {
    if (MESSAGE.exec(name)?.[1] !== String(pid)) continue;
    const file = path.join(folder, name);
    try {
      const value = JSON.parse(await fs.readFile(file, "utf8")) as Partial<AgentMessage> & { about?: unknown };
      if (typeof value.id === "string" && typeof value.at === "string" && typeof value.text === "string") {
        const about = messageAbout(value.about);
        const inReplyTo = typeof value.inReplyTo === "string" ? value.inReplyTo : undefined;
        found.push({
          id: value.id,
          at: value.at,
          text: value.text,
          ...(about === null ? {} : { about }),
          ...(inReplyTo === undefined ? {} : { inReplyTo }),
        });
      }
      if (take) await fs.rm(file, { force: true });
    } catch {
      // Removed while reading: another wait of this session took it
    }
  }
  return found.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

/** The ids of the messages still waiting in a mailbox, for any session. */
export async function waitingMessages(dataDir: string): Promise<Set<string>> {
  try {
    return new Set((await fs.readdir(agentsFolder(dataDir))).flatMap((name) => MESSAGE.exec(name)?.[2] ?? []));
  } catch {
    return new Set();
  }
}

/** A message file's `about`, checked: null when it's absent or not one. */
export function messageAbout(value: unknown): MessageAbout | null {
  if (typeof value !== "object" || value === null) return null;
  const { kind, path: where } = value as { kind?: unknown; path?: unknown };
  if ((kind !== "document" && kind !== "folder") || typeof where !== "string" || where === "") return null;
  return { kind, path: where };
}

/** Remove the messages nobody took for session `pid`: its loop ended. Synchronous, for the exit. */
export function dropMessages(dataDir: string, pid: number): void {
  const folder = agentsFolder(dataDir);
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    return;
  }
  for (const name of names) {
    if (MESSAGE.exec(name)?.[1] === String(pid)) rmSync(path.join(folder, name), { force: true });
  }
}

/** Write a session's presence, whole (a reader never sees half a file). */
export async function writePresence(dataDir: string, presence: Omit<AgentPresence, "version" | "updated">): Promise<void> {
  const file = presenceFile(dataDir, presence.pid);
  const full: AgentPresence = { version: VERSION, ...presence, updated: new Date().toISOString() };
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(full, null, 2) + "\n", "utf8");
  await fs.rename(tmp, file);
}

/** Whether process `pid` runs (EPERM: it does, as another user's). */
export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Whether a session is in its loop at `now`. */
export function isLive(presence: AgentPresence, now: number, alive: (pid: number) => boolean = processAlive): boolean {
  if (!alive(presence.pid)) return false;
  if (presence.state === "waiting") {
    const until = Date.parse(presence.until ?? "");
    return !Number.isNaN(until) && now <= until + WAIT_GRACE_MS;
  }
  const updated = Date.parse(presence.updated);
  return !Number.isNaN(updated) && now - updated <= WORK_LIMIT_MS;
}

/** The sessions in a loop now, oldest first; unreadable and stale files are skipped. */
export async function liveAgents(
  dataDir: string,
  now = Date.now(),
  alive: (pid: number) => boolean = processAlive,
): Promise<AgentPresence[]> {
  const folder = agentsFolder(dataDir);
  let all: string[];
  try {
    all = await fs.readdir(folder);
  } catch {
    return [];
  }
  // Asked to stop: gone from the app at once, whenever the agent notices
  const stopping = new Set(all.filter((name) => name.endsWith(".stop")).map((name) => name.slice(0, -".stop".length)));
  const names = all.filter((name) => /^\d+\.json$/.test(name) && !stopping.has(name.slice(0, -".json".length)));
  const found: AgentPresence[] = [];
  for (const name of names) {
    try {
      const presence = parsePresence(JSON.parse(await fs.readFile(path.join(folder, name), "utf8")));
      if (presence !== null && isLive(presence, now, alive)) found.push(presence);
    } catch {
      // Unreadable, or removed while reading
    }
  }
  return found.sort((a, b) => (a.updated < b.updated ? -1 : a.updated > b.updated ? 1 : a.pid - b.pid));
}

function parsePresence(value: unknown): AgentPresence | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const strings = ["root", "client", "since", "updated"].every((key) => typeof v[key] === "string");
  if (v["version"] !== VERSION || typeof v["pid"] !== "number" || !strings) return null;
  if (v["state"] !== "waiting" && v["state"] !== "working") return null;
  if (v["until"] !== undefined && typeof v["until"] !== "string") return null;
  if (v["panelSession"] !== undefined && typeof v["panelSession"] !== "string") return null;
  // Only for the app's menus: one that isn't a string is left out, not the session
  const presence = { ...v } as unknown as AgentPresence;
  for (const key of ["entrypoint", "terminal", "started"] as const) {
    if (typeof v[key] !== "string") delete presence[key];
  }
  return presence;
}

/** Session `pid`'s presence as it last wrote it, live or not; null when there's none to read. */
export async function readPresence(dataDir: string, pid: number): Promise<AgentPresence | null> {
  try {
    return parsePresence(JSON.parse(await fs.readFile(presenceFile(dataDir, pid), "utf8")));
  } catch {
    return null;
  }
}

// The desktop app's part.

/**
 * Agents in a review loop on the open workspace: sessions of the
 * MCP server waiting for the user's notes (the presence files above),
 * pushed to the windows as they start, work and stop. Their loops end when
 * the app can no longer send them notes: their workspace is closed, or the
 * app quits.
 */

// A deadline passes without a file changing: check again this often
const RECHECK_MS = 15_000;
const SETTLE_MS = 200;

/**
 * The sessions whose folder overlaps `workspace`: inside it, or holding it
 * (an agent in the repository, the workspace one of its folders).
 */
export function sessionsFor(workspace: string, presences: readonly AgentPresence[], platform = process.platform): AgentSession[] {
  const ws = realPath(workspace);
  const sessions: AgentSession[] = [];
  for (const p of presences) {
    const root = realPath(p.root);
    const location = locate(ws, root, platform);
    if (location === null) continue;
    const session: AgentSession = { pid: p.pid, location, root, client: p.client, state: p.state };
    if (p.panelSession !== undefined) session.panelSession = p.panelSession;
    const host = hostName(p.entrypoint, p.terminal);
    if (host !== null) session.host = host;
    if (p.started !== undefined) session.started = p.started;
    sessions.push(session);
  }
  return sessions;
}

/** A session folder's workspace location (see AgentSession), or null when it doesn't overlap the workspace. */
function locate(workspace: string, root: string, platform: NodeJS.Platform): string | null {
  const fold = (p: string) => (platform === "darwin" || platform === "win32" ? p.toLowerCase() : p);
  const inside = path.relative(fold(workspace), fold(root));
  if (within(path.relative(fold(root), fold(workspace)))) return "";
  // In the folder's own case: the folded one only tells whether it's inside
  if (within(inside)) return root.slice(root.length - inside.length).split(path.sep).join("/");
  return null;
}

/** Whether a path.relative result stays inside its base (or is the base). */
function within(relative: string): boolean {
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export class AgentTracker {
  private workspace: string | null = null;
  private sessions: AgentSession[] = [];
  private watcher: FSWatcher | null = null;
  private timer: NodeJS.Timeout | null = null;
  private settle: NodeJS.Timeout | undefined = undefined;

  constructor(
    private readonly dataDir: string,
    private readonly onChange: (sessions: AgentSession[]) => void,
  ) {}

  start(): void {
    const folder = agentsFolder(this.dataDir);
    try {
      // The app's own data folder: made so it can be watched before any agent starts
      mkdirSync(folder, { recursive: true });
      this.watcher = watch(folder, () => {
        clearTimeout(this.settle);
        this.settle = setTimeout(() => void this.refresh(), SETTLE_MS);
      });
      this.watcher.on("error", () => this.watcher?.close());
    } catch {
      // Not watchable: the timer still notices sessions, more slowly
    }
    this.timer = setInterval(() => void this.refresh(), RECHECK_MS);
    this.timer.unref();
  }

  close(): void {
    this.watcher?.close();
    this.watcher = null;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    clearTimeout(this.settle);
  }

  /**
   * Show the sessions on `workspace`. Those shown on the one closed that it
   * doesn't overlap end their loop: the app can't send them notes any more.
   */
  setWorkspace(workspace: string | null): void {
    const ws = workspace === null ? null : realPath(workspace);
    const left =
      workspace === this.workspace ? [] : this.sessions.filter((s) => ws === null || locate(ws, s.root, process.platform) === null);
    this.workspace = workspace;
    void this.endLoops(left, "closed").finally(() => this.refresh());
  }

  /**
   * Stop tracking, for a workspace that closes; `next` is the one opened in
   * its place. With `endLoops`, the sessions shown that don't overlap `next`
   * end their loop, as setWorkspace does.
   */
  async closeFor(next: string | null, endLoops: boolean): Promise<void> {
    this.close();
    const ws = next === null ? null : realPath(next);
    const left = this.sessions.filter((s) => ws === null || locate(ws, s.root, process.platform) === null);
    this.sessions = [];
    if (endLoops) await this.endLoops(left, "closed");
  }

  private async endLoops(sessions: readonly AgentSession[], reason: StopReason): Promise<void> {
    for (const session of sessions) {
      try {
        await requestStop(this.dataDir, session.pid, reason);
      } catch {
        // Unwritable data folder: that session waits until its timeout
      }
    }
  }

  current(): AgentSession[] {
    return this.sessions;
  }

  /**
   * Leave the user's message from the Send dialog for the sessions `pids`
   * (send-message.md), with what it's about: only those shown now, so a
   * message never waits for a session that's gone. Resolves to how many it
   * went to.
   */
  async message(pids: readonly number[], text: string, about?: MessageAbout): Promise<number> {
    const to = this.sessions.filter((s) => pids.includes(s.pid));
    for (const session of to) await postMessage(this.dataDir, session.pid, text, about);
    return to.length;
  }

  /** Ask session `pid` to end its loop; the windows stop showing it at once. */
  async endLoop(pid: number): Promise<void> {
    await requestStop(this.dataDir, pid);
    await this.refresh();
  }

  /**
   * The app is quitting: end the loop of every session it shows, since
   * nothing can send them notes now. Synchronous, so the files are written
   * before the process exits.
   */
  endAllOnQuit(): void {
    for (const session of this.sessions) {
      try {
        requestStopSync(this.dataDir, session.pid, "quit");
      } catch {
        // Unwritable data folder: that session waits until its timeout
      }
    }
    this.sessions = [];
  }

  async refresh(): Promise<void> {
    const workspace = this.workspace;
    const sessions = workspace === null ? [] : sessionsFor(workspace, await liveAgents(this.dataDir));
    // Another workspace was opened meanwhile: its own refresh counts
    if (workspace !== this.workspace) return;
    if (JSON.stringify(sessions) === JSON.stringify(this.sessions)) return;
    this.sessions = sessions;
    this.onChange(sessions);
  }
}
