/**
 * requests.ts — The Messages panel's logic (docs/design/request-answers.md):
 * the requests sent to agents as a chat, each with what came back under it,
 * their states in words, and what's new for the status bar. The desktop app
 * keeps the requests (packages/core/src/requests.ts); the live demo has none.
 */

import { useEffect, useState } from "react";
import { unseenAnswers, wentTo } from "../../packages/core/src/requestTypes";
import type { AgentProgress } from "./sending";
import { timeOfDay } from "./threads";
import type { AgentSession, MessageRequest } from "./types";
import type { Reply, Round } from "../../packages/core/src/markTypes";

/** One line under a request in the chat, in time order. */
export type ThreadEntry =
  | { kind: "answer"; at: string; reply: Reply; request: MessageRequest }
  | { kind: "commit"; at: string; sha: string; subject: string }
  | { kind: "user"; at: string; request: MessageRequest };

/** A request in the chat: the user's bubble and what follows it. */
export interface ChatItem {
  request: MessageRequest;
  thread: ThreadEntry[];
  /** The request the user answers now, if they answer this one: its latest follow-up, or itself. */
  latest: MessageRequest;
  /** Its last activity: a message, an answer or a commit. */
  at: string;
}

const byTime = (a: { at: string }, b: { at: string }) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);

/**
 * The chat, the latest activity last (messages-history.md §3): requests that answer no other (or whose request
 * was removed) each start an item; the user's answers to a request, and the
 * agent's answers to those, go under it in time order, so a question and
 * its answer stay together.
 */
export function chatItems(requests: readonly MessageRequest[]): ChatItem[] {
  const byId = new Map(requests.map((r) => [r.id, r]));
  // The request a follow-up belongs under: the first of its chain
  const rootOf = (r: MessageRequest): string => {
    let at = r;
    // A conversation can be long, but not endless: a loop in the files stops here
    for (let hops = 0; at.inReplyTo !== undefined && hops < 1000; hops++) {
      const parent = byId.get(at.inReplyTo);
      if (parent === undefined) break;
      at = parent;
    }
    return at.id;
  };
  const items = new Map<string, ChatItem>();
  for (const request of [...requests].sort(byTime)) {
    const root = rootOf(request);
    const item = items.get(root);
    const own: ThreadEntry[] = [
      ...request.answers.map((reply): ThreadEntry => ({ kind: "answer", at: reply.at, reply, request })),
      ...(request.committed === undefined
        ? []
        : [{ kind: "commit" as const, at: request.committed.at, sha: request.committed.sha, subject: request.committed.subject }]),
    ];
    if (item === undefined) {
      items.set(request.id, { request, thread: own, latest: request, at: request.at });
    } else {
      item.thread.push({ kind: "user", at: request.at, request }, ...own);
      item.latest = request;
    }
  }
  for (const item of items.values()) {
    item.thread.sort(byTime);
    item.at = item.thread[item.thread.length - 1]?.at ?? item.request.at;
  }
  return [...items.values()].sort((a, b) => byTime(a, b) || byTime(a.request, b.request));
}

const agentOf = (request: MessageRequest) => request.takenBy ?? request.to[0]?.client ?? "The agent";

/**
 * How the agent is getting on with a request not answered yet, as on a note
 * (message-progress.md §1); null once it's answered, or nobody took it. A
 * session that went back to waiting left the request without an answer, so
 * it reads as stopped, as one that's gone does.
 */
export function requestProgress(request: MessageRequest, sessions: readonly AgentSession[]): AgentProgress | null {
  const agent = agentOf(request);
  if (request.state === "sent") return { stage: "queued", agent };
  if (request.state !== "taken") return null;
  return { stage: sessions.some((s) => s.state === "working" && wentTo(request, s)) ? "working" : "stopped", agent };
}

/** What the agent is doing on a request, in its own words when it said. */
export function workingText(request: MessageRequest): string {
  return request.progress?.text ?? `${agentOf(request)} is working on it`;
}

/**
 * A request's state in words: "Sent", "Claude Code is working on it",
 * "Done". The agent's own line has when it was said, by `when`: the clock's
 * time by default, for text that isn't redrawn as time passes.
 */
export function stateText(request: MessageRequest, sessions: readonly AgentSession[], when: (at: string) => string = timeOfDay): string {
  const agent = agentOf(request);
  switch (request.state) {
    case "sent":
      return "Sent";
    case "taken":
      if (requestProgress(request, sessions)?.stage !== "working") return `${agent} stopped before it answered`;
      return request.progress === undefined ? workingText(request) : `${workingText(request)} · ${when(request.progress.at)}`;
    case "question":
      return `${agent} asks`;
    case "answered":
      return request.done ? "Done" : "Answered";
    case "not-taken":
      return "Not taken: the loop ended before the agent read it";
  }
}

/** "4 notes on x.md", "Commit this round on feat/x", or what it's about; null for a plain message. */
export function aboutText(request: MessageRequest): string | null {
  if (request.kind === "commit") {
    const branch = request.round?.branch;
    return branch === null || branch === undefined ? "Commit this round" : `Commit this round on ${branch}`;
  }
  if (request.notes !== undefined && request.notes.count > 0) {
    const { count, documents } = request.notes;
    const notes = count === 1 ? "1 note" : `${count} notes`;
    const where = documents.length === 1 ? baseName(documents[0] ?? "") : `${documents.length} documents`;
    return `${notes} on ${where}`;
  }
  if (request.about !== undefined) return `About ${baseName(request.about.path)}`;
  return null;
}

function baseName(p: string): string {
  const parts = p.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] ?? p;
}

