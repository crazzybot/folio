/**
 * demo/agent.ts — The live demo's simulated coding agent, in place of the
 * one that waits for notes in the desktop app: no model and no server. Sent a
 * round, it takes the notes, then revises the documents it has a prepared
 * revision for (the bundle's `agentRounds`) and answers each note.
 *
 * It must not pretend: only a note on a passage the revision rewrites gets a
 * prepared answer. Any other note is told what a real agent would do, and a
 * document whose notes are all elsewhere isn't revised.
 */

import { findPassage, locateInSource } from "../../../packages/core/src/sourceMap";
import { agentProgress } from "../sending";
import type { AgentSession, DocumentNote, Highlight } from "../types";
import type { DocMarks } from "../useMarks";
import type { AgentReply, DemoDocuments } from "./documents";
import type { AgentAnswer, DemoMarks, WaitingNotes } from "./marks";

/** As a session in a review loop on the whole workspace; `root` is the bundle's. */
export const DEMO_AGENT: Omit<AgentSession, "root"> = {
  // No process is 0: only this page reads it
  pid: 0,
  location: "",
  client: "Claude Code (demo)",
  state: "waiting",
};

export const NO_ANSWER =
  "I'm simulated, so I have no answer to this note. In the desktop app, your coding agent would answer it here, and revise the document if it needs to.";

// Slow enough to see each step happen, fast enough to wait for
export const TAKE_MS = 2_000;
export const REVISE_MS = 4_000;

/**
 * What the agent is doing, for the status bar: "Claude Code (demo) is working
 * on rate-limits.md…", from the notes it took and hasn't answered; null
 * while it waits for some. In the app, the agent panel shows its work.
 */
export function workingText(
  byDoc: ReadonlyMap<string, DocMarks>,
  documents: readonly { id: string; filename: string }[],
  agents: readonly AgentSession[],
): string | null {
  const working = documents.filter(({ id }) => {
    const marks = byDoc.get(id);
    if (marks === undefined) return false;
    const on = (mark: Highlight | DocumentNote, highlightId: string | null) => agentProgress(mark, marks.rounds, highlightId, agents)?.stage === "working";
    return marks.highlights.some((h) => on(h, h.id)) || (marks.note !== undefined && on(marks.note, null));
  });
  const [first] = working;
  if (first === undefined) return null;
  return `${DEMO_AGENT.client} is working on ${working.length === 1 ? first.filename : `${working.length} documents`}…`;
}

export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The one of `on` whose passage in `source` a highlight overlaps. */
export function onPassage<T extends { passage: string }>(highlight: Highlight, source: string, on: readonly T[]): T | undefined {
  // Its line first, as the same words can be elsewhere; a line can hold several passages
  const line = locateInSource(source, highlight)?.startLine;
  if (line === undefined) return undefined;
  const lineStart = source.split("\n", line - 1).reduce((n, text) => n + text.length + 1, 0);
  const quote = findPassage(source, highlight.quote.exact, lineStart);
  if (quote === null) return undefined;
  return on.find(({ passage }) => {
    const at = findPassage(source, passage);
    return at !== null && at.start < quote.end && quote.start < at.end;
  });
}

/** An answer to a note of a round; `highlightId` null: the document's. */
export type Answer = AgentAnswer & { highlightId: string | null };

/** The agent's work on one document's notes: changes the documents, and says what to answer. */
export type Work = (notes: WaitingNotes) => Answer[];

export const UNANSWERED: AgentAnswer = { text: NO_ANSWER, addressed: false };

/** The work on a document with a prepared revision, or without one. */
export function reviseDocuments(documents: DemoDocuments): Work {
  return ({ docId, highlights, documentNote }) => {
    const round = documents.round(docId);
    const source = documents.text(docId) ?? "";
    const answers = highlights.map((highlight) => ({ highlight, reply: onPassage<AgentReply>(highlight, source, round?.replies ?? []) }));
    if (answers.some(({ reply }) => reply !== undefined)) documents.revise(docId);
    return [
      ...answers.map(({ highlight, reply }): Answer => {
        if (reply === undefined) return { highlightId: highlight.id, ...UNANSWERED };
        // Its quote may be in a part of the passage that stayed
        const gone = findPassage(documents.text(docId) ?? "", highlight.quote.exact) === null;
        return { highlightId: highlight.id, text: reply.text, addressed: true, ...(gone ? { passage: reply.replacement } : {}) };
      }),
      ...(documentNote === null ? [] : [{ highlightId: null, ...UNANSWERED }]),
    ];
  };
}

/**
 * Work through round `roundId`, calling `changed` when its notes are taken
 * and when they're answered. A round undone or reset meanwhile is left alone.
 */
export async function runAgent(roundId: string, work: Work, marks: DemoMarks, changed: () => void): Promise<void> {
  await wait(TAKE_MS);
  if (marks.waitingNotes(roundId).length === 0) return;
  marks.pick(roundId);
  changed();

  await wait(REVISE_MS);
  const waiting = marks.waitingNotes(roundId);
  for (const notes of waiting) {
    for (const { highlightId, ...answer } of work(notes)) marks.answer(notes.docId, highlightId, DEMO_AGENT.client, answer);
  }
  if (waiting.length > 0) changed();
}
