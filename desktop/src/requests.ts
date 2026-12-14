/**
 * requests.ts — The open workspace's requests (docs/design/request-answers.md):
 * the messages the user sent agents from Folio, and their answers, pushed to
 * the windows as agents take and answer them. The files are the core's
 * (packages/core/src/requests.ts); this keeps them current, sends new ones,
 * and watches git for the commit that follows **Commit this round**.
 */

import { randomUUID } from "node:crypto";
import { mkdirSync, watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import { agentsFolder, postMessage, waitingMessages } from "../../packages/core/src/agents";
import type { AgentSession, GitState } from "../../packages/core/src/desktopState";
import { gitOrNull } from "../../packages/core/src/git";
import { realPath } from "../../packages/core/src/marks";
import {
  markRequestSeen,
  readRequests,
  removeOrphans,
  removeRequest,
  requestsFolder,
  requestView,
  setCommitted,
  writeRequest,
} from "../../packages/core/src/requests";
import { wentTo } from "../../packages/core/src/requestTypes";
import type { MessageRequest, RequestCache, RequestKind, RequestNotes, RequestRound } from "../../packages/core/src/requests";
import type { MessageAbout } from "../../packages/core/src/reviewNotes";

const SETTLE_MS = 200;
// Sessions come and go without a request file changing: check again this often
const RECHECK_MS = 15_000;

export type { MessageRequest } from "../../packages/core/src/requests";

/** What a new request says, and who it goes to. */
export interface Outgoing {
  kind: RequestKind;
  text: string;
  about?: MessageAbout | undefined;
  /** The sessions it goes to: those not live now are skipped. */
  to: readonly AgentSession[];
  inReplyTo?: string | undefined;
  choice?: number | undefined;
  notes?: RequestNotes | undefined;
  round?: RequestRound | undefined;
}

/** The agent answers that are new to the user since the last check, for a notification. */
export interface RequestNews {
  /** Who answered, each once. */
  agents: string[];
  /** Whether one of them asks the user something. */
  asks: boolean;
  count: number;
}

export class RequestTracker {
  private workspace: string | null = null;
  private requests: MessageRequest[] = [];
  private watchers: FSWatcher[] = [];
  private timer: NodeJS.Timeout | null = null;
  private settle: NodeJS.Timeout | undefined = undefined;
  // Agent answers already told about; null until the first check, which only remembers them
  private told: Set<string> | null = null;
  private generation = 0;
  private readonly cache: RequestCache = new Map();

  constructor(
    private readonly dataDir: string,
    private readonly sessions: () => readonly AgentSession[],
    private readonly onChange: (requests: MessageRequest[]) => void,
    private readonly onNews: (news: RequestNews) => void = () => {},
  ) {}

  start(): void {
    void removeOrphans(this.dataDir).catch(() => {});
    for (const folder of [requestsFolder(this.dataDir), agentsFolder(this.dataDir)]) {
      try {
        mkdirSync(folder, { recursive: true });
        const watcher = watch(folder, () => {
          clearTimeout(this.settle);
          this.settle = setTimeout(() => void this.refresh(), SETTLE_MS);
        });
        watcher.on("error", () => watcher.close());
        this.watchers.push(watcher);
      } catch {
        // Not watchable: the timer still catches up, more slowly
      }
    }
    this.timer = setInterval(() => void this.refresh(), RECHECK_MS);
    this.timer.unref();
  }

  close(): void {
    for (const watcher of this.watchers) watcher.close();
    this.watchers = [];
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    clearTimeout(this.settle);
  }

  setWorkspace(workspace: string | null): void {
    const ws = workspace === null ? null : realPath(workspace);
    if (ws === this.workspace) return;
    this.workspace = ws;
    this.told = null;
    void this.refresh();
  }

  current(): MessageRequest[] {
    return this.requests;
  }

  /**
   * Send a request: its record first, then a message in each session's
   * mailbox with the same id, so a wait that wakes on it finds the record.
   * Resolves to the request, or null when none of the sessions is live.
   */
  async send(outgoing: Outgoing): Promise<MessageRequest | null> {
    const workspace = this.workspace;
    const live = new Set(this.sessions().map((s) => s.pid));
    const to = outgoing.to.filter((s) => live.has(s.pid));
    if (workspace === null || to.length === 0) return null;
    const id = randomUUID();
    const at = new Date().toISOString();
    const record = await writeRequest(this.dataDir, {
      id,
      at,
      kind: outgoing.kind,
      text: outgoing.text,
      about: outgoing.about,
      workspace,
      to: to.map((s) => ({ pid: s.pid, client: s.client })),
      inReplyTo: outgoing.inReplyTo,
      choice: outgoing.choice,
      notes: outgoing.notes,
      round: outgoing.round,
    });
    for (const session of to) {
      await postMessage(this.dataDir, session.pid, outgoing.text, outgoing.about, { id, at, inReplyTo: outgoing.inReplyTo });
    }
    await this.refresh();
    return this.requests.find((r) => r.id === record.id) ?? null;
  }

  /** The user saw these requests' answers. */
  async seen(ids: readonly string[]): Promise<void> {
    const at = new Date().toISOString();
    for (const id of ids) if (this.requests.some((r) => r.id === id)) await markRequestSeen(this.dataDir, id, at);
    await this.refresh();
  }

  /** Delete a conversation: these requests, the one that started it and the user's replies. */
  async remove(ids: readonly string[]): Promise<void> {
    // The replies first: cut short, what's left is still one conversation
    const known = this.requests.filter((r) => ids.includes(r.id)).reverse();
    for (const { id } of known) await removeRequest(this.dataDir, id);
    if (known.length > 0) await this.refresh();
  }

  /**
   * After **Commit this round**: when a commit request's repository has a
   * new HEAD on the same branch, that commit is the request's. Only the
   * first: a later one belongs to the next round.
   */
  async checkCommits(state: GitState | null): Promise<void> {
    let changed = false;
    for (const request of this.requests) {
      const round = request.round;
      if (request.kind !== "commit" || round === undefined || request.committed !== undefined) continue;
      const repo = state?.repositories.find((r) => r.root === round.repository || realPath(r.root) === round.repository);
      if (repo === undefined || repo.head === null || repo.branch !== round.branch) continue;
      if (round.head !== null && round.head.startsWith(repo.head)) continue;
      const out = await gitOrNull(repo.root, ["log", "-1", "--format=%H%x00%s"]);
      if (out === null) continue;
      const [sha = "", subject = ""] = out.split("\0");
      if (sha === "" || sha === round.head) continue;
      changed = (await setCommitted(this.dataDir, request.id, { sha, subject, at: new Date().toISOString() })) || changed;
    }
    if (changed) await this.refresh();
  }

  async refresh(): Promise<void> {
    const workspace = this.workspace;
    const generation = ++this.generation;
    const sessions = this.sessions();
    const views: MessageRequest[] = [];
    if (workspace !== null) {
      const waiting = await waitingMessages(this.dataDir);
      for (const { record, agent } of await readRequests(this.dataDir, workspace, this.cache).catch(() => [])) {
        views.push(requestView(record, agent, { inMailbox: waiting.has(record.id), live: sessions.some((s) => wentTo(record, s)) }));
      }
    }
    // A later refresh started meanwhile: its result is the one that counts
    if (generation !== this.generation) return;
    this.tell(views);
    if (JSON.stringify(views) === JSON.stringify(this.requests)) return;
    this.requests = views;
    this.onChange(views);
  }

  /** Tell about agent answers not told about yet; the first check after opening a workspace only remembers them. */
  private tell(views: readonly MessageRequest[]): void {
    const first = this.told === null;
    const told = this.told ?? new Set<string>();
    const fresh = views.flatMap((r) => r.answers.filter((a) => !told.has(a.id)).map((a) => ({ request: r, answer: a })));
    for (const { answer } of fresh) told.add(answer.id);
    this.told = told;
    if (first || fresh.length === 0) return;
    const agents = [...new Set(fresh.flatMap(({ answer }) => (answer.author.kind === "agent" ? [answer.author.name] : [])))];
    const asks = fresh.some(({ answer }) => answer.kind === "question" || (answer.options?.length ?? 0) > 0);
    this.onNews({ agents, asks, count: new Set(fresh.map(({ request }) => request.id)).size });
  }
}

/** A notification's words for new answers: "Claude Code answered your message", "Claude Code asked a question". */
export function newsText(news: RequestNews): { title: string; body: string } {
  const who = news.agents.length === 1 ? (news.agents[0] ?? "Agent") : "Agents";
  const title = news.asks
    ? `${who} asked a question`
    : news.count === 1
      ? `${who} answered your message`
      : `${who} answered ${news.count} messages`;
  return { title, body: "Open Messages to read it" };
}
