/**
 * threads.ts — A note's replies (docs/design/agent-integration.md): who
 * wrote them, which the user hasn't seen, and the status bar's summary of
 * what agents wrote since (agentNews.ts).
 *
 * A reply is new when someone other than the user wrote it after the user
 * last saw the thread (or never did). The user's own replies are never new.
 */

import { newsOn, newsSentence, newsWords, type News } from "../../packages/core/src/agentNews";
import type { Author, NoteKind, Reply, Thread } from "./types";

/** Who wrote a reply, as the thread shows it. */
export function authorName(author: Author): string {
  switch (author.kind) {
    case "user":
      return "You";
    case "agent":
      return author.name;
    case "github":
      return `@${author.login}`;
  }
}

/**
 * Whether the user can reply: someone else spoke last. The user's own last
 * message (the note, or their reply) is edited instead, until it's answered
 * (docs/design/note-lifecycle.md).
 */
export function canReply(thread: Thread): boolean {
  const last = thread.replies?.[thread.replies.length - 1];
  return (last?.author ?? thread.author ?? { kind: "user" }).kind !== "user";
}

/**
 * The replies the user hasn't seen. Compared as times, not as text: the
 * store writes whole seconds ("…:35Z") and the app marks seen with
 * milliseconds ("…:35.412Z"), which sorts before it as text.
 */
export function newReplies(thread: Thread): Reply[] {
  const seen = thread.seen === undefined ? null : Date.parse(thread.seen);
  return (thread.replies ?? []).filter((r) => r.author.kind !== "user" && (seen === null || Date.parse(r.at) > seen));
}

/**
 * An agent's own note (agent-notes.md) the user hasn't opened yet: new, as
 * an agent's reply is. Opening it marks the thread seen.
 */
export function isNewAgentNote(thread: Thread & { kind?: NoteKind | undefined }): boolean {
  return thread.kind !== undefined && thread.author?.kind === "agent" && thread.seen === undefined;
}

/** An agent's note not opened yet, by its kind: "question", "decision", "comment"; null otherwise. */
export function newAgentNoteKind(thread: Thread & { kind?: NoteKind | undefined }): NoteKind | null {
  return isNewAgentNote(thread) ? (thread.kind ?? null) : null;
}

/** What's new on a note, for its labels: "a new question", "a new comment", "a new reply", "3 new replies"; "" when nothing is. */
export function newsOf(thread: Thread & { kind?: NoteKind | undefined }): string {
  const fresh = newReplies(thread).length;
  const kind = newAgentNoteKind(thread);
  if (kind !== null) return fresh === 0 ? `a new ${kind}` : `a new ${kind}, ${fresh === 1 ? "a reply" : `${fresh} replies`}`;
  return fresh === 0 ? "" : fresh === 1 ? "a new reply" : `${fresh} new replies`;
}

/** A note with new replies, or the agent's own note not opened yet, by where it is. */
export interface RepliedNote {
  docId: string;
  /** null: the note on the document as a whole. */
  highlightId: string | null;
  /** Who wrote what's new, in order, each once. */
  authors: string[];
  /** What's new (agentNews.ts): a question for the user, a comment, or replies. */
  news: News;
}

type AgentThread = Thread & { kind?: NoteKind | undefined; options?: readonly string[] | undefined };

/** The workspace's notes with something new from an agent, in document order. */
export function repliedNotes(
  byDoc: Iterable<[string, { highlights: readonly AgentThread[]; note?: Thread | undefined }]>,
): RepliedNote[] {
  const found: RepliedNote[] = [];
  const add = (docId: string, highlightId: string | null, thread: AgentThread) => {
    const fresh = newReplies(thread);
    const news = newsOn(thread, fresh.length);
    if (news === null) return;
    const asker = isNewAgentNote(thread) && thread.author !== undefined ? [thread.author] : [];
    const authors = [...asker, ...fresh.map((r) => r.author)].map(authorName);
    found.push({ docId, highlightId, authors: [...new Set(authors)], news });
  };
  for (const [docId, marks] of byDoc) {
    if (marks.note !== undefined) add(docId, null, marks.note);
    for (const h of marks.highlights) add(docId, (h as { id?: string }).id ?? null, h);
  }
  return found;
}

/** How many notes have something new from an agent, by document id (documents without any are absent). */
export function newsByDoc(notes: readonly RepliedNote[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const note of notes) counts.set(note.docId, (counts.get(note.docId) ?? 0) + 1);
  return counts;
}

