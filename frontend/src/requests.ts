/**
 * requests.ts — The Messages panel's logic (docs/design/request-answers.md):
 * the requests sent to agents as a chat, each with what came back under it,
 * their states in words, and what's new for the status bar. The desktop app
 * keeps the requests (desktop/src/requests.ts); the live demo has none.
 */

import { useEffect, useState } from "react";
import { unseenAnswers } from "../../packages/core/src/requestTypes";
import type { AgentSession, MessageRequest } from "./types";
import type { Reply, Round } from "../../packages/core/src/markTypes";
import type { MessageAbout } from "./reviewNotes";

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
}

const byTime = (a: { at: string }, b: { at: string }) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);

/**
 * The chat, oldest first: requests that answer no other (or whose request
 * was removed) each start an item; the user's answers to a request, and the
 * agent's answers to those, go under it in time order, so a question and
 * its answer stay together.
 */
export function chatItems(requests: readonly MessageRequest[]): ChatItem[] {
  const ids = new Set(requests.map((r) => r.id));
  // The request a follow-up belongs under: the first of its chain
  const rootOf = (r: MessageRequest): string => {
    let at = r;
    for (let hops = 0; at.inReplyTo !== undefined && ids.has(at.inReplyTo) && hops < 100; hops++) {
      const parent = requests.find((p) => p.id === at.inReplyTo);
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
      items.set(request.id, { request, thread: own, latest: request });
    } else {
      item.thread.push({ kind: "user", at: request.at, request }, ...own);
      item.latest = request;
    }
  }
  for (const item of items.values()) item.thread.sort(byTime);
  return [...items.values()].sort((a, b) => byTime(a.request, b.request));
}

/** A request's state in words, under the user's bubble: "Sent", "Taken by Claude Code", "Done". */
export function stateText(request: MessageRequest): string {
  const agent = request.takenBy ?? request.to[0]?.client ?? "The agent";
  switch (request.state) {
    case "sent":
      return "Sent";
    case "taken":
      return `Taken by ${agent}`;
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
export function commitRequestText(request: MessageRequest): string {
  const asked = `Asked ${recipientsText(request)} to commit`;
  if (request.committed !== undefined) return `${asked} · Committed ${request.committed.sha.slice(0, 7)}: ${request.committed.subject}`;
  return `${asked} · ${stateText(request)}`;
}

/**
 * The session the box sends to by default: the one the last request went
 * to, if it's still live; else the first live session. Null with none.
 */
export function defaultRecipient(requests: readonly MessageRequest[], sessions: readonly AgentSession[]): AgentSession | null {
  const last = [...requests].sort(byTime).reverse();
  for (const request of last) {
    for (const to of request.to) {
      const live = sessions.find((s) => s.pid === to.pid);
      if (live !== undefined) return live;
    }
  }
  return sessions[0] ?? null;
}

/** The thread a request is in: a card can open the panel on a follow-up. */
export function threadWith(items: readonly ChatItem[], id: string | null): ChatItem | undefined {
  return items.find((i) => i.request.id === id || i.thread.some((e) => e.kind === "user" && e.request.id === id));
}

/** The thread with the newest bubble: an answer can come in one above the foot of the chat. */
export function newestThread(items: readonly ChatItem[]): ChatItem | undefined {
  const lastAt = ({ request, thread }: ChatItem) => thread[thread.length - 1]?.at ?? request.at;
  return items.reduce<ChatItem | undefined>((newest, item) => (newest === undefined || lastAt(item) >= lastAt(newest) ? item : newest), undefined);
}

/**
 * The request the box in Messages answers unless the user says otherwise:
 * what they read there, they answer by typing (request-answers.md §4). It's
 * the one `shown` (the thread a card opened the panel on), else the thread
 * at the foot of the chat, when the agent had the last word there, its
 * session is still live, and the thread isn't about another document than
 * the one open: a reply keeps its thread's, so "implement it" would reach
 * the agent with the wrong one. Null: a new message. `open`: the open
 * document's path, as the agent is given it, and within the workspace.
 */
export function defaultReply(
  items: readonly ChatItem[],
  sessions: readonly AgentSession[],
  open: { path: string | undefined; location: string } | null,
  shown: string | null = null,
): MessageRequest | null {
  const item = threadWith(items, shown) ?? items[items.length - 1];
  if (item === undefined) return null;
  const { request, latest } = item;
  if (latest.answers.length === 0 || !latest.to.some((t) => sessions.some((s) => s.pid === t.pid))) return null;
  return open === null || coversDocument(request, open) ? latest : null;
}

/** Whether a request can be about the open document: it names no other one. */
function coversDocument({ about, notes }: MessageRequest, open: { path: string | undefined; location: string }): boolean {
  if (about !== undefined && open.path !== undefined) return isAbout(about, open.path);
  if (about === undefined && notes !== undefined && notes.count > 0) return notes.documents.includes(open.location);
  return true;
}

/** A folder's path ends with its separator, so a name it starts isn't taken for it. */
function isAbout(about: MessageAbout, path: string): boolean {
  return about.kind === "folder" ? path.startsWith(about.path) : path === about.path;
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
