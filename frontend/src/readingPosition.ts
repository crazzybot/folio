/**
 * readingPosition.ts — Where the reader was in a document, kept when they
 * leave it so Back/Forward return there (docs/design/reading-position.md).
 *
 * The position is the text at the middle of the view, as an offset into
 * the document's text (textModel.ts) with the text that follows, not a
 * scroll offset: notes shown inline or beside the text, and diagrams drawn
 * after the page, change the document's height but not its text.
 */

import { buildTextModel } from "./textModel";
import { restoreViewAnchor, viewAnchor, type ViewAnchor } from "./viewAnchor";

export interface ReadingPosition {
  /** At the top of the document: opened there again. */
  atTop: boolean;
  /** Where the text at the middle of the view starts, in the document's text. */
  offset: number;
  /** The text from there, to find it again if the document changed. */
  context: string;
  /** Its top, from the middle of the view. */
  fromMiddle: number;
}

/** Long enough to be found once in a document, short enough to survive edits nearby. */
const CONTEXT_LENGTH = 40;

/** The reading position in `container`, or null when no text is shown. */
export function readingPositionOf(container: HTMLElement, article: HTMLElement): ReadingPosition | null {
  const anchor = viewAnchor(container, article);
  if (anchor === null) return null;
  const model = buildTextModel(article);
  const offset = model.offsetOf(anchor.range.startContainer, anchor.range.startOffset);
  return { atTop: anchor.atTop, offset, context: model.text.slice(offset, offset + CONTEXT_LENGTH), fromMiddle: anchor.offset };
}

/**
 * Where `position` is in `text`: its offset if the text there is the same,
 * else the nearest place with the same text (the document changed above
 * it), else the same offset. Null for a document without text.
 */
export function findReadingOffset(text: string, position: Pick<ReadingPosition, "offset" | "context">): number | null {
  if (text.length === 0) return null;
  const { offset, context } = position;
  const same = Math.min(offset, text.length - 1);
  if (context === "" || text.startsWith(context, offset)) return same;
  const after = text.indexOf(context, offset);
  const before = text.lastIndexOf(context, offset);
  if (after === -1) return before === -1 ? same : before;
  if (before === -1) return after;
  return after - offset <= offset - before ? after : before;
}

/** Scroll `container` back to `position`; the anchor it was brought to, to keep it there, or null. */
export function restoreReadingPosition(container: HTMLElement, article: HTMLElement, position: ReadingPosition): ViewAnchor | null {
  const model = buildTextModel(article);
  const at = findReadingOffset(model.text, position);
  if (at === null) {
    container.scrollTop = 0;
    return null;
  }
  const anchor = { atTop: position.atTop, range: model.range(at, at + 1), offset: position.fromMiddle };
  return restoreViewAnchor(container, article, anchor) ? anchor : null;
}

// ── Kept for the session, by history entry ───────────────────────────────────
// Oldest first, so the oldest go once there are too many.

const MAX_ENTRIES = 200;
const byEntry = new Map<string, ReadingPosition>();

/** Remember where the reader was in history entry `entryKey`, as they leave it. */
export function rememberReadingPosition(entryKey: string, position: ReadingPosition): void {
  byEntry.delete(entryKey);
  byEntry.set(entryKey, position);
  for (const oldest of byEntry.keys()) {
    if (byEntry.size <= MAX_ENTRIES) break;
    byEntry.delete(oldest);
  }
}

/** The position the reader left history entry `entryKey` at, if any. */
export function readingPositionForEntry(entryKey: string): ReadingPosition | null {
  return byEntry.get(entryKey) ?? null;
}

// Back/Forward: the reader leaves the entry before the router hears of it.
// Listening from here, as the app loads, comes before the router's own
// listener (added as it mounts), whose update renders the next entry at once.
let onLeave: (() => void) | null = null;
if (typeof window !== "undefined") window.addEventListener("popstate", () => onLeave?.());

/** Call `leave` as Back or Forward leaves a history entry, while it's still shown; null for none. */
export function onHistoryLeave(leave: (() => void) | null): void {
  onLeave = leave;
}

/** Forget every position (tests). */
export function forgetReadingPositions(): void {
  byEntry.clear();
}