/** Who a request went to: "Claude Code", "Claude Code and Codex". */
export function recipientsText(request: MessageRequest): string {
  const names = [...new Set(request.to.map((t) => t.client))];
  return names.length <= 1 ? (names[0] ?? "the agent") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Whether a request has something the user hasn't seen: an answer, or its commit. */
export function hasNews(request: MessageRequest): boolean {
  if (unseenAnswers(request).length > 0) return true;
  const committed = request.committed;
  return committed !== undefined && (request.seen === undefined || Date.parse(committed.at) > Date.parse(request.seen));
}

/**
 * The status bar's line for what's new (agent-questions.md's words): "Claude
 * Code asked a question", "Claude Code committed abc123", "Claude Code
 * answered your message". A commit and its answer a moment later are said
 * once, as the commit. Null when nothing is new.
 */
export function newsLine(requests: readonly MessageRequest[]): string | null {
  const fresh = requests.filter(hasNews);
  if (fresh.length === 0) return null;
  const names = [...new Set(fresh.flatMap((r) => r.answers.map((a) => (a.author.kind === "agent" ? a.author.name : "")).filter(Boolean)))];
  const fallback = fresh[0]?.takenBy ?? fresh[0]?.to[0]?.client ?? "The agent";
  const who = names.length === 0 ? fallback : names.length === 1 ? (names[0] ?? fallback) : "Agents";
  if (fresh.some((r) => r.state === "question")) return `${who} asked a question`;
  if (fresh.length === 1 && fresh[0]?.committed !== undefined) return `${who} committed ${fresh[0].committed.sha.slice(0, 7)}`;
  return fresh.length === 1 ? `${who} answered your message` : `${who} answered ${fresh.length} messages`;
}

/** The latest request about the document at `path` (absolute, as the agent was given it), for its notes column card. */
export function documentRequest(requests: readonly MessageRequest[], path: string): MessageRequest | null {
  const norm = (p: string) => p.replace(/\\/g, "/");
  const about = requests.filter((r) => r.about?.kind === "document" && norm(r.about.path) === norm(path));
  return about.sort(byTime)[about.length - 1] ?? null;
}

/** The last **Commit this round** for the repository at `root`, for This Round…. */
export function lastCommitRequest(requests: readonly MessageRequest[], root: string): MessageRequest | null {
  const same = (a: string, b: string) => a.replace(/[\\/]+$/, "") === b.replace(/[\\/]+$/, "");
  const found = requests.filter((r) => r.kind === "commit" && r.round !== undefined && same(r.round.repository, root));
  return found.sort(byTime)[found.length - 1] ?? null;
}

/** This Round…'s line about it: "Asked Claude Code to commit · Committed abc123". */
export function commitRequestText(request: MessageRequest, sessions: readonly AgentSession[]): string {
  const asked = `Asked ${recipientsText(request)} to commit`;
  if (request.committed !== undefined) return `${asked} · Committed ${request.committed.sha.slice(0, 7)}: ${request.committed.subject}`;
  return `${asked} · ${stateText(request, sessions)}`;
}

/**
 * The session the box sends to by default: the one the last request went
 * to, if it's still live; else the first live session. Null with none.
 */
export function defaultRecipient(requests: readonly MessageRequest[], sessions: readonly AgentSession[]): AgentSession | null {
  const last = [...requests].sort(byTime).reverse();
  for (const request of last) {
    const live = sessions.find((s) => wentTo(request, s));
    if (live !== undefined) return live;
  }
  return sessions[0] ?? null;
}

/** The thread a request is in: a card can open the panel on a follow-up. */
export function threadWith(items: readonly ChatItem[], id: string | null): ChatItem | undefined {
  return items.find((i) => i.request.id === id || i.thread.some((e) => e.kind === "user" && e.request.id === id));
}

/**
 * The request the box in Messages answers unless the user says otherwise:
 * what they read there, they answer by typing (request-answers.md §4). It's
 * the one `shown` (the thread a card opened the panel on), else the thread
 * at the foot of the chat, when the agent had the last word there and its
 * session is still live, whichever document is open: the bar over the box
 * says what it replies to (messages-history.md §5). Null: a new message.
 */
export function defaultReply(items: readonly ChatItem[], sessions: readonly AgentSession[], shown: string | null = null): MessageRequest | null {
  const latest = (threadWith(items, shown) ?? items[items.length - 1])?.latest;
  if (latest === undefined || latest.answers.length === 0) return null;
  return sessions.some((s) => wentTo(latest, s)) ? latest : null;
}

/** The sessions messages and rounds of notes were sent to (pids), latest first. */
export function recentSessions(requests: readonly MessageRequest[], rounds: readonly Round[]): number[] {
  const sent = [
    ...requests.map((r) => ({ at: Date.parse(r.at), pids: r.to.map((t) => t.pid) })),
    ...rounds.map((r) => ({ at: Date.parse(r.at), pids: r.to === undefined ? [] : [r.to] })),
  ];
  return [...new Set(sent.sort((a, b) => b.at - a.at).flatMap((s) => s.pids))];
}

/** The workspace's requests, kept current by the desktop app; none in the live demo. */
export function useRequests(): readonly MessageRequest[] {
  const [requests, setRequests] = useState<readonly MessageRequest[]>([]);
  useEffect(() => {
    const api = window.markdownApi;
    if (!api) return;
    let live = true;
    api.requests.list().then(
      (initial) => {
        if (live) setRequests(initial);
      },
      () => {},
    );
    const unsubscribe = api.requests.onChange(setRequests);
    return () => {
      live = false;
      unsubscribe();
    };
  }, []);
  return requests;
}
