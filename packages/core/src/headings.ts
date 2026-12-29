/**
 * headings.ts — Front matter and headings in Markdown text, line by line:
 * what the scanner lists and the sections a change is counted in
 * (sections.ts). No Node imports: the frontend compiles this for the
 * browser too.
 */

/** How many of a document's (or a section's) tasks are ticked (docs/design/task-progress.md). */
export interface TaskCount {
  done: number;
  total: number;
}

/** A section heading, for searching titles and headings without reading files. */
export interface Heading {
  level: number; // 1-6
  text: string; // as rendered: no markdown syntax
  /** The tasks under it, its subsections' included; left out when there are none. */
  tasks?: TaskCount;
}

// One heading line: "## Text", optional closing #s; up to 3 spaces of indent
export const HEADING_LINE = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
// An HTML heading on one line, as READMEs centre their title: <h1 align="center">Name</h1>
const HTML_HEADING_LINE = /^ {0,3}<h([1-6])(?:\s[^>]*)?>(.*?)<\/h\1\s*>/i;
const HTML_TAG = /<[^>]*>/g;
export const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const MAX_HEADINGS = 200;

// YAML front matter at the very start of a file (as Obsidian, Jekyll, Hugo… write it)
export const FRONT_MATTER = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const FRONT_MATTER_TITLE = /^title[ \t]*:[ \t]*(.+?)[ \t]*$/m;

/** The text after any front matter, and the front matter's `title:`, if set. */
export function splitFrontMatter(text: string): { body: string; title: string | null } {
  const match = FRONT_MATTER.exec(text);
  if (match === null) return { body: text, title: null };
  const raw = FRONT_MATTER_TITLE.exec(match[1] ?? "")?.[1];
  const title = raw === undefined ? null : raw.replace(/^(["'])(.*)\1$/, "$2").trim() || null;
  return { body: text.slice(match[0].length), title };
}

/**
 * How a [[wiki link]] reads: its alias, else "Note > Heading", "Note" or
 * "Heading" (block references, #^id, are left out). Matches the viewer.
 */
export function wikiLinkText(inner: string): string {
  const bar = inner.indexOf("|");
  if (bar >= 0) return inner.slice(bar + 1).trim();
  const hash = inner.indexOf("#");
  const name = (hash >= 0 ? inner.slice(0, hash) : inner).trim();
  const heading = hash >= 0 && !inner.slice(hash + 1).startsWith("^") ? inner.slice(hash + 1).trim() : "";
  return name && heading ? `${name} > ${heading}` : name || heading;
}

/** Heading text as rendered: link text instead of links, no emphasis or code markers. */
export function plainHeading(raw: string): string {
  return raw
    .replace(/!?\[\[([^\]]*)\]\]/g, (_match, inner: string) => wikiLinkText(inner))
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A heading and the index of its line in the text it was found in. */
export interface HeadingLine extends Heading {
  line: number;
}

/**
 * ATX (# … ######) and one-line HTML headings outside fenced code blocks in
 * `lines` (Markdown without its front matter), in order, with their line.
 */
export function headingLines(lines: readonly string[], max = Infinity): HeadingLine[] {
  const headings: HeadingLine[] = [];
  let fence: string | null = null;
  for (const [index, line] of lines.entries()) {
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch?.[1] !== undefined) {
      const marker = fenceMatch[1];
      // A fence closes with the same character, at least as long
      if (fence === null) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      continue;
    }
    if (fence !== null) continue;
    let level: number;
    let raw: string;
    const match = HEADING_LINE.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined) {
      level = match[1].length;
      raw = match[2];
    } else {
      const htmlMatch = HTML_HEADING_LINE.exec(line);
      if (htmlMatch?.[1] === undefined || htmlMatch[2] === undefined) continue;
      level = Number(htmlMatch[1]);
      raw = htmlMatch[2].replace(HTML_TAG, "");
    }
    const headingText = plainHeading(raw);
    if (headingText === "") continue;
    headings.push({ level, text: headingText, line: index });
    if (headings.length >= max) break;
  }
  return headings;
}

// ---------------------------------------------------------------------------
// Tasks: GitHub task list items, as remark-gfm renders them as checkboxes
// ---------------------------------------------------------------------------

// Blockquote markers in front of a line: "> - [ ] task" is a task too
const QUOTE_PREFIX = /^(?: {0,3}>[ \t]?)+/;
// A list item: its indent and marker, then the rest of the line
const LIST_ITEM = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])(?:[ \t]+(.*))?$/;
// The rest of a list item that's a task: a box, whitespace, then text ("- [ ]" alone isn't one)
const TASK_BOX = /^\[([ xX])\][ \t]+\S/;
const COMMENT_START = /^ {0,3}<!--/;