/** "Something new from the agent on 2 notes": a document row's tooltip and its hover card. */
export function newsText(count: number): string {
  return `Something new from the agent on ${count === 1 ? "a note" : `${count} notes`}`;
}

/**
 * The status bar's sentence in parts (agentNews.ts): who, "Claude Code";
 * what they did first, "asked"; its count, "7 questions", in a pill; and
 * the rest, " and left 2 comments". Null when there's nothing new.
 */
export function repliesParts(notes: readonly RepliedNote[]): { who: string; did: string; count: string; rest: string } | null {
  return newsWords(notes);
}

/** "Claude Code asked 7 questions and left 2 comments", or null when there's nothing new. */
export function repliesSummary(notes: readonly RepliedNote[]): string | null {
  return newsSentence(notes);
}

const DAY = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const TIME = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** "10:02": a time under a heading that says the day. */
export function timeOfDay(at: string): string {
  return TIME.format(new Date(at));
}

/** When a reply was written, briefly: "just now", "5 min ago", "10:02", "Nov 11". */
export function replyTime(at: string, now: Date = new Date()): string {
  const then = new Date(at);
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return clockTime(then, now);
}

/** "10:02" today, else "Nov 11". */
function clockTime(then: Date, now: Date): string {
  return then.toDateString() === now.toDateString() ? TIME.format(then) : DAY.format(then);
}

/** A thread in one line, for the note in the text: what's there and whether any of it is new. */
export interface ThreadSummary {
  /** "3 replies · latest from Claude Code, 10:02", or "1 reply from Claude Code, 10:02". */
  text: string;
  /** When the latest reply was written, in full: the line's tooltip. */
  title: string;
  /** Replies the user hasn't seen. */
  fresh: number;
}

/**
 * The summary line for a thread with replies, else null. The time is the
 * clock's, never "5 min ago": the line isn't redrawn as time passes.
 */
export function threadSummary(thread: Thread, now: Date = new Date()): ThreadSummary | null {
  const replies = thread.replies ?? [];
  const latest = replies[replies.length - 1];
  if (latest === undefined) return null;
  const then = new Date(latest.at);
  const by = `${authorName(latest.author)}, ${clockTime(then, now)}`;
  return {
    text: replies.length === 1 ? `1 reply from ${by}` : `${replies.length} replies · latest from ${by}`,
    title: then.toLocaleString(),
    fresh: newReplies(thread).length,
  };
}

/**
 * A thread with replies as a note in the text or a card shows it
 * (docs/design/notes-column.md §1): its latest message, and a line naming
 * the first one and how many there are. What's new since the user looked
 * is the latest message, not the note they wrote or already read.
 */
export interface LatestMessage {
  /** Who wrote it and when: "Claude Code · 10:02". */
  by: string;
  /** Its text, as written: the caller makes an agent's Markdown plain. */
  text: string;
  /** Whether someone other than the user wrote it, so its Markdown is theirs. */
  fromOthers: boolean;
  /** "On “Why not a single events table?” · 4 messages". */
  summary: string;
  /** The first message in full, and when the latest was written: the summary line's tooltip. */
  title: string;
  /** Replies the user hasn't seen. */
  fresh: number;
}

/** How much of the first message the summary line quotes. */
const FIRST_QUOTE = 40;

/** The latest message of a thread with replies, else null; `first` is the note's text, as shown. */
export function latestMessage(thread: Thread, first: string, now: Date = new Date()): LatestMessage | null {
  const replies = thread.replies ?? [];
  const latest = replies[replies.length - 1];
  if (latest === undefined) return null;
  const then = new Date(latest.at);
  const line = first.trim().split("\n", 1)[0] ?? "";
  const quote = line.length > FIRST_QUOTE ? `${line.slice(0, FIRST_QUOTE - 1).trimEnd()}…` : line;
  const count = `${replies.length + 1} messages`;
  return {
    by: `${authorName(latest.author)} · ${clockTime(then, now)}`,
    text: latest.text,
    fromOthers: latest.author.kind !== "user",
    summary: quote === "" ? count : `On “${quote}” · ${count}`,
    title: `${first.trim()}\n\nLatest: ${then.toLocaleString()}`,
    fresh: newReplies(thread).length,
  };
}
