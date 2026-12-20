/**
 * round.ts — This round (docs/design/round-summary.md): what's in the work
 * not committed yet, in the documents' terms, and the request that asks the
 * agent to commit it. The desktop app reads the round from git
 * (packages/core/src/round.ts); the decisions come from the marks.
 */

import type { AgentSession, DocumentNote, Highlight, RoundDocument, WorkRound } from "./types";

/** Tasks ticked since the last commit, in the round's documents. */
export function tickedTasks(documents: readonly RoundDocument[]): number {
  return documents.reduce((sum, doc) => sum + Math.max(0, (doc.tasks?.done ?? 0) - (doc.tasksBefore?.done ?? 0)), 0);
}

/** The round's documents whose tasks changed, for the task line under the count. */
export function documentsWithTicks(documents: readonly RoundDocument[]): RoundDocument[] {
  return documents.filter((doc) => doc.tasks !== null && doc.tasks.done !== (doc.tasksBefore?.done ?? 0));
}

export interface Decisions {
  /** The user's answers to an agent's question or decision. */
  answered: number;
  /** Documents the user approved: an approval, or a status like "approved". */
  approved: number;
  /** Other status changes the user asked for. */
  statusChanged: number;
}

/** What a document's marks hold, as the round needs them. */
interface MarksOfDocument {
  highlights: readonly Highlight[];
  note?: DocumentNote;
}

const APPROVED = /^(approved|accepted)$/i;

/** Whether the time `at` (ISO 8601) is after `since`; everything is, with no commit yet. */
function after(at: string, since: string | null): boolean {
  return since === null || Date.parse(at) > Date.parse(since);
}

/**
 * The user's answers since `since` in a thread: replies that follow an
 * agent's question (the note itself when it asks, or an agent's reply that
 * asks in words or with options).
 */
function answersIn(thread: { author?: Highlight["author"]; kind?: Highlight["kind"]; replies?: Highlight["replies"] }, since: string | null): number {
  let asking = thread.author?.kind === "agent" && (thread.kind === "question" || thread.kind === "decision");
  let answers = 0;
  for (const reply of thread.replies ?? []) {
    if (reply.author.kind === "agent") {
      asking = reply.kind === "question" || (reply.options?.length ?? 0) > 0;
    } else if (reply.author.kind === "user") {
      if (asking && after(reply.at, since)) answers++;
      asking = false;
    }
  }
  return answers;
}

/** The decisions the user made since `since` (the last commit's date; null: before the first). */
export function decisionsSince(marks: Iterable<MarksOfDocument>, since: string | null): Decisions {
  const decisions: Decisions = { answered: 0, approved: 0, statusChanged: 0 };
  for (const doc of marks) {
    for (const highlight of doc.highlights) decisions.answered += answersIn(highlight, since);
    const note = doc.note;
    if (note === undefined) continue;
    decisions.answered += answersIn(note, since);
    if (!after(note.updated, since)) continue;
    if (note.approval !== undefined || (note.requestedStatus !== null && APPROVED.test(note.requestedStatus))) decisions.approved++;
    else if (note.requestedStatus !== null) decisions.statusChanged++;
  }
  return decisions;
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "1 question answered, 1 document approved"; "None" without any. */
export function decisionsText({ answered, approved, statusChanged }: Decisions): string {
  const parts = [
    answered > 0 ? `${plural(answered, "question")} answered` : null,
    approved > 0 ? `${plural(approved, "document")} approved` : null,
    statusChanged > 0 ? `${plural(statusChanged, "status", "statuses")} changed` : null,
  ].filter((part): part is string => part !== null);
  return parts.length === 0 ? "None" : parts.join(", ");
}

/** "14 files changed, +420 −95"; "None" without any. */
export function codeText(code: WorkRound["code"]): string {
  if (code.files === 0) return "None";
  return `${plural(code.files, "file")} changed, +${code.added} −${code.removed}`;
}

/** Whether the round has anything to commit. */
export function hasChanges(round: WorkRound): boolean {
  return round.documents.length > 0 || round.code.files > 0;
}

/**
 * The request **Commit this round** sends the agent, or copies: commit what's
 * not committed, with a message written from the plan and the decisions.
 * Sent (`answered`), the agent answers it in Folio (request-answers.md §2);
 * copied, the text leaves Folio and the answer stays in the terminal.
 */
export function commitRequest(round: WorkRound, root: string, { answered = false }: { answered?: boolean } = {}): string {
  const where = round.branch === null ? `in ${root}` : `on the branch ${round.branch} in ${root}`;
  return (
    `Commit this round ${where}: everything that isn't committed yet. ` +
    `Write the commit message from the plan and the decisions made in this round, following the project's conventions. ` +
    (answered ? `Then answer this message with folio_reply: what you committed, in one line.` : `Then say in one line what you committed.`)
  );
}

/**
 * The session **Commit this round** asks: one Live in the repository at
 * `location` (holding it, or in a folder of it), the agent panel's first.
 * One only: two agents committing the same changes would race.
 */
export function committer(sessions: readonly AgentSession[], location: string): AgentSession | null {
  const inside = (a: string, b: string) => b === "" || a === b || a.startsWith(`${b}/`);
  const found = sessions.filter((s) => inside(location, s.location) || inside(s.location, location));
  return found.find((s) => s.panelSession !== undefined) ?? found[0] ?? null;
}
