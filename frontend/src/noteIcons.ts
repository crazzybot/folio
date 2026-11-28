/**
 * noteIcons.ts — The note icon for each place in the review loop
 * (docs/design/sending-notes.md §2). The highlight's colour belongs to the
 * user, so state is told by shape: a question waiting on the user is a
 * solid bubble with a question mark cut out, the strongest mark on the page;
 * what the agent answered or addressed has lines of text or a check; an
 * unsent note is solid; what's waiting (sent) has an arrow, what's done
 * (resolved) is faded, and a private note keeps the plain outline.
 *
 * Paths for a 16×16 view box, stroked in currentColor at STROKE_WIDTH;
 * shared by the margin markers (React) and the inline notes (built as DOM in
 * inlineNotes.ts).
 */

import type { NoteState } from "./types";

/**
 * A note's icon: its state, answered (sent, and the agent's reply is the
 * latest), a question (answered, and the agent asks the user something:
 * docs/design/agent-questions.md), or private (out of the loop).
 */
export type NoteIconKind = NoteState | "answered" | "question" | "private";

// A speech bubble filling the box, and a smaller one with room for an arrow beside it
const BUBBLE = "M1.75 2.25h12.5v9h-6.5l-3.5 3v-3h-2.5z";
const SMALL_BUBBLE = "M1.25 5.25h9.5v6.5h-4.5l-2.75 2.25v-2.25h-2.25z";
const CHECK = "M5 6.75l2 2 4-4";

/** Thick enough for the marks inside the bubble to read at 12px. */
export const STROKE_WIDTH = 1.5;

interface IconPath {
  d: string;
  fill?: boolean;
  /** Drawn in --color-on-accent over a solid bubble, as if cut out of it. */
  knockout?: boolean;
  /** Overrides STROKE_WIDTH: a dot drawn as a zero-length line needs more. */
  width?: number;
}

export const NOTE_ICON_PATHS: Readonly<Record<NoteIconKind, readonly IconPath[]>> = {
  private: [{ d: BUBBLE }],
  open: [{ d: BUBBLE, fill: true }],
  sent: [{ d: SMALL_BUBBLE }, { d: "M10.5 3h4M12.75 1.25l1.75 1.75-1.75 1.75" }],
  answered: [{ d: BUBBLE }, { d: "M4.75 5.25h6.5M4.75 8.25h4" }],
  question: [
    { d: BUBBLE, fill: true },
    { d: "M6.1 5.1a1.9 1.9 0 1 1 2.7 1.7c-.5.25-.8.65-.8 1.15v.3", knockout: true },
    { d: "M8 10.1v.01", knockout: true, width: 1.9 },
  ],
  addressed: [{ d: BUBBLE }, { d: CHECK }],
  resolved: [{ d: BUBBLE }, { d: CHECK }],
};

export const NOTE_ICON_LABELS: Readonly<Record<NoteIconKind, string>> = {
  private: "Private note",
  open: "Not sent",
  sent: "Sent",
  answered: "Answered",
  question: "Waiting on your answer",
  addressed: "Addressed",
  resolved: "Resolved",
};

/** The icon as SVG markup, for elements built outside React. Only the fixed paths above go in. */
export function noteIconMarkup(kind: NoteIconKind, size = 14): string {
  const paths = NOTE_ICON_PATHS[kind]
    .map(
      (p) =>
        `<path d="${p.d}"${p.fill === true ? ' fill="currentColor"' : ""}` +
        `${p.knockout === true ? ' stroke="var(--color-on-accent)"' : ""}` +
        `${p.width === undefined ? "" : ` stroke-width="${p.width}"`}/>`,
    )
    .join("");
  return (
    `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${STROKE_WIDTH}" ` +
    `stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${paths}</svg>`
  );
}
