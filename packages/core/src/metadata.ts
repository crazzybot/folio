/**
 * metadata.ts — What a document says about itself: its status, date,
 * people and tags (docs/design/frontmatter-metadata.md).
 *
 * Without Node, so the frontend compiles it too: the changes banner reads
 * the status of the version last read from its snapshot (reads.md).
 */

import { countTasks, FENCE, FRONT_MATTER, HEADING_LINE, plainHeading } from "./headings";
import type { Heading, TaskCount } from "./headings";
import { FRONT_MATTER_KEY, frontMatterFields, list, scalar } from "./frontMatter";
import { normaliseStatus } from "./reviewNotes";
import type { DocumentFramework } from "./presets";

/** What a document says about itself: front matter fields, or its status line. */
export interface Metadata {
  /** First word of the status, lowercased: "accepted", "superseded", "draft"… */
  status: string | null;
  /** The status as written, when it says more than that word ("superseded by ADR-0005"). */
  statusDetail: string | null;
  date: string | null;
  /** decision-makers (MADR 4) or deciders (MADR 3). */
  people: string[];
  /** Lowercased, without "#", no duplicates. */
  tags: string[];
  /**
   * The 1-based line the status is written on: front matter's `status:`, the
   * "Status:" line, or the Status section's first line; null without a status.
   */
  statusLine: number | null;
  /** Its task list items, ticked and all (task-progress.md); left out when it has none. */
  tasks?: TaskCount;
}

/**
 * A document in the workspace's list (scanner.ts). Here, without Node, so the
 * frontend uses this definition too.
 */
export interface DocumentMeta {
  id: string;
  filename: string;
  location: string; // relative path from workspace root, forward-slash separated
  title: string;
  created: string; // ISO-8601
  /** When the file's content last changed (its mtime), ISO-8601: the list's Modified order. */
  modified?: string;
  headings: Heading[];
  /** Left out when the document has none of its fields. */
  meta?: Metadata;
  /** Its part in a framework's layout (presets.ts); left out outside every layout. */
  framework?: DocumentFramework;
}

// Not a YAML parser: the few forms these keys are written in
// (tests/fixtures/meta-cases.json).

const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 40;
const MAX_PEOPLE = 20;

// "Status: accepted", "* Status: accepted", "**Status:** accepted"
const STATUS_LINE = /^ {0,3}(?:[*+-][ \t]+)?(?:\*\*|__)?status(?:\*\*|__)?[ \t]*:(?:\*\*|__)?[ \t]*(.+?)[ \t]*$/i;

/** The index of `key`'s line in front matter, or -1. */
function keyLine(block: string, key: string): number {
  return block.split(/\r\n|\r|\n/).findIndex((line) => FRONT_MATTER_KEY.exec(line)?.[1] === key);
}

/** "superseded by ADR-0005" → status "superseded", detail as written; null when there's no word (normaliseStatus). */
function parseStatus(raw: string): Pick<Metadata, "status" | "statusDetail"> | null {
  const value = raw.replace(/[*`]/g, "").trim();
  const word = normaliseStatus(value);
  if (word === "") return null;
  const bare = value.replace(/[.,;:!]+$/, "").toLowerCase().replace(/\s+/, "-") === word;
  return { status: word, statusDetail: bare ? null : value };
}

type BodyStatus = Pick<Metadata, "status" | "statusDetail"> & { line: number };

/**
 * The status written in the first section: a "Status:" line before the
 * second heading, or a "## Status" section; `line` is its index in `body`.
 */
function bodyStatus(body: string): BodyStatus | null {
  let fence: string | null = null;
  let started = false; // past the first non-blank line
  let section: string[] | null = null; // the "Status" section's first paragraph, once inside it
  let sectionLine = -1;
  const lines = body.split(/\r\n|\r|\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch?.[1] !== undefined) {
      const marker = fenceMatch[1];
      if (fence === null) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      started = true;
      if (section !== null && section.length > 0) break;
      continue;
    }
    if (fence !== null) continue;
    const blank = line.trim() === "";
    if (section !== null) {
      if (blank ? section.length > 0 : HEADING_LINE.test(line)) break;
      if (!blank) {
        if (section.length === 0) sectionLine = index;
        section.push(line.trim());
      }
      continue;
    }
    if (blank) continue;
    const heading = HEADING_LINE.exec(line);
    if (heading?.[2] !== undefined) {
      // The heading the document starts with is its title; the next one ends the first section
      if (!started) {
        started = true;
        continue;
      }
      if (plainHeading(heading[2]).toLowerCase() !== "status") return null;
      section = [];
      continue;
    }
    started = true;
    const statusLine = STATUS_LINE.exec(line);
    if (statusLine?.[1] !== undefined) {
      const status = parseStatus(statusLine[1]);
      return status === null ? null : { ...status, line: index };
    }
  }
  const status = section === null || section.length === 0 ? null : parseStatus(section.join(" "));
  return status === null ? null : { ...status, line: sectionLine };
}

/** The document's metadata (see Metadata), or null when it has none. */
export function extractMeta(text: string): Metadata | null {
  const match = FRONT_MATTER.exec(text);
  const fields = frontMatterFields(match?.[1] ?? "");
  const rawStatus = fields.get("status");
  const frontStatus = typeof rawStatus === "string" ? parseStatus(scalar(rawStatus) ?? "") : null;
  // Lines are counted in the file: front matter's first line is the "---"
  const frontLines = match === null ? 0 : match[0].split(/\r\n|\r|\n/).length - 1;
  const fromBody = frontStatus === null ? bodyStatus(match === null ? text : text.slice(match[0].length)) : null;
  const status = frontStatus ?? fromBody;
  const statusLine =
    frontStatus !== null ? keyLine(match?.[1] ?? "", "status") + 2 : fromBody !== null ? frontLines + fromBody.line + 1 : null;
  const rawDate = fields.get("date");
  const tags = [
    ...new Set(
      list(fields.get("tags") ?? fields.get("tag"))
        .map((tag) => tag.replace(/^#+/, "").trim().toLowerCase())
        .filter((tag) => tag !== "" && tag.length <= MAX_TAG_LENGTH),
    ),
  ].slice(0, MAX_TAGS);
  const meta: Metadata = {
    status: status?.status ?? null,
    statusDetail: status?.statusDetail ?? null,
    date: typeof rawDate === "string" ? scalar(rawDate) : null,
    people: list(fields.get("decision-makers") ?? fields.get("deciders")).slice(0, MAX_PEOPLE),
    tags,
    statusLine,
  };
  const tasks = countTasks(text);
  if (tasks !== null) meta.tasks = tasks;
  const empty = meta.status === null && meta.date === null && meta.people.length === 0 && meta.tags.length === 0 && tasks === null;
  return empty ? null : meta;
}

/** A document's status before and after; null for none. */
export interface StatusChange {
  from: string | null;
  to: string | null;
}

/**
 * How the status changed between two versions of a document, or null when
 * the status word is the same in both: a change in its details alone
 * ("superseded by ADR-0005" → "…ADR-0006") is only a changed section.
 */
export function statusChange(before: string, after: string): StatusChange | null {
  const from = extractMeta(before)?.status ?? null;
  const to = extractMeta(after)?.status ?? null;
  return from === to ? null : { from, to };
}
