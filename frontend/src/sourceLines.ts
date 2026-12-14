/**
 * sourceLines.ts — Between the lines of a document's Markdown source and the
 * rendered document (docs/design/handoffs.md): the line of the section being
 * read, for the editor, and the passage on given lines, for a link to it.
 */

import { headingLines, splitFrontMatter } from "../../packages/core/src/headings";
import { findPassage } from "../../packages/core/src/sourceMap";
import { slugify } from "./slug";

/** Lines of the source, 1-based, both included. */
export interface LineRange {
  start: number;
  end: number;
}

const NEWLINE = /\r\n|\r|\n/;

/**
 * The document's headings with the ids the viewer gives them (headingIds.ts)
 * and their 1-based lines. Underlined headings aren't found, so one's
 * section counts as the one before it.
 */
function headingIdLines(source: string): { id: string; line: number }[] {
  const { body } = splitFrontMatter(source);
  const before = source.slice(0, source.length - body.length).split(NEWLINE).length;
  const used = new Set<string>();
  return headingLines(body.split(NEWLINE)).flatMap(({ text, line }) => {
    const slug = slugify(text);
    if (slug === "") return [];
    let id = slug;
    for (let n = 1; used.has(id); n++) id = `${slug}-${n}`;
    used.add(id);
    return [{ id, line: line + before }];
  });
}

/** The line of the heading with the viewer's `id`, or undefined when the source doesn't have it as such. */
export function lineOfHeading(source: string, id: string): number | undefined {
  return headingIdLines(source).find((h) => h.id === id)?.line;
}

/** The id of the heading `line` is under, or null before the first one. */
export function headingIdAtLine(source: string, line: number): string | null {
  return headingIdLines(source).filter((h) => h.line <= line).at(-1)?.id ?? null;
}

// A line shorter than this, without its markup, could be anywhere ("Yes", "---")
const MIN_LINE = 4;

/**
 * Where the text on `lines` of the source is in the `rendered` text, or null
 * when it isn't there as such (a diagram, math, a blank line). When the
 * lines aren't found together, the first of them that is.
 */
export function passageOnLines(source: string, rendered: string, lines: LineRange): { start: number; end: number } | null {
  const all = source.split(NEWLINE);
  const wanted = all.slice(lines.start - 1, lines.end);
  if (wanted.length === 0) return null;
  // Text that's there more than once: the one about as far down as the lines are
  const near = (rendered.length * (lines.start - 1)) / Math.max(1, all.length);
  const whole = wanted.join("\n");
  if (whole.trim().length >= MIN_LINE) {
    const found = findPassage(rendered, whole, near);
    if (found !== null) return found;
  }
  for (const line of wanted) {
    if (line.replace(/[^\p{L}\p{N}]/gu, "").length < MIN_LINE) continue;
    const found = findPassage(rendered, line, near);
    if (found !== null) return found;
  }
  return null;
}
