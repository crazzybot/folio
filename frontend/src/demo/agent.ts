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
import type { AgentSession, Highlight } from "../types";
import type { AgentReply, DemoDocuments } from "./documents";
import type { DemoMarks } from "./marks";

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

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The prepared answer to a highlight: the one whose passage is on the same lines of `source`. */
function replyTo(highlight: Highlight, source: string, replies: readonly AgentReply[]): AgentReply | undefined {
  const on = locateInSource(source, highlight);
  if (on === null) return undefined;
  return replies.find(({ passage }) => {
    const at = locateInSource(source, { quote: { exact: passage, prefix: "", suffix: "" }, position: { start: 0, end: 0 } });
    return at !== null && at.startLine <= on.endLine && on.startLine <= at.endLine;
  });
}

/**
 * Work through round `roundId`, calling `changed` when its notes are taken
 * and when they're answered. A round undone or reset meanwhile is left alone.
 */
export async function runAgent(roundId: string, documents: DemoDocuments, marks: DemoMarks, changed: () => void): Promise<void> {
  await wait(TAKE_MS);
  if (marks.waitingNotes(roundId).length === 0) return;
  marks.pick(roundId);
  changed();

  await wait(REVISE_MS);
  const waiting = marks.waitingNotes(roundId);
  for (const { docId, highlights, documentNote } of waiting) {
    const round = documents.round(docId);
    const source = documents.text(docId) ?? "";
    const answers = highlights.map((highlight) => ({ highlight, reply: replyTo(highlight, source, round?.replies ?? []) }));
    if (answers.some(({ reply }) => reply !== undefined)) documents.revise(docId);
    for (const { highlight, reply } of answers) {
      if (reply === undefined) {
        marks.answer(docId, highlight.id, DEMO_AGENT.client, { text: NO_ANSWER, addressed: false });
        continue;
      }
      // Its quote may be in a part of the passage that stayed
      const gone = findPassage(documents.text(docId) ?? "", highlight.quote.exact) === null;
      marks.answer(docId, highlight.id, DEMO_AGENT.client, { text: reply.text, addressed: true, ...(gone ? { passage: reply.replacement } : {}) });
    }
    if (documentNote) marks.answer(docId, null, DEMO_AGENT.client, { text: NO_ANSWER, addressed: false });
  }
  if (waiting.length > 0) changed();
}