/** Columns of leading whitespace, a tab to the next multiple of 4. */
function indentOf(whitespace: string): number {
  let columns = 0;
  for (const char of whitespace) columns = char === "\t" ? columns + 4 - (columns % 4) : columns + 1;
  return columns;
}

/** A task's line in the text it was found in, and whether it's ticked. */
export interface TaskLine {
  line: number;
  done: boolean;
}

/**
 * The task list items in `lines` (Markdown without its front matter), in
 * order: not in fenced or indented code, or HTML comments. Nested items
 * count on their own.
 */
export function taskLines(lines: readonly string[]): TaskLine[] {
  const tasks: TaskLine[] = [];
  let fence: string | null = null;
  let comment = false;
  // Inside a list, where an indented item is a nested one rather than code
  let inList = false;
  let previousBlank = true;
  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.replace(QUOTE_PREFIX, "");
    const blank = line.trim() === "";
    const wasBlank = previousBlank;
    previousBlank = blank;
    if (comment) {
      if (line.includes("-->")) comment = false;
      continue;
    }
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch?.[1] !== undefined) {
      const marker = fenceMatch[1];
      if (fence === null) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      continue;
    }
    if (fence !== null || blank) continue;
    if (COMMENT_START.test(line)) {
      comment = !line.slice(line.indexOf("<!--") + 4).includes("-->");
      continue;
    }
    const item = LIST_ITEM.exec(line);
    const indent = indentOf(/^[ \t]*/.exec(line)?.[0] ?? "");
    if (item === null || (indent >= 4 && !inList)) {
      // Text after a blank line, back at the margin, ends the list; a heading always does
      if (indent < 2 && (wasBlank || HEADING_LINE.test(line))) inList = false;
      continue;
    }
    inList = true;
    const box = TASK_BOX.exec(item[2] ?? "");
    if (box?.[1] !== undefined) tasks.push({ line: index, done: box[1] !== " " });
  }
  return tasks;
}

function count(tasks: readonly TaskLine[]): TaskCount {
  return { done: tasks.filter((task) => task.done).length, total: tasks.length };
}

/** The document's tasks, ticked and all; null when it has none. */
export function countTasks(text: string): TaskCount | null {
  const tasks = taskLines(splitFrontMatter(text).body.split(/\r\n|\r|\n/));
  return tasks.length === 0 ? null : count(tasks);
}

/**
 * ATX (# … ######) and one-line HTML headings outside fenced code blocks, in
 * document order, each with the tasks in its section (its subsections' included).
 */
export function extractHeadings(text: string): Heading[] {
  const lines = splitFrontMatter(text).body.split(/\r\n|\r|\n/);
  const found = headingLines(lines);
  const tasks = found.length === 0 ? [] : taskLines(lines);
  return found.slice(0, MAX_HEADINGS).map(({ level, text, line }, i) => {
    // The section runs to the next heading at the same level or above
    const end = found.slice(i + 1).find((heading) => heading.level <= level)?.line ?? Infinity;
    const inside = tasks.filter((task) => task.line > line && task.line < end);
    return inside.length === 0 ? { level, text } : { level, text, tasks: count(inside) };
  });
}

/**
 * Return a human-readable title for a document using this priority:
 *   1. Front matter `title:`
 *   2. First heading  (# Title or <h1>Title</h1>, not in a code block)
 *   3. First non-empty line
 *   4. `stem`: its filename without extension
 */
export function extractTitle(text: string, stem: string): string {
  const { body, title } = splitFrontMatter(text);
  if (title !== null) return title;

  // As the heading reads: "About [[Note|the note]]" is "About the note"
  const first = extractHeadings(text)[0];
  if (first !== undefined) return first.text;

  for (const line of body.split(/\r\n|\r|\n/)) {
    const stripped = line.trim();
    if (stripped) return stripped;
  }

  return stem;
}
