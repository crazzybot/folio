/**
 * conversations.ts — The list in Messages (docs/design/messages-history.md):
 * which conversations are open and which are one line, the days they're
 * under, the filter on one document, and the search. A conversation is a
 * `ChatItem` (requests.ts): a message that starts a thread, and what
 * follows it.
 */

import { wentTo } from "../../packages/core/src/requestTypes";
import { aboutText, hasNews } from "./requests";
import type { ChatItem, ThreadEntry } from "./requests";
import type { AgentSession, MessageRequest } from "./types";

/** How many conversations the list shows, and how many more **Show earlier** adds. */
export const PAGE = 50;

/** Every request of a conversation: the one that started it, and the user's replies. */
export function requestsOf(item: ChatItem): MessageRequest[] {
  return [item.request, ...item.thread.flatMap((e) => (e.kind === "user" ? [e.request] : []))];
}

export function itemHasNews(item: ChatItem): boolean {
  return requestsOf(item).some(hasNews);
}

/** Whether the agent asks something or still has to answer, with a session there to go on: else nobody waits. */
function isWaiting({ latest }: ChatItem, sessions: readonly AgentSession[]): boolean {
  return latest.state !== "answered" && latest.state !== "not-taken" && sessions.some((s) => wentTo(latest, s));
}

function asksNow(item: ChatItem, sessions: readonly AgentSession[]): boolean {
  return item.latest.state === "question" && isWaiting(item, sessions);
}

// ── Open and collapsed (§2) ───────────────────────────────────────────────

/** The conversations open (true) or collapsed by the user (false), by id; the others are collapsed. */
export type Folds = ReadonlyMap<string, boolean>;

/**
 * The folds once `items` changed: the last conversation opens, and those
 * that wait on someone or have an answer not seen. What's open stays open
 * when that's no longer so, as the user may be reading it; what they
 * collapsed stays collapsed until it has a new answer. The same object
 * when nothing changes.
 */
export function nextFolds(folds: Folds, items: readonly ChatItem[], sessions: readonly AgentSession[]): Folds {
  const last = items[items.length - 1];
  const opened = items.filter((item) => {
    const fold = folds.get(item.request.id);
    if (fold === true) return false;
    return itemHasNews(item) || (fold === undefined && (item === last || isWaiting(item, sessions)));
  });
  if (opened.length === 0) return folds;
  return new Map([...folds, ...opened.map((item) => [item.request.id, true] as const)]);
}

// ── A collapsed conversation's line (§2) ──────────────────────────────────

/** A collapsed conversation in one line. */
export interface Line {
  /** A commit and its subject, or the message's first words. */
  title: string;
  committed: boolean;
  /** How many messages are in it, when the user replied; else null. */
  count: number | null;
  /** How it ended: "Done", "Claude Code asks"; null for a commit, which says it. */
  state: string | null;
}

export function lineOf(item: ChatItem): Line {
  const { request, thread, latest } = item;
  const messages = 1 + thread.filter((e) => e.kind !== "commit").length;
  const count = thread.some((e) => e.kind === "user") ? messages : null;
  if (request.committed !== undefined) {
    const { sha, subject } = request.committed;
    return { title: `Committed ${sha.slice(0, 7)}: ${subject}`, committed: true, count, state: null };
  }
  return { title: titleOf(request), committed: false, count, state: endState(latest) };
}

function titleOf(request: MessageRequest): string {
  // A commit request's text is the agent's instructions, written by the app
  if (request.kind === "commit") return aboutText(request) ?? "Commit this round";
  return request.text.split("\n").find((l) => l.trim() !== "")?.trim() ?? "";
}

function endState(latest: MessageRequest): string {
  switch (latest.state) {
    case "sent":
      return "Sent";
    case "taken":
      return "Taken";
    case "question":
      return `${latest.takenBy ?? latest.to[0]?.client ?? "The agent"} asks`;
    case "answered":
      return latest.done ? "Done" : "Answered";
    case "not-taken":
      return "Not taken";
  }
}

// ── Days (§3) ─────────────────────────────────────────────────────────────

const DAY = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" });
const DAY_AND_YEAR = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });

