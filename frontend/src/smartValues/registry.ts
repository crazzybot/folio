/**
 * registry.ts — The kinds of value Folio recognizes in inline code
 * (docs/design/smart-values.md). Each kind is a recognizer: a strict match
 * on the whole code span. The first one that matches wins, so a span gets
 * at most one decoration.
 *
 * Colours are the only kind so far; dates, cron lines, durations and the
 * rest are added here, each with its own tests.
 */
import { parseColor } from "./color";

export interface Recognizer {
  kind: string;
  /** True when the whole of `text` is a value of this kind. */
  matches(text: string): boolean;
}

export const RECOGNIZERS: readonly Recognizer[] = [{ kind: "color", matches: (text) => parseColor(text) !== null }];

/** The kind of value `text` is, or null. */
export function recognize(text: string): string | null {
  return RECOGNIZERS.find((r) => r.matches(text))?.kind ?? null;
}
