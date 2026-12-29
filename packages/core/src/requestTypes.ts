/**
 * requestTypes.ts — A request: what the user sent an agent that isn't a note
 * (a message from the Send dialog, **Commit this round**), and what came
 * back (docs/design/request-answers.md). The shapes the app, the MCP server
 * and the frontend share; the files are in requests.ts. No Node imports:
 * the frontend imports this.
 */

import type { NoteImage, Reply } from "./markTypes";
import type { MessageAbout } from "./reviewNotes";

export type RequestKind = "message" | "commit";

/** A session a request went to. */
export interface RequestRecipient {
  pid: number;
  client: string;
}

/** The repository **Commit this round** asked about, and where its HEAD was. */
export interface RequestRound {
  /** The repository's root, absolute. */
  repository: string;
  branch: string | null;
  /** The full commit HEAD was at when the request was sent; null before the first. */
  head: string | null;
}

/** The commit that followed a commit request, seen by the app in git. */
export interface RequestCommit {
  sha: string;
  subject: string;
  /** When the app saw it. */
  at: string;
}

/** The notes sent with a message, for the chat's "4 notes on x.md". */
export interface RequestNotes {
  count: number;
  /** The documents' paths, relative to the workspace. */
  documents: string[];
}

/** `<id>.json`: written by the app only. */
export interface RequestRecord {
  version: number;
  id: string;
  at: string;
  kind: RequestKind;
  text: string;
  about?: MessageAbout;
  /** The workspace open when it was sent: the Messages panel shows this folder's requests. */
  workspace: string;
  to: RequestRecipient[];
  /** The request this one answers: the user's answer to the agent's question. */
  inReplyTo?: string;
  /** The option of the agent's question it picks (its index). */
  choice?: number;
  notes?: RequestNotes;
  round?: RequestRound;
  committed?: RequestCommit;
  /** When the user last saw its answers: those after it are new. */
  seen?: string;
  /** The user's screenshots with it (note-screenshots.md). */
  images?: NoteImage[];
}

/** The longest line `folio_progress` takes, in characters. */
export const PROGRESS_MAX = 200;

/** What the agent said it's doing now, in one line of plain text (message-progress.md). */
export interface RequestProgress {
  text: string;
  at: string;
}

/** `<id>.agent.json`: written by the MCP server only. */
export interface RequestAgentRecord {
  version: number;
  id: string;
  /** When a session took the message from its mailbox. */
  taken?: string;
  /** Who took it. */
  takenBy?: string;
  /** The agent's answers, oldest first, in the marks' reply shape. */
  answers: Reply[];
  /** The agent said it's done (`addressed: true`). */
  done?: boolean;
  /** The latest line on what it's doing, until it answers. */
  progress?: RequestProgress;
}

/**
 * Where a request stands, as the chat reads it. Sent: in the mailbox.
 * Taken: an agent read it, no answer yet. Answered and question: the
 * agent's latest answer says or asks. Not taken: nobody will read it now.
 */
export type RequestState = "sent" | "taken" | "answered" | "question" | "not-taken";

/** A request as the app shows it: both files merged, with its state. */
export interface MessageRequest extends Omit<RequestRecord, "version"> {
  state: RequestState;
  /** The agent's answers, oldest first. */
  answers: Reply[];
  done: boolean;
  takenBy?: string;
  progress?: RequestProgress;
}

/** The first 8 hex digits of a request's id: what the agent is given, as a note's. */
export function shortRequestId(id: string): string {
  return id.replace(/-/g, "").slice(0, 8);
}

/**
 * Whether `session` is one that request was sent to. The system reuses
 * process ids and requests are kept for good, so one whose loop started
 * after the request isn't; an older server doesn't say when it did.
 */
export function wentTo(request: Pick<RequestRecord, "at" | "to">, session: { pid: number; started?: string }): boolean {
  if (!request.to.some((t) => t.pid === session.pid)) return false;
  return session.started === undefined || !(Date.parse(session.started) > Date.parse(request.at));
}

/** Whether the agent's latest answer asks the user something: in words, or with options. */
export function requestAsks(answers: readonly Reply[]): boolean {
  const last = answers[answers.length - 1];
  return last !== undefined && (last.kind === "question" || (last.options?.length ?? 0) > 0);
}

/**
 * A request's state from its two files. `inMailbox`: its message still
 * waits for one of the sessions; `live`: one of them is still in its loop.
 */
export function requestState(
  agent: Pick<RequestAgentRecord, "taken" | "answers"> | null,
  { inMailbox, live }: { inMailbox: boolean; live: boolean },
): RequestState {
  const answers = agent?.answers ?? [];
  if (answers.length > 0) return requestAsks(answers) ? "question" : "answered";
  if (agent?.taken !== undefined) return "taken";
  // An older server takes messages without saying so: while a session is
  // in its loop, the request still reads as sent
  if (inMailbox || live) return "sent";
  return "not-taken";
}

/** Agent answers the user hasn't seen: written after `seen`. */
export function unseenAnswers(request: Pick<MessageRequest, "answers" | "seen">): Reply[] {
  const seen = request.seen === undefined ? null : Date.parse(request.seen);
  return request.answers.filter((a) => seen === null || Date.parse(a.at) > seen);
}