/** The heading a conversation is under: "Today", "Yesterday", or the date, with its year when it isn't this one. */
export function dayOf(at: string, now: Date = new Date()): string {
  const then = new Date(at);
  if (then.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (then.toDateString() === yesterday.toDateString()) return "Yesterday";
  return (then.getFullYear() === now.getFullYear() ? DAY : DAY_AND_YEAR).format(then);
}

// ── Only one document's (§4) ──────────────────────────────────────────────

/** A document as requests name it: its path as the agent is given it, and within the workspace. */
export interface AboutDocument {
  path: string;
  location: string;
}

const slashes = (path: string) => path.replace(/\\/g, "/");

/** Whether a conversation is about the document, or went with notes on it. */
export function isAboutDocument(item: ChatItem, doc: AboutDocument): boolean {
  return requestsOf(item).some(
    ({ about, notes }) =>
      (about?.kind === "document" && slashes(about.path) === slashes(doc.path)) ||
      (notes !== undefined && notes.documents.some((d) => slashes(d) === slashes(doc.location))),
  );
}

/** "1 new answer in other conversations", for what the filter or the search hides and needs the user; null for nothing. */
export function hiddenText(hidden: readonly ChatItem[], sessions: readonly AgentSession[]): string | null {
  const others = "in other conversations";
  const answers = hidden.filter(itemHasNews).length;
  if (answers > 0) return `${answers} new ${answers === 1 ? "answer" : "answers"} ${others}`;
  const questions = hidden.filter((item) => asksNow(item, sessions)).length;
  return questions === 0 ? null : `${questions} ${questions === 1 ? "question" : "questions"} ${others}`;
}

// ── Search (§6) ───────────────────────────────────────────────────────────

/** A line in the thread: what the list keys it by, and a match scrolls to. */
export function entryKey(entry: ThreadEntry): string {
  return entry.kind === "answer" ? `a:${entry.reply.id}` : entry.kind === "commit" ? `c:${entry.sha}` : `u:${entry.request.id}`;
}

/** What a conversation says, piece by piece; `entry` is the bubble it's in, null for the first. */
interface Piece {
  entry: string | null;
  text: string;
}

export interface Searchable {
  item: ChatItem;
  pieces: Piece[];
}

/** A conversation found: the passage that matched, with what to highlight in it, and its bubble. */
export interface Found {
  parts: { text: string; hit: boolean }[];
  entry: string | null;
}

export function searchable(item: ChatItem): Searchable {
  const piece = (entry: string | null, text: string): Piece => ({ entry, text });
  const { request, thread } = item;
  const documents = [...(request.about === undefined ? [] : [request.about.path.split(/[\\/]/).filter(Boolean).pop() ?? ""]), ...(request.notes?.documents ?? [])];
  return {
    item,
    pieces: [
      piece(null, request.kind === "commit" ? titleOf(request) : request.text),
      ...thread.map((e) => piece(entryKey(e), e.kind === "answer" ? e.reply.text : e.kind === "user" ? e.request.text : `${e.sha} ${e.subject}`)),
      ...documents.map((d) => piece(null, d)),
    ],
  };
}

const BEFORE = 30;
const AFTER = 90;

const escaped = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Where a conversation matches: every word of `query` is somewhere in it.
 * The passage is where the words stand together as typed, or else where the
 * most of them are close to each other, in the piece with the most of them.
 * Null when one is missing, or the query is blank.
 */
export function findIn({ pieces }: Searchable, query: string): Found | null {
  const words = query.split(/\s+/).filter(Boolean).map(escaped);
  const tests = words.map((w) => new RegExp(w, "i"));
  const held = (text: string) => tests.filter((t) => t.test(text)).length;
  if (words.length === 0 || !tests.every((t) => pieces.some((p) => t.test(p.text)))) return null;

  const phrase = words.join("\\s+");
  const together = new RegExp(phrase, "i");
  const best = pieces.find((p) => together.test(p.text)) ?? pieces.reduce((a, b) => (held(b.text) > held(a.text) ? b : a));
  const { text } = best;
  // The phrase first, then the longest word: "mess" must not cut "messages" short
  const any = new RegExp([phrase, ...[...words].sort((a, b) => b.length - a.length)].join("|"), "gi");
  const endOf = (m: RegExpExecArray) => Math.min(text.length, m.index + m[0].length + AFTER);
  let at = together.exec(text);
  if (at === null) {
    let most = 0;
    for (const m of text.matchAll(any)) {
      const count = held(text.slice(m.index, endOf(m)));
      if (count > most) [at, most] = [m, count];
      if (most === words.length) break;
    }
  }
  if (at === null) return null;

  const from = Math.max(0, at.index - BEFORE);
  const to = endOf(at);
  const passage = text.slice(from, to);
  const parts: Found["parts"] = [];
  const add = (part: string, hit: boolean) => {
    if (part !== "") parts.push({ text: part.replace(/\s+/g, " "), hit });
  };
  let done = 0;
  if (from > 0) add("…", false);
  for (const m of passage.matchAll(any)) {
    add(passage.slice(done, m.index), false);
    add(m[0], true);
    done = m.index + m[0].length;
  }
  add(passage.slice(done), false);
  if (to < text.length) add("…", false);
  return { parts, entry: best.entry };
}

// ── The latest first (§7) ─────────────────────────────────────────────────

/**
 * Where the list starts, with `shown` conversations asked for: earlier when
 * one above has to show, since an answer out of sight would stay new.
 */
export function firstShown(items: readonly ChatItem[], shown: number, mustShow: (item: ChatItem) => boolean): number {
  const start = Math.max(0, items.length - shown);
  const needed = items.findIndex(mustShow);
  return needed < 0 ? start : Math.min(start, needed);
}
