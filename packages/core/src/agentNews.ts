/**
 * agentNews.ts — What agents wrote that the user hasn't seen, in the words
 * the status bar and the desktop's notification share
 * (docs/design/agent-questions.md): "Claude Code asked 7 questions and left
 * 2 comments". A comment is never called a question.
 */

import type { Author, NoteKind, Reply } from "./markTypes";
import { agentAsks } from "./reviewNotes";

/** What's new on a note: a question for the user, a comment to read, or replies. */
export type News = "question" | "comment" | "reply";

/**
 * What's new on `note`, given how many of its replies are new: the agent's
 * own note not opened yet, by its kind; else, with new replies, a question
 * when the agent's latest message asks, a reply when it doesn't. Null when
 * nothing is new.
 */
export function newsOn(
  note: {
    author?: Author | undefined;
    kind?: NoteKind | undefined;
    options?: readonly string[] | undefined;
    replies?: readonly Reply[] | undefined;
    seen?: string | undefined;
  },
  newReplies: number,
): News | null {
  if (note.kind !== undefined && note.author?.kind === "agent" && note.seen === undefined) {
    return note.kind === "comment" ? "comment" : "question";
  }
  if (newReplies === 0) return null;
  return agentAsks(note) ? "question" : "reply";
}

// What the agent did, and how many of what: in this order in a sentence
const WORDS: readonly [News, string, string, string][] = [
  ["reply", "replied to", "a note", "notes"],
  ["question", "asked", "a question", "questions"],
  ["comment", "left", "a comment", "comments"],
];

/**
 * The sentence for `notes`, in parts: who ("Claude Code", "Claude Code and
 * Codex", "Agents"), what they did first ("asked"), its count ("7
 * questions", shown in a pill), and the rest (" and left 2 comments").
 * Null when there's nothing new.
 */
export function newsWords(
  notes: readonly { authors: readonly string[]; news: News }[],
): { who: string; did: string; count: string; rest: string } | null {
  const authors = [...new Set(notes.flatMap((n) => n.authors))];
  const who = authors.length === 1 ? (authors[0] ?? "") : authors.length === 2 ? `${authors[0]} and ${authors[1]}` : "Agents";
  const parts = WORDS.flatMap(([news, did, one, many]) => {
    const n = notes.filter((note) => note.news === news).length;
    return n === 0 ? [] : [{ did, count: n === 1 ? one : `${n} ${many}` }];
  });
  const [first, ...others] = parts;
  if (first === undefined) return null;
  const said = others.map((p) => `${p.did} ${p.count}`);
  const last = said.pop();
  const rest = last === undefined ? "" : `${said.map((s) => `, ${s}`).join("")} and ${last}`;
  return { who, did: first.did, count: first.count, rest };
}

/** The whole sentence: "Claude Code asked 7 questions and left 2 comments"; null when there's nothing new. */
export function newsSentence(notes: readonly { authors: readonly string[]; news: News }[]): string | null {
  const words = newsWords(notes);
  return words === null ? null : `${words.who} ${words.did} ${words.count}${words.rest}`;
}
