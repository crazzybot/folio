/**
 * passageThreads.ts — Several notes on one passage
 * (docs/design/passage-threads.md): which highlights share their text, which
 * of their threads opens from the passage, and the icon the passage shows
 * in the margin.
 */

import type { NoteIconKind } from "./noteIcons";
import { stateOf } from "./sending";
import type { Highlight } from "./types";

/**
 * The highlights found at exactly the same text, by id: each id maps to its
 * passage's ids, in `order` (the order they were made). Highlights that only
 * overlap are separate passages.
 */
export function passagesOf(
  spans: ReadonlyMap<string, { start: number; end: number }>,
  order: readonly string[],
): Map<string, readonly string[]> {
  const byText = new Map<string, string[]>();
  for (const id of order) {
    const span = spans.get(id);
    if (span === undefined) continue;
    const key = `${span.start}:${span.end}`;
    byText.set(key, [...(byText.get(key) ?? []), id]);
  }
  const passages = new Map<string, readonly string[]>();
  for (const ids of byText.values()) for (const id of ids) passages.set(id, ids);
  return passages;
}

/** Whether two results of `passagesOf` group the same ids the same way. */
export function samePassages(a: ReadonlyMap<string, readonly string[]>, b: ReadonlyMap<string, readonly string[]>): boolean {
  if (a.size !== b.size) return false;
  for (const [id, ids] of a) {
    const other = b.get(id);
    if (other === undefined || other.length !== ids.length || other.some((x, i) => x !== ids[i])) return false;
  }
  return true;
}

/** The thread a passage opens on: the newest not resolved, else the newest. `threads` oldest first. */
export function threadToOpen<T extends Pick<Highlight, "state">>(threads: readonly T[]): T | undefined {
  return [...threads].reverse().find((h) => stateOf(h) !== "resolved") ?? threads[threads.length - 1];
}

// The icons by how much they need the user, most first
const URGENCY: readonly NoteIconKind[] = ["question", "answered", "open", "sent", "addressed", "resolved", "private"];

/** The icon of a passage with several threads: the one that needs the user most. */
export function mostUrgent(kinds: readonly NoteIconKind[]): NoteIconKind {
  return URGENCY.find((kind) => kinds.includes(kind)) ?? "private";
}
