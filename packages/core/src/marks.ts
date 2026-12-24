/**
 * marks.ts — Highlights, notes and bookmarks, kept outside the workspace.
 *
 * Folio never writes to documents. Marks live in `<data dir>/marks/`
 * (~/.folio, %USERPROFILE%\.folio on Windows), one JSON record per
 * document, named by the SHA-1 of the document's normalised real path — so
 * a file keeps its marks whichever folder is opened as the workspace.
 *
 * Several processes write there: the desktop app, and the MCP server and the
 * VS Code extension, each with its own store. Each write replaces a whole
 * record atomically; a store can tell a record changed by another process
 * from its own writes (changedOutside).
 *
 * Tested against tests/fixtures/marks. See docs/design/marks.md.
 */

import { createHash, randomBytes } from "node:crypto";
import { existsSync, promises as fs, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { COLORS, IMAGE_ONLY_TEXT, imagesOf, MAX_CAPTION, MAX_IMAGES, MAX_ROUNDS, NOTE_KINDS, NOTE_STATES, noteImage } from "./markTypes";
import type {
  Author,
  Bookmark,
  BookmarkHeading,
  Color,
  DocumentNote,
  Highlight,
  NoteImage,
  NoteKind,
  NoteState,
  Reply,
  Round,
  Thread,
} from "./markTypes";
import { UNIT_STATES, UNIT_STEPS } from "./presets";
import type { Approval, UnitStepId } from "./presets";
import { NoteImages } from "./noteImages";
import { openOptions } from "./reviewNotes";
import { findPassage } from "./sourceMap";

export { COLORS, NOTE_KINDS, NOTE_STATES };
export type { Author, Bookmark, BookmarkHeading, Color, DocumentNote, Highlight, NoteImage, NoteKind, NoteState, Reply, Round };

// Note states, privacy and rounds (docs/design/sending-notes.md) are optional
// fields a version-1 app keeps as they are, so they don't need a new version:
// an outdated install still shows and changes these marks
export const VERSION = 1;
const MAX_EXACT = 20_000; // characters of highlighted text
const MAX_CONTEXT = 64; // characters of prefix / suffix
const MAX_NOTE = 10_000;
const MAX_HIGHLIGHTS = 1_000; // per document
const MAX_BOOKMARKS = 1_000; // per document
const MAX_HEADING_TEXT = 1_000;
const MAX_REQUESTED_STATUS = 40;
const MAX_REPLIES = 100; // per note
const MAX_REPLY = 10_000; // characters
const MAX_NAME = 100; // an author's name or login
const MAX_AGENT_NOTES = 20; // per call: a runaway agent can't bury the document
const MAX_OPTION = 200; // characters

// Paths differ only by case on these platforms' default file systems
const CASE_INSENSITIVE = process.platform === "darwin" || process.platform === "win32";

export interface MarksRecord {
  version: number;
  path: string;
  fingerprint: { sha1: string; size: number; filename: string };
  bookmarks: Bookmark[];
  highlights: Highlight[];
  /** Absent when there's none. */
  documentNote?: DocumentNote;
  /** The latest rounds this document's notes were sent in, oldest first; absent when none. */
  rounds?: Round[];
}

/** A request the store refuses; `status` is the matching HTTP status (404, 409…). */
export class MarkError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The default data folder: ~/.folio (%USERPROFILE%\.folio on Windows). */
export function defaultDataDir(): string {
  return path.join(os.homedir(), ".folio");
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

/** Comparable form of a path: NFC (macOS may give NFD names), lower case where case doesn't matter. */
function normalise(p: string): string {
  const nfc = p.normalize("NFC");
  return CASE_INSENSITIVE ? nfc.toLowerCase() : nfc;
}

/**
 * The path stored in a record: symlinks resolved, NFC. For a file that no
 * longer exists, the folders that do are still resolved (as Python's
 * os.path.realpath does: records made by the former Python backend, up to
 * 0.4, keep their ids).
 */
export function realPath(p: string): string {
  const missing: string[] = [];
  let existing = path.resolve(p);
  for (;;) {
    try {
      return path.join(realpathSync(existing), ...missing.reverse()).normalize("NFC");
    } catch {
      const parent = path.dirname(existing);
      if (parent === existing) return path.resolve(p).normalize("NFC");
      missing.push(path.basename(existing));
      existing = parent;
    }
  }
}

/** The record (file name) for the document at `p`. */
export function recordId(p: string): string {
  return createHash("sha1").update(normalise(realPath(p)), "utf8").digest("hex");
}

/** Comparable form of a workspace-relative location, to match records to scanned documents. */
export function locationKey(location: string): string {
  return normalise(location);
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function string(value: unknown, name: string, maxLength: number, minLength = 0): string {
  if (typeof value !== "string" || value.length < minLength || value.length > maxLength) {
    throw new MarkError(400, `${name} must be a string of ${minLength}–${maxLength} characters`);
  }
  return value;
}

function offset(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new MarkError(400, `${name} must be a non-negative integer`);
  }
  return value;
}

function color(value: unknown): Color {
  const found = COLORS.find((c) => c === value);
  if (found === undefined) throw new MarkError(400, `color must be one of ${COLORS.join(", ")}`);
  return found;
}

function note(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = string(value, "note", MAX_NOTE);
  return text.trim() === "" ? null : text;
}

function noteState(value: unknown): NoteState {
  const found = NOTE_STATES.find((s) => s === value);
  if (found === undefined) throw new MarkError(400, `state must be one of ${NOTE_STATES.join(", ")}`);
  return found;
}

/** A `private` change: true or false as chosen, null to go back to the default. */
function privacy(value: unknown): boolean | null {
  if (value === null || typeof value === "boolean") return value;
  throw new MarkError(400, "private must be true, false or null");
}

/** A mark in the review loop: its state, where Resolve took it from, and its privacy. */
type Looped = { state?: NoteState; resolvedFrom?: NoteState; private?: boolean };

/**
 * `mark` with `state` and `private` as given (open and null are left out:
 * they're the defaults). Resolving remembers the state it came from, so
 * Unresolve can go back to it; leaving resolved keeps it, for a deleted
 * reply that resolves the note again.
 */
function withLoop<T extends Looped>(mark: T, changes: { state?: NoteState; private?: boolean | null }): T {
  const next = { ...mark };
  if (changes.state !== undefined) {
    const before = mark.state ?? "open";
    if (changes.state === "resolved" && before !== "resolved") {
      if (before === "open") delete next.resolvedFrom;
      else next.resolvedFrom = before;
    }
    if (changes.state === "open") delete next.state;
    else next.state = changes.state;
  }
  if (changes.private !== undefined) {
    if (changes.private === null) delete next.private;
    else next.private = changes.private;
  }
  return next;
}

function author(value: unknown): Author {
  if (!isObject(value)) throw new MarkError(400, "author must be an object");
  switch (value["kind"]) {
    case "user":
      return { kind: "user" };
    case "agent":
      return { kind: "agent", name: string(value["name"], "author.name", MAX_NAME, 1) };
    case "github":
      return { kind: "github", login: string(value["login"], "author.login", MAX_NAME, 1) };
    default:
      throw new MarkError(400, "author.kind must be user, agent or github");
  }
}

/** A body's `images`: undefined when absent, else a list of images, each kept already (checked by the store). */
function imageList(body: Record<string, unknown>): NoteImage[] | undefined {
  const value = body["images"];
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new MarkError(400, "images must be a list");
  return value.map((item: unknown, i) => {
    const caption = isObject(item) ? item["caption"] : undefined;
    if (caption !== undefined) string(caption, `images[${i}].caption`, MAX_CAPTION);
    const image = noteImage(item);
    if (image === null) throw new MarkError(400, `images[${i}] isn't an image`);
    return image;
  });
}

/** Refuses more images than a note can have; one that already has more (two notes merged) can keep as many. */
function checkCount(images: readonly NoteImage[], before = 0): void {
  if (images.length > Math.max(MAX_IMAGES, before)) throw new MarkError(400, `A note can have at most ${MAX_IMAGES} images`);
}

/** `mark` with `images` (undefined: as it was); the field is absent when there are none. */
function withImages<T extends { images?: NoteImage[] }>(mark: T, images: readonly NoteImage[] | undefined): T {
  if (images === undefined) return mark;
  checkCount(images, mark.images?.length);
  const next = { ...mark };
  if (images.length === 0) delete next.images;
  else next.images = [...images];
  return next;
}

function sameImages(a: readonly NoteImage[] = [], b: readonly NoteImage[] = []): boolean {
  return a.length === b.length && a.every((image, i) => image.sha1 === b[i]?.sha1 && image.caption === b[i]?.caption);
}

/** A reply body: `{author, text, addressed?, passage?, choice?, options?, kind?}`. */
function replyBody(body: unknown): {
  author: Author;
  text: string;
  addressed: boolean;
  passage: string | null;
  choice: number | null;
  options: string[] | null;
  asks: boolean;
  images: NoteImage[];
} {
  if (!isObject(body)) throw new MarkError(400, "Expected a JSON object");
  const images = imageList(body) ?? [];
  const text = replyText(body["text"], images);
  const passage = body["passage"] === undefined ? null : string(body["passage"], "passage", MAX_EXACT, 1);
  if (passage !== null && passage.trim() === "") throw new MarkError(400, "passage must not be blank");
  const choice = body["choice"] === undefined || body["choice"] === null ? null : optionIndex(body["choice"]);
  const options = body["options"] === undefined || body["options"] === null ? null : optionList(body["options"], "options");
  const by = author(body["author"]);
  if (images.length > 0 && by.kind !== "user") throw new MarkError(400, "Only the user's replies have images");
  const addressed = body["addressed"] === true;
  // Options ask the user to pick: the agent's, on a reply that doesn't say it's done
  if (options !== null && (by.kind !== "agent" || addressed)) throw new MarkError(400, "options go on an agent's question, not with addressed");
  if (body["kind"] !== undefined && body["kind"] !== null && body["kind"] !== "question") throw new MarkError(400, "A reply's kind must be question");
  // A question leaves the note waiting on the user: the agent's, on a reply that doesn't say it's done
  const asks = body["kind"] === "question";
  if (asks && (by.kind !== "agent" || addressed)) throw new MarkError(400, "kind: question goes on an agent's reply, not with addressed");
  return { author: by, text, addressed, passage, choice, options, asks, images };
}

/** A reply's text: screenshots can stand alone, as on a note. */
function replyText(value: unknown, images: readonly NoteImage[] | undefined): string {
  const text = string(value, "text", MAX_REPLY);
  if (text.trim() !== "") return text;
  if (images === undefined || images.length === 0) throw new MarkError(400, "text must not be blank");
  return IMAGE_ONLY_TEXT;
}

function optionIndex(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new MarkError(400, "choice must be an option's index");
  return value;
}

/** Checks that `choice` picks one of the options the agent offers now (openOptions), and that it's the user who picks. */
function checkChoice(mark: Highlight | DocumentNote, choice: number | null, by: Author): void {
  if (choice === null) return;
  const options = openOptions(mark) ?? [];
  if (by.kind !== "user" || choice >= options.length) {
    throw new MarkError(400, "choice must be one of the options the agent offers, picked by the user");
  }
}

/**
 * `mark` with `reply` added. Addressed: the author says it's done. The
 * agent's other replies (a question, or why it left the text) keep the note
 * sent: the agent has seen it, and it's answered, so it doesn't go again
 * until the user replies. Any other reply opens the note again, to go with
 * the next round (a resolved one is reopened).
 */
function withReply<T extends Thread & Looped>(
  mark: T,
  reply: Reply,
  addressed: boolean,
): T {
  const replies = mark.replies ?? [];
  if (replies.length >= MAX_REPLIES) throw new MarkError(409, `A note can have at most ${MAX_REPLIES} replies`);
  // The user's reply remembers the state it reopened, for deleting it
  const before = mark.state ?? "open";
  const added = !addressed && reply.author.kind === "user" && before !== "open" ? { ...reply, reopened: before } : reply;
  const state = addressed ? "addressed" : reply.author.kind === "agent" ? "sent" : "open";
  return { ...withLoop(mark, { state }), replies: [...replies, added] };
}

/**
 * `mark` without its last reply, the user's, while it hasn't been sent (the
 * note is still open). The note goes back to the state the reply took it
 * from: addressed, say, after the agent's answer.
 */
function withoutReply<T extends Thread & Looped>(mark: T, replyId: string): T {
  const replies = mark.replies ?? [];
  const last = replies[replies.length - 1];
  if (!replies.some((r) => r.id === replyId)) throw new MarkError(404, `Reply '${replyId}' not found`);
  if (last?.id !== replyId || last.author.kind !== "user" || (mark.state ?? "open") !== "open") {
    throw new MarkError(409, "Only your latest reply can be deleted, before it's sent");
  }
  // Set as it was, not resolved anew: the state it was resolved from stays
  const next: T = { ...mark };
  if (last.reopened === undefined || last.reopened === "open") delete next.state;
  else next.state = last.reopened;
  if (replies.length === 1) {
    const { replies: _gone, ...rest } = next;
    return rest as T;
  }
  return { ...next, replies: replies.slice(0, -1) };
}

/**
 * `mark` with its last reply's text changed to `text`. Only the user's own
 * reply, and only while nobody has answered it: a reply already answered
 * stays as it was. The note is open again, so the new wording goes with the
 * next round.
 */
/** `mark` with the user's latest reply's text changed, and its choice: undefined keeps it, null removes it. */
function withEditedReply<T extends Thread & Looped>(
  mark: T,
  replyId: string,
  text: string,
  at: string,
  choice?: number | null,
  images?: readonly NoteImage[],
): T {
  const replies = mark.replies ?? [];
  const last = replies[replies.length - 1];
  if (!replies.some((r) => r.id === replyId)) throw new MarkError(404, `Reply '${replyId}' not found`);
  if (last?.id !== replyId || last.author.kind !== "user") {
    throw new MarkError(409, "Only your latest reply can be edited, while it has no answer");
  }
  const { choice: oldChoice, ...rest } = last;
  const kept = choice === undefined ? oldChoice : (choice ?? undefined);
  const edited: Reply = withImages({ ...rest, text, at, ...(kept === undefined ? {} : { choice: kept }) }, images);
  return { ...withLoop(mark, { state: "open" }), replies: [...replies.slice(0, -1), edited] };
}

function requestedStatus(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = string(value, "requestedStatus", MAX_REQUESTED_STATUS).trim();
  if (/[\r\n]/.test(text)) throw new MarkError(400, "requestedStatus must be one line");
  return text === "" ? null : text;
}

/** A stored or sent approval (presets.ts), or null when it isn't one. */
function approvalOf(value: unknown): Approval | null {
  if (!isObject(value)) return null;
  const { step, state } = value;
  const known = Object.keys(UNIT_STEPS).find((id) => id === step) as UnitStepId | undefined;
  const at = UNIT_STATES.find((s) => s === state);
  return known === undefined || at === undefined ? null : { step: known, state: at };
}

/**
 * A PUT body's note: `{text, requestedStatus}`, each null (or blank) for
 * none, and optionally `state`, `private` (null: back to the default) and
 * `approval` (null: none).
 */
function documentNoteBody(
  body: unknown,
): Pick<DocumentNote, "text" | "requestedStatus"> & { state?: NoteState; private?: boolean | null; approval?: Approval | null; images?: NoteImage[] } {
  if (!isObject(body)) throw new MarkError(400, "Expected a JSON object");
  const approval = body["approval"];
  const checked = approval === null || approval === undefined ? null : approvalOf(approval);
  if (approval != null && checked === null) throw new MarkError(400, "approval must be {step, state} with a known step and state");
  const images = imageList(body);
  return {
    text: note(body["text"]) ?? ((images ?? []).length > 0 ? IMAGE_ONLY_TEXT : null),
    ...(images === undefined ? {} : { images }),
    requestedStatus: requestedStatus(body["requestedStatus"]),
    ...("state" in body ? { state: noteState(body["state"]) } : {}),
    ...("private" in body ? { private: privacy(body["private"]) } : {}),
    ...("approval" in body ? { approval: checked } : {}),
  };
}

/** A record's saved note, or null when it has none (or one this version can't read). */
export function storedNote(value: unknown): DocumentNote | null {
  if (!isObject(value)) return null;
  const { text, requestedStatus: status, created, updated, state, resolvedFrom, private: locked, statusSeen, approval, images: _images, ...unknown } = value;
  const textOrNull = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : null);
  if (typeof created !== "string" || typeof updated !== "string") return null;
  // Fields this version doesn't know are kept, as on a highlight
  const found: DocumentNote = { ...unknown, text: textOrNull(text), requestedStatus: textOrNull(status), created, updated };
  const approved = approvalOf(approval);
  if (approved !== null) found.approval = approved;
  if (found.text === null && found.requestedStatus === null && found.approval === undefined) return null;
  const known = NOTE_STATES.find((s) => s === state);
  if (known !== undefined && known !== "open") found.state = known;
  const from = NOTE_STATES.find((s) => s === resolvedFrom);
  if (from !== undefined && from !== "open") found.resolvedFrom = from;
  if (typeof locked === "boolean") found.private = locked;
  if (typeof statusSeen === "string") found.statusSeen = statusSeen;
  const images = imagesOf(value);
  if (images.length > 0) found.images = images;
  return found;
}

/** Whether a record still holds anything: a record without marks is removed. */
function hasMarks(record: MarksRecord): boolean {
  return record.highlights.length > 0 || record.bookmarks.length > 0 || storedNote(record.documentNote) !== null;
}

/** A note moved onto a document that has one: its comment added below, its status only if there's none. */
function mergedNote(dest: DocumentNote | null, moved: DocumentNote | null): DocumentNote | null {
  if (dest === null || moved === null) return dest ?? moved;
  const images = [...(dest.images ?? []), ...(moved.images ?? [])];
  return {
    ...dest,
    text: [dest.text, moved.text].filter((t): t is string => t !== null).join("\n\n") || null,
    requestedStatus: dest.requestedStatus ?? moved.requestedStatus,
    ...((dest.approval ?? moved.approval) === undefined ? {} : { approval: dest.approval ?? moved.approval }),
    ...(images.length === 0 ? {} : { images }),
    ...(dest.replies || moved.replies ? { replies: mergedReplies(dest.replies, moved.replies) } : {}),
    updated: now(),
  };
}

/** Two threads as one, in time order, at most MAX_REPLIES (the latest). */
function mergedReplies(a: readonly Reply[] = [], b: readonly Reply[] = []): Reply[] {
  return [...a, ...b].sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0)).slice(-MAX_REPLIES);
}

/** `record` with `note` as its document note (none for null). */
function withNote(record: MarksRecord, note: DocumentNote | null): MarksRecord {
  const { documentNote: _old, ...rest } = record;
  return note === null ? rest : { ...rest, documentNote: note };
}

function heading(value: unknown): BookmarkHeading | null {
  if (value === null || value === undefined) return null;
  if (!isObject(value)) throw new MarkError(400, "heading must be an object or null");
  const level = value["level"];
  if (typeof level !== "number" || !Number.isInteger(level) || level < 1 || level > 6) {
    throw new MarkError(400, "heading.level must be an integer from 1 to 6");
  }
  return {
    text: string(value["text"], "heading.text", MAX_HEADING_TEXT, 1),
    level,
    occurrence: offset(value["occurrence"] ?? 0, "heading.occurrence"),
  };
}

/** A highlight's section: the headings above it, outermost first, at most one per level. */
function sectionPath(value: unknown): BookmarkHeading[] {
  if (!Array.isArray(value) || value.length > 6) throw new MarkError(400, "section must be a list of at most 6 headings");
  return value.map((h) => {
    const found = heading(h);
    if (found === null) throw new MarkError(400, "section must not contain null");
    return found;
  });
}

/** The section field for `path`: none before the first heading. */
function withSection(path: BookmarkHeading[]): { section?: BookmarkHeading[] } {
  return path.length === 0 ? {} : { section: path };
}

function sameHeading(a: BookmarkHeading | null, b: BookmarkHeading | null): boolean {
  return a === null || b === null ? a === b : a.text === b.text && a.level === b.level && a.occurrence === b.occurrence;
}

/** A parsed record that can be used: highlights and (if present) bookmarks are lists. */
function isRecord(value: unknown): value is MarksRecord {
  return (
    isObject(value) &&
    Array.isArray(value["highlights"]) &&
    (value["bookmarks"] === undefined || Array.isArray(value["bookmarks"]))
  );
}

/** A marks file's text as its record; null when it's damaged or another version's. */
export function parseMarksRecord(text: string): MarksRecord | null {
  try {
    const record: unknown = JSON.parse(text);
    if (!isRecord(record) || record.version !== VERSION || typeof record.path !== "string") return null;
    return { ...record, bookmarks: record.bookmarks ?? [] };
  } catch {
    return null;
  }
}

function now(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** A highlight's quote and position, validated. */
function anchorOf(body: unknown): Pick<Highlight, "quote" | "position"> {
  if (!isObject(body)) throw new MarkError(400, "Expected a JSON object");
  const { quote, position } = body;
  if (!isObject(quote) || !isObject(position)) throw new MarkError(400, "quote and position must be objects");
  const start = offset(position["start"], "position.start");
  const end = offset(position["end"], "position.end");
  if (end <= start) throw new MarkError(400, "position.end must be after position.start");
  return {
    quote: {
      exact: string(quote["exact"], "quote.exact", MAX_EXACT, 1),
      prefix: string(quote["prefix"] ?? "", "quote.prefix", MAX_CONTEXT),
      suffix: string(quote["suffix"] ?? "", "quote.suffix", MAX_CONTEXT),
    },
    position: { start, end },
  };
}

function newHighlight(body: unknown): Highlight {
  const anchor = anchorOf(body);
  const fields = body as Record<string, unknown>;
  const time = now();
  return {
    id: randomBytes(8).toString("hex"),
    color: color(fields["color"]),
    note: note(fields["note"]),
    ...anchor,
    ...withSection(fields["section"] === undefined ? [] : sectionPath(fields["section"])),
    created: time,
    updated: time,
  };
}

/** An agent's note as asked for: the passage it's on, copied from the source, and what it asks. */
export interface AgentNoteRequest {
  passage: string;
  text: string;
  kind: NoteKind;
  options?: string[] | undefined;
}

/**
 * Agent notes on `source`, validated together: each passage must be in the
 * source, so nothing is saved when one isn't. The quote is the passage and
 * the position its place in the source until the viewer finds it in the
 * rendered text (placing-notes.md).
 */
function newAgentNotes(source: string, agent: Author, requests: unknown): Highlight[] {
  if (agent.kind !== "agent") throw new MarkError(400, "Agent notes are written by an agent");
  if (!Array.isArray(requests) || requests.length === 0) throw new MarkError(400, "notes must be a non-empty array");
  if (requests.length > MAX_AGENT_NOTES) throw new MarkError(400, `At most ${MAX_AGENT_NOTES} notes at a time`);
  const time = now();
  return requests.map((request: unknown, i) => {
    if (!isObject(request)) throw new MarkError(400, `notes[${i}] must be an object`);
    const passage = string(request["passage"], `notes[${i}].passage`, MAX_EXACT, 1);
    const text = string(request["text"], `notes[${i}].text`, MAX_NOTE, 1);
    if (passage.trim() === "" || text.trim() === "") throw new MarkError(400, `notes[${i}]: passage and text must not be blank`);
    const kind = request["kind"];
    if (!(NOTE_KINDS as readonly unknown[]).includes(kind)) throw new MarkError(400, `notes[${i}].kind must be ${NOTE_KINDS.join(", ")}`);
    const options = (kind as NoteKind) === "decision" ? decisionOptions(request["options"], i) : undefined;
    if (options === undefined && request["options"] !== undefined) throw new MarkError(400, `notes[${i}]: options go with a decision`);
    const span = findPassage(source, passage);
    if (span === null) throw new MarkError(404, `notes[${i}]: the passage isn't in the document`);
    return {
      id: randomBytes(8).toString("hex"),
      color: "blue",
      note: text,
      quote: { exact: passage, prefix: "", suffix: "" },
      position: span,
      passage: { exact: passage, at: time, first: true },
      author: agent,
      kind: kind as NoteKind,
      ...(options === undefined ? {} : { options }),
      // A question waits on the user, as the agent's question in a reply does; a comment needs nothing
      state: (kind as NoteKind) === "comment" ? "addressed" : "sent",
      created: time,
      updated: time,
    };
  });
}

function decisionOptions(value: unknown, i: number): string[] {
  return optionList(value, `notes[${i}].options`);
}

/** 2 to 4 options, each one line of text: a decision's, or an agent's reply's. */
function optionList(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 4) throw new MarkError(400, `${name}: 2 to 4 options`);
  return value.map((option: unknown, n) => {
    const text = string(option, `${name}[${n}]`, MAX_OPTION, 1).trim();
    if (text === "" || /[\r\n]/.test(text)) throw new MarkError(400, `${name}[${n}] must be one line of text`);
    return text;
  });
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export class MarksStore {
  readonly folder: string;
  // Changes are read–modify–write of one file: run them one at a time
  private queue: Promise<unknown> = Promise.resolve();
  // What this store last left in each record it changed: its text, null if removed
  private readonly written = new Map<string, string | null>();

  /** The screenshots its notes point at. */
  readonly images: NoteImages;

  constructor(dataDir: string) {
    this.folder = path.join(dataDir, "marks");
    this.images = new NoteImages(dataDir);
  }

  /** Refuses a record pointing at an image that isn't kept. */
  private async checkKept(images: readonly NoteImage[] = []): Promise<void> {
    for (const image of images) {
      if (!(await this.images.has(image))) throw new MarkError(400, "The image isn't in Folio's folder any more: add it again");
    }
  }

  private file(id: string): string {
    return path.join(this.folder, `${id}.json`);
  }

  private serially<T>(change: () => Promise<T>): Promise<T> {
    const result = this.queue.then(change);
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** The record, null if there is none; a damaged one is refused rather than overwritten. */
  private async read(id: string): Promise<MarksRecord | null> {
    let raw: string;
    try {
      raw = await fs.readFile(this.file(id), "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
    let record: unknown;
    try {
      record = JSON.parse(raw);
    } catch {
      record = null;
    }
    if (!isRecord(record)) throw new MarkError(409, "This document's marks file is damaged; it was left as it is");
    return { ...record, bookmarks: record.bookmarks ?? [] };
  }

  private async writable(id: string): Promise<MarksRecord | null> {
    const record = await this.read(id);
    if (record !== null && record.version !== VERSION) {
      throw new MarkError(409, "These marks were saved by a newer version of Folio");
    }
    return record;
  }

  /** Save atomically (temp file, then rename); a record with no marks left is removed. */
  private async write(id: string, record: MarksRecord): Promise<void> {
    const file = this.file(id);
    if (!hasMarks(record)) {
      await this.remove(id);
      return;
    }
    await fs.mkdir(this.folder, { recursive: true });
    const tmp = `${file.slice(0, -".json".length)}.${randomBytes(4).toString("hex")}.tmp`;
    const text = JSON.stringify(record, null, 2) + "\n";
    await fs.writeFile(tmp, text, "utf8");
    await fs.rename(tmp, file);
    this.written.set(id, text);
  }

  private async remove(id: string): Promise<void> {
    await fs.rm(this.file(id), { force: true });
    this.written.set(id, null);
  }

  /**
   * Whether record `id` isn't as this store last left it: another process
   * changed or removed it. A record this store never changed counts as
   * changed. Not serialised with the store's own changes: a watcher asks
   * after a file event, once the write that caused it has finished.
   */
  async changedOutside(id: string): Promise<boolean> {
    let text: string | null;
    try {
      text = await fs.readFile(this.file(id), "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") return true;
      text = null;
    }
    // undefined (never changed here) differs from any text or null
    return this.written.get(id) !== text;
  }

  /** Every readable record of this version, with its id (others are left alone). */
  async records(): Promise<[string, MarksRecord][]> {
    let names: string[];
    try {
      names = (await fs.readdir(this.folder)).filter((name) => name.endsWith(".json")).sort();
    } catch {
      return [];
    }
    const found: [string, MarksRecord][] = [];
    for (const name of names) {
      // Unreadable: skipped
      const record = parseMarksRecord(await fs.readFile(path.join(this.folder, name), "utf8").catch(() => ""));
      if (record !== null) found.push([name.slice(0, -".json".length), record]);
    }
    return found;
  }

  /**
   * Records of files inside `workspace` (whether or not they still exist),
   * by location key (see locationKey).
   */
  async inWorkspace(workspace: string): Promise<Map<string, WorkspaceRecord>> {
    const root = realPath(workspace);
    const prefix = normalise(root) + path.sep;
    const found = new Map<string, WorkspaceRecord>();
    for (const [id, record] of await this.records()) {
      if (normalise(record.path).startsWith(prefix)) {
        const location = record.path.slice(root.length + 1).split(path.sep).join("/");
        found.set(locationKey(location), { id, location, record });
      }
    }
    return found;
  }

  /**
   * Give `file` the marks in `value` (a record's bookmarks, highlights and
   * rounds), replacing any it had: the sample project's seed marks
   * (sample.ts), written once into a folder Folio has just made. They ship
   * with the app and were checked when it was built (demo-bundle.mjs), so
   * only their shape is checked here.
   */
  seed(file: string, value: unknown): Promise<void> {
    if (!isRecord(value) || (value.rounds !== undefined && !Array.isArray(value.rounds))) {
      throw new MarkError(400, "Seed marks need highlights, and bookmarks and rounds as lists");
    }
    const { bookmarks = [], highlights, rounds } = value;
    const id = recordId(file);
    return this.serially(async () => {
      const record = { ...emptyRecord(), bookmarks, highlights, ...(rounds === undefined ? {} : { rounds }) };
      await this.write(id, await refreshed(record, file));
    });
  }

  addHighlight(file: string, body: unknown): Promise<Highlight> {
    const highlight = newHighlight(body);
    const id = recordId(file);
    return this.serially(async () => {
      const record = (await this.writable(id)) ?? emptyRecord();
      if (record.highlights.length >= MAX_HIGHLIGHTS) {
        throw new MarkError(409, `A document can have at most ${MAX_HIGHLIGHTS} highlights`);
      }
      record.highlights.push(highlight);
      await this.write(id, await refreshed(record, file));
      return highlight;
    });
  }

  /**
   * Add an agent's notes (AgentNoteRequest[]) on the document `file`, whose
   * text is `source`: all of them, or none when one is refused.
   */
  addAgentNotes(file: string, source: string, agent: Author, requests: unknown): Promise<Highlight[]> {
    const added = newAgentNotes(source, agent, requests);
    const id = recordId(file);
    return this.serially(async () => {
      const record = (await this.writable(id)) ?? emptyRecord();
      if (record.highlights.length + added.length > MAX_HIGHLIGHTS) {
        throw new MarkError(409, `A document can have at most ${MAX_HIGHLIGHTS} highlights`);
      }
      record.highlights.push(...added);
      await this.write(id, await refreshed(record, file));
      return added;
    });
  }

  updateHighlight(file: string, highlightId: string, body: unknown): Promise<Highlight> {
    if (!isObject(body)) throw new MarkError(400, "Expected a JSON object");
    // Validate before changing anything
    const changes: Partial<Pick<Highlight, "color" | "note">> = {};
    if ("color" in body) changes.color = color(body["color"]);
    if ("note" in body) changes.note = note(body["note"]);
    // A note deleted takes its screenshots with it, unless they're given: then they're the whole note
    const images = imageList(body) ?? (changes.note === null ? [] : undefined);
    if (changes.note === null && images !== undefined && images.length > 0) changes.note = IMAGE_ONLY_TEXT;
    const loop: { state?: NoteState; private?: boolean | null } = {};
    if ("state" in body) loop.state = noteState(body["state"]);
    if ("private" in body) loop.private = privacy(body["private"]);
    // Where the passage is now: kept up to date by the viewer, not a change the user made
    const section = "section" in body ? sectionPath(body["section"]) : undefined;
    // Where the agent's passage was found: it becomes the quote
    const replacement = "replacement" in body ? anchorOf(body["replacement"]) : undefined;
    const edited = Object.keys(changes).length > 0 || Object.keys(loop).length > 0 || images !== undefined;
    const id = recordId(file);
    return this.serially(async () => {
      await this.checkKept(images);
      const record = await this.writable(id);
      const old = find(record, highlightId);
      if (images !== undefined && images.length > 0 && changes.note === undefined && old.note === null) changes.note = IMAGE_ONLY_TEXT;
      // New wording is new feedback: it goes with the next round, whatever the note's state
      const reworded = (changes.note !== undefined && changes.note !== old.note) || (images !== undefined && !sameImages(images, old.images));
      if (reworded && loop.state === undefined) loop.state = "open";
      const { section: oldSection, ...rest } = withLoop(old, loop);
      const highlight: Highlight = {
        ...withImages(rest, images),
        ...changes,
        ...withSection(section ?? oldSection ?? []),
        updated: edited ? now() : old.updated,
      };
      // Taken once: another window may have found it first
      if (replacement !== undefined && old.passage !== undefined) {
        delete highlight.passage;
        // An agent's note placed for the first time replaced nothing
        if (old.passage.first !== true) highlight.replaced = { exact: old.quote.exact, at: old.passage.at };
        highlight.quote = replacement.quote;
        highlight.position = replacement.position;
      }
      const highlights = (record as MarksRecord).highlights.map((h) => (h === old ? highlight : h));
      await this.write(id, await refreshed({ ...(record as MarksRecord), highlights }, file));
      return highlight;
    });
  }

  deleteHighlight(file: string, highlightId: string): Promise<void> {
    const id = recordId(file);
    return this.serially(async () => {
      const record = await this.writable(id);
      const highlight = find(record, highlightId);
      const rest = (record as MarksRecord).highlights.filter((h) => h !== highlight);
      await this.write(id, await refreshed({ ...(record as MarksRecord), highlights: rest }, file));
    });
  }

  /** Bookmark the document (`{heading: null}`) or a heading; an existing bookmark is returned as it is. */
  addBookmark(file: string, body: unknown): Promise<Bookmark> {
    if (!isObject(body)) throw new MarkError(400, "Expected a JSON object");
    const target = heading(body["heading"]);
    const id = recordId(file);
    return this.serially(async () => {
      const record = (await this.writable(id)) ?? emptyRecord();
      const existing = record.bookmarks.find((b) => sameHeading(b.heading, target));
      if (existing !== undefined) return existing;
      if (record.bookmarks.length >= MAX_BOOKMARKS) {
        throw new MarkError(409, `A document can have at most ${MAX_BOOKMARKS} bookmarks`);
      }
      const bookmark: Bookmark = { id: randomBytes(8).toString("hex"), heading: target, created: now() };
      record.bookmarks.push(bookmark);
      await this.write(id, await refreshed(record, file));
      return bookmark;
    });
  }

  deleteBookmark(file: string, bookmarkId: string): Promise<void> {
    const id = recordId(file);
    return this.serially(async () => {
      const record = await this.writable(id);
      const bookmark = record?.bookmarks.find((b) => b.id === bookmarkId);
      if (record === null || bookmark === undefined) throw new MarkError(404, `Bookmark '${bookmarkId}' not found`);
      const rest = record.bookmarks.filter((b) => b !== bookmark);
      await this.write(id, await refreshed({ ...record, bookmarks: rest }, file));
    });
  }

  // ── The document's note ──────────────────────────────────────────────────

  /**
   * Set the document's note (`{text, requestedStatus}`, and `approval` when
   * given: null removes it, absent keeps it); with none of them left it's
   * removed. Returns it, or null.
   */
  setNote(file: string, body: unknown): Promise<DocumentNote | null> {
    const { text, requestedStatus: status, approval: asked, images: given, ...loop } = documentNoteBody(body);
    // A comment deleted takes its screenshots with it
    const images = given ?? (text === null ? [] : undefined);
    const id = recordId(file);
    return this.serially(async () => {
      await this.checkKept(images);
      const record = (await this.writable(id)) ?? emptyRecord();
      const old = storedNote(record.documentNote);
      const time = now();
      // Privacy carries over an edit, and so does the state, unless the comment or the status asked for changed:
      // new feedback goes with the next round
      const approval = asked === undefined ? old?.approval : (asked ?? undefined);
      const sameApproval = approval?.step === old?.approval?.step && approval?.state === old?.approval?.state;
      const edited = old !== null && (text !== old.text || status !== old.requestedStatus || !sameApproval || (images !== undefined && !sameImages(images, old.images)));
      if (edited && loop.state === undefined) loop.state = "open";
      const { approval: _old, ...kept } = old ?? {};
      const saved =
        text === null && status === null && approval === undefined
          ? null
          : withLoop(
              withImages<DocumentNote>(
                { ...kept, text, requestedStatus: status, ...(approval === undefined ? {} : { approval }), created: old?.created ?? time, updated: time },
                images,
              ),
              loop,
            );
      await this.write(id, await refreshed(withNote(record, saved), file));
      return saved;
    });
  }

  deleteNote(file: string): Promise<void> {
    const id = recordId(file);
    return this.serially(async () => {
      const record = await this.writable(id);
      if (record === null || storedNote(record.documentNote) === null) throw new MarkError(404, "The document has no note");
      await this.write(id, await refreshed(withNote(record, null), file));
    });
  }

  // ── Threads ──────────────────────────────────────────────────────────────

  /**
   * Add a reply (`{author, text, addressed?}`) to highlight `highlightId`'s
   * note, or with null to the note on the document as a whole. Resolves to
   * the note with its replies.
   */
  reply(file: string, highlightId: string | null, body: unknown): Promise<Highlight | DocumentNote> {
    const { author: by, text, addressed, passage, choice, options, asks, images } = replyBody(body);
    checkCount(images);
    if (passage !== null && highlightId === null) throw new MarkError(400, "A passage goes with a note on a passage");
    if ((choice !== null || options !== null) && highlightId === null) throw new MarkError(400, "Options and choices go with a note on a passage");
    const id = recordId(file);
    return this.serially(async () => {
      await this.checkKept(images);
      const record = await this.writable(id);
      const reply: Reply = {
        id: randomBytes(8).toString("hex"),
        author: by,
        text,
        at: now(),
        ...(choice === null ? {} : { choice }),
        ...(options === null ? {} : { options }),
        ...(asks ? { kind: "question" as const } : {}),
        ...(images.length === 0 ? {} : { images }),
      };
      if (highlightId === null) {
        const old = storedNote(record?.documentNote);
        if (record === null || old === null) throw new MarkError(404, "The document has no note");
        const note = { ...withReply(old, reply, addressed), updated: reply.at };
        await this.write(id, await refreshed(withNote(record, note), file));
        return note;
      }
      const old = find(record, highlightId);
      checkChoice(old, choice, by);
      // The new text, for the viewer to highlight once it finds it (placing-notes.md)
      const highlight = {
        ...withReply(old, reply, addressed),
        ...(passage === null ? {} : { passage: { exact: passage, at: reply.at } }),
        updated: reply.at,
      };
      const highlights = (record as MarksRecord).highlights.map((h) => (h === old ? highlight : h));
      await this.write(id, await refreshed({ ...(record as MarksRecord), highlights }, file));
      return highlight;
    });
  }

  /**
   * Change the text (`{text}`) of the user's reply `replyId` to highlight
   * `highlightId`'s note (null: the document's note). Only the thread's
   * latest reply, and only the user's. Resolves to the note with its replies.
   */
  editReply(file: string, highlightId: string | null, replyId: string, body: unknown): Promise<Highlight | DocumentNote> {
    if (!isObject(body)) throw new MarkError(400, "Expected a JSON object");
    // Absent keeps the reply's screenshots
    const images = imageList(body);
    const text = replyText(body["text"], images);
    // Absent keeps the reply's choice, null removes it
    const choice = !("choice" in body) ? undefined : body["choice"] === null ? null : optionIndex(body["choice"]);
    if (choice != null && highlightId === null) throw new MarkError(400, "A choice goes with a decision");
    const id = recordId(file);
    return this.serially(async () => {
      await this.checkKept(images);
      const record = await this.writable(id);
      const at = now();
      if (highlightId === null) {
        const old = storedNote(record?.documentNote);
        if (record === null || old === null) throw new MarkError(404, "The document has no note");
        const note = { ...withEditedReply(old, replyId, text, at, undefined, images), updated: at };
        await this.write(id, await refreshed(withNote(record, note), file));
        return note;
      }
      const old = find(record, highlightId);
      checkChoice(old, choice ?? null, { kind: "user" });
      const highlight = { ...withEditedReply(old, replyId, text, at, choice, images), updated: at };
      const highlights = (record as MarksRecord).highlights.map((h) => (h === old ? highlight : h));
      await this.write(id, await refreshed({ ...(record as MarksRecord), highlights }, file));
      return highlight;
    });
  }

  /**
   * Delete the user's reply `replyId` to highlight `highlightId`'s note (null:
   * the document's note): only the thread's latest reply, and only before it's
   * sent. Resolves to the note, back in the state the reply took it from.
   */
  deleteReply(file: string, highlightId: string | null, replyId: string): Promise<Highlight | DocumentNote> {
    const id = recordId(file);
    return this.serially(async () => {
      const record = await this.writable(id);
      const at = now();
      if (highlightId === null) {
        const old = storedNote(record?.documentNote);
        if (record === null || old === null) throw new MarkError(404, "The document has no note");
        const note = { ...withoutReply(old, replyId), updated: at };
        await this.write(id, await refreshed(withNote(record, note), file));
        return note;
      }
      const old = find(record, highlightId);
      const highlight = { ...withoutReply(old, replyId), updated: at };
      const highlights = (record as MarksRecord).highlights.map((h) => (h === old ? highlight : h));
      await this.write(id, await refreshed({ ...(record as MarksRecord), highlights }, file));
      return highlight;
    });
  }

  /**
   * Record that the user saw the thread of `highlightId` (null: the
   * document's note) now; for the document's note, with the document's
   * `status` then (null: none).
   */
  markSeen(file: string, highlightId: string | null, status: string | null = null): Promise<void> {
    if (status !== null && (typeof status !== "string" || status.length > MAX_REQUESTED_STATUS)) {
      throw new MarkError(400, "status must be a short string or null");
    }
    const id = recordId(file);
    return this.serially(async () => {
      const record = await this.writable(id);
      const seen = now();
      // Not an edit: `updated` stays as it is
      if (highlightId === null) {
        const old = storedNote(record?.documentNote);
        if (record === null || old === null) throw new MarkError(404, "The document has no note");
        const note: DocumentNote = { ...old, seen };
        if (status === null) delete note.statusSeen;
        else note.statusSeen = status;
        await this.write(id, await refreshed(withNote(record, note), file));
        return;
      }
      const old = find(record, highlightId);
      const highlights = (record as MarksRecord).highlights.map((h) => (h === old ? { ...h, seen } : h));
      await this.write(id, await refreshed({ ...(record as MarksRecord), highlights }, file));
    });
  }

  // ── Sending notes ────────────────────────────────────────────────────────

  /**
   * Record that the document's notes `highlightIds` (and its note on the
   * whole, with `documentNote`) were sent in round `roundId`: copied, sent
   * to agent `client` in a review loop (`via: "send"`; `to`: the one
   * session it's for) or fetched by it (`via: "mcp"`); with `markSent`, open ones
   * become sent. Notes no longer there are left out.
   * Resolves to what became sent, for undoing it.
   */
  send(file: string, body: unknown): Promise<SentNotes> {
    const { roundId, highlightIds, documentNote, markSent, via, client, to } = sendBody(body);
    const id = recordId(file);
    return this.serially(async () => {
      const record = await this.writable(id);
      if (record === null) throw new MarkError(404, "The document has no notes");
      const wanted = new Set(highlightIds);
      const sent: SentNotes = { highlightIds: [], documentNote: false };
      const highlights = record.highlights.map((h) => {
        if (!wanted.has(h.id) || !markSent || (h.state ?? "open") !== "open") return h;
        sent.highlightIds.push(h.id);
        return withLoop(h, { state: "sent" });
      });
      let note = storedNote(record.documentNote);
      const noteSent = documentNote && note !== null;
      if (noteSent && markSent && (note?.state ?? "open") === "open") {
        note = withLoop(note as DocumentNote, { state: "sent" });
        sent.documentNote = true;
      }
      const round: Round = {
        id: roundId,
        at: now(),
        via,
        ...(client === undefined ? {} : { client }),
        ...(to === undefined ? {} : { to }),
        sha1: (await fingerprint(file)).sha1,
        notes: record.highlights.filter((h) => wanted.has(h.id)).map((h) => h.id),
        ...(noteSent ? { documentNote: true } : {}),
      };
      const rounds = [...(record.rounds ?? []).filter((r) => r.id !== roundId), round].slice(-MAX_ROUNDS);
      await this.write(id, await refreshed(withNote({ ...record, highlights, rounds }, note), file));
      return sent;
    });
  }

  /**
   * Record that the agent took the notes of rounds `roundIds` (its wait
   * returned them), so the app shows them as being worked on. Rounds already
   * picked up, or no longer kept, are left as they are.
   */
  markPicked(file: string, roundIds: readonly string[]): Promise<void> {
    const id = recordId(file);
    const wanted = new Set(roundIds);
    return this.serially(async () => {
      const record = await this.writable(id);
      if (record === null || !(record.rounds ?? []).some((r) => wanted.has(r.id) && r.picked === undefined)) return;
      const picked = now();
      const rounds = (record.rounds ?? []).map((r) => (wanted.has(r.id) && r.picked === undefined ? { ...r, picked } : r));
      await this.write(id, await refreshed({ ...record, rounds }, file));
    });
  }

  /** Undo `send`: the round goes, and the notes it made sent are open again (unless they changed since). */
  unsend(file: string, body: unknown): Promise<void> {
    const { roundId, highlightIds, documentNote } = sendBody(body);
    const id = recordId(file);
    return this.serially(async () => {
      const record = await this.writable(id);
      if (record === null) return;
      const reopen = new Set(highlightIds);
      const highlights = record.highlights.map((h) => (reopen.has(h.id) && h.state === "sent" ? withLoop(h, { state: "open" }) : h));
      let note = storedNote(record.documentNote);
      if (documentNote && note?.state === "sent") note = withLoop(note, { state: "open" });
      const { rounds: _old, ...rest } = record;
      const rounds = (record.rounds ?? []).filter((r) => r.id !== roundId);
      const next = rounds.length > 0 ? { ...rest, rounds } : rest;
      await this.write(id, await refreshed(withNote({ ...next, highlights }, note), file));
    });
  }

  // ── Moved and deleted documents ──────────────────────────────────────────

  /** Move record `id`'s marks to the document at `file`, merged with any it has. */
  relink(id: string, file: string): Promise<void> {
    return this.moveTo(id, file, (record) => refreshed(record, file));
  }

  /**
   * `relink` for a document whose folder moved (stored-data.md §7), which
   * may not be at `file`: it was deleted or renamed too. Its fingerprint is
   * then kept as it was, to find it by its content later.
   */
  relocate(id: string, file: string): Promise<void> {
    return this.moveTo(id, file, async (record, source) =>
      refreshed(record, file).catch(() => ({ ...record, path: realPath(file), fingerprint: source.fingerprint })),
    );
  }

  private moveTo(
    id: string,
    file: string,
    placed: (record: MarksRecord, source: MarksRecord) => Promise<MarksRecord>,
  ): Promise<void> {
    checkRecordId(id);
    const target = recordId(file);
    return this.serially(async () => {
      const source = await this.writable(id);
      if (source === null) throw new MarkError(404, `Marks '${id}' not found`);
      if (target === id) return;
      const dest = (await this.writable(target)) ?? emptyRecord();
      const ids = new Set(dest.highlights.map((h) => h.id));
      const merged: MarksRecord = {
        ...dest,
        bookmarks: [
          ...dest.bookmarks,
          ...source.bookmarks.filter((b) => !dest.bookmarks.some((d) => sameHeading(d.heading, b.heading))),
        ],
        highlights: [...dest.highlights, ...source.highlights.filter((h) => !ids.has(h.id))],
      };
      const rounds = [...(dest.rounds ?? []), ...(source.rounds ?? [])].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
      if (rounds.length > 0) merged.rounds = rounds.slice(-MAX_ROUNDS);
      const note = mergedNote(storedNote(dest.documentNote), storedNote(source.documentNote));
      await this.write(target, await placed(withNote(merged, note), source));
      await this.remove(id);
    });
  }

  /**
   * Run `move`, which takes record `id`'s file out of the folder (Stored
   * data, docs/design/stored-data.md), between this store's own changes.
   * It resolves to whether the file went.
   */
  takeOut(id: string, move: () => Promise<boolean>): Promise<boolean> {
    checkRecordId(id);
    return this.serially(async () => {
      const gone = await move();
      if (gone) this.written.set(id, null);
      return gone;
    });
  }

  /** Delete record `id` and all its marks. */
  forget(id: string): Promise<void> {
    checkRecordId(id);
    return this.serially(async () => {
      if ((await this.read(id)) === null) throw new MarkError(404, `Marks '${id}' not found`);
      await this.remove(id);
    });
  }
}

/** What a send changed: the highlights (and the document's note) it made sent. */
export interface SentNotes {
  highlightIds: string[];
  documentNote: boolean;
}

/** A new round's id. */
export function newRoundId(): string {
  return randomBytes(8).toString("hex");
}

function sendBody(body: unknown): {
  roundId: string;
  highlightIds: string[];
  documentNote: boolean;
  markSent: boolean;
  via: Round["via"];
  client?: string;
  to?: number;
} {
  if (!isObject(body)) throw new MarkError(400, "Expected a JSON object");
  const roundId = body["roundId"];
  if (typeof roundId !== "string" || !/^[0-9a-f]{16}$/.test(roundId)) throw new MarkError(400, "roundId must be 16 hex digits");
  const ids = body["highlightIds"] ?? [];
  if (!Array.isArray(ids) || ids.length > MAX_HIGHLIGHTS || !ids.every((h) => typeof h === "string")) {
    throw new MarkError(400, "highlightIds must be a list of highlight ids");
  }
  const via = body["via"] ?? "copy";
  if (via !== "copy" && via !== "send" && via !== "mcp") throw new MarkError(400, "via must be copy, send or mcp");
  const to = body["to"];
  if (to !== undefined && (via !== "send" || typeof to !== "number" || !Number.isSafeInteger(to) || to <= 0)) {
    throw new MarkError(400, "to must be a session's process id, for a round via send");
  }
  return {
    roundId,
    highlightIds: ids as string[],
    documentNote: body["documentNote"] === true,
    markSent: body["markSent"] !== false,
    via,
    ...(body["client"] === undefined ? {} : { client: string(body["client"], "client", MAX_NAME, 1) }),
    ...(to === undefined ? {} : { to }),
  };
}

/** A record of a file in the workspace, with its id and location. */
export interface WorkspaceRecord {
  id: string;
  location: string;
  record: MarksRecord;
}

/** Whether `id` is one recordId makes: record ids name files. */
export function isRecordId(id: string): boolean {
  return /^[0-9a-f]{40}$/.test(id);
}

function checkRecordId(id: string): void {
  if (!isRecordId(id)) throw new MarkError(404, `Marks '${id}' not found`);
}

function emptyRecord(): MarksRecord {
  return { version: VERSION, path: "", fingerprint: { sha1: "", size: 0, filename: "" }, bookmarks: [], highlights: [] };
}

function find(record: MarksRecord | null, highlightId: string): Highlight {
  const highlight = record?.highlights.find((h) => h.id === highlightId);
  if (highlight === undefined) throw new MarkError(404, `Highlight '${highlightId}' not found`);
  return highlight;
}

/** What identifies the file's content, to re-link its marks if it's moved: from its bytes, as stored. */
export async function fingerprint(file: string): Promise<MarksRecord["fingerprint"]> {
  const data = await fs.readFile(file);
  return { sha1: createHash("sha1").update(data).digest("hex"), size: data.length, filename: path.basename(file) };
}

/**
 * The record with its path and fingerprint brought up to date. Fields this
 * version doesn't know are kept, so a newer version's survive its changes.
 */
async function refreshed(record: MarksRecord, file: string): Promise<MarksRecord> {
  return {
    ...record,
    version: VERSION,
    path: realPath(file),
    fingerprint: await fingerprint(file),
    bookmarks: record.bookmarks,
    highlights: record.highlights,
  };
}

// ---------------------------------------------------------------------------
// Listing, with moved documents found again
// ---------------------------------------------------------------------------

export interface DocumentMarks {
  docId: string;
  location: string;
  bookmarks: Bookmark[];
  highlights: Highlight[];
  /** Absent when there's none. */
  note?: DocumentNote;
  /** The latest rounds its notes were sent in; absent when none. */
  rounds?: Round[];
}

export interface MissingMarks {
  recordId: string;
  location: string;
  bookmarks: Bookmark[];
  highlights: Highlight[];
  note?: DocumentNote;
  /** The document the marks probably belong to now, if there's one. */
  suggestion: { docId: string; location: string } | null;
  /** The other branch the file is on (switching to it finds the marks again); absent when on none. */
  branch?: string;
}

export interface ListMarksOptions {
  /**
   * Of the given missing files (absolute paths), those on another branch of
   * their repository, with the branch. Their marks are kept as they are:
   * never moved by themselves, and no document is suggested.
   */
  onOtherBranches?: (files: readonly string[]) => Promise<ReadonlyMap<string, string>>;
}

/** A listed document (a workspace scan's). */
interface ListedDocument {
  id: string;
  location: string;
  headings: readonly { text: string }[];
}

// Markdown punctuation and whitespace: a highlight's rendered text is looked
// for in a document's source with these collapsed to one space
const MARKUP = /[\s*_`~#>|[\]]+/g;

function plain(text: string): string {
  return text.replace(MARKUP, " ").trim().toLowerCase();
}

/** Whether most of the record's highlights and bookmarked headings are in the document. */
function evidence(record: MarksRecord, content: string, headings: ReadonlySet<string>): boolean {
  const text = plain(content);
  const checks = [
    ...record.highlights.map((h) => text.includes(plain(h.quote.exact))),
    ...record.bookmarks.flatMap((b) => (b.heading === null ? [] : [headings.has(b.heading.text)])),
  ];
  // Only a bookmark on the document itself: the same name is all there is to go by
  return checks.length === 0 || checks.filter(Boolean).length * 2 >= checks.length;
}

const filenameOf = (location: string) => location.slice(location.lastIndexOf("/") + 1);

/**
 * The marks of the listed `documents` (a workspace scan) that have any, in
 * list order, and the records of files in `workspace` that no longer exist —
 * what `marks:list` returns.
 *
 * A missing file's marks move by themselves to the one unmarked document
 * with the same content (a file moved or renamed without edits). Failing
 * that, the one unmarked document with the same file name is suggested when
 * most of the marks are found in it. Neither happens to a file that's on
 * another branch (`options.onOtherBranches`).
 */
export async function listMarks(
  store: MarksStore,
  workspace: string,
  documents: readonly ListedDocument[],
  options: ListMarksOptions = {},
): Promise<{ documents: DocumentMarks[]; missing: MissingMarks[] }> {
  const state = async () => {
    const found = await store.inWorkspace(workspace);
    const missing = [...found.values()].filter((entry) => !existsSync(entry.record.path));
    const unmarked = documents.filter((doc) => !found.has(locationKey(doc.location)));
    return { found, missing, unmarked };
  };
  let { found, missing, unmarked } = await state();
  const elsewhere: ReadonlyMap<string, string> =
    missing.length > 0 && options.onOtherBranches !== undefined
      ? await options.onOtherBranches(missing.map((entry) => entry.record.path)).catch(() => new Map())
      : new Map();
  const relinkable = missing.filter((entry) => !elsewhere.has(entry.record.path));
  if (relinkable.length > 0 && (await relinkUnedited(store, workspace, relinkable, unmarked))) {
    ({ found, missing, unmarked } = await state());
  }

  const listed: DocumentMarks[] = [];
  for (const doc of documents) {
    const record = found.get(locationKey(doc.location))?.record;
    if (record !== undefined && hasMarks(record)) {
      const note = storedNote(record.documentNote);
      listed.push({
        docId: doc.id,
        location: doc.location,
        bookmarks: record.bookmarks,
        highlights: record.highlights,
        ...(note === null ? {} : { note }),
        ...(record.rounds !== undefined && record.rounds.length > 0 ? { rounds: record.rounds } : {}),
      });
    }
  }

  const listedMissing: MissingMarks[] = [];
  for (const { id, location, record } of missing.sort((a, b) => (a.location < b.location ? -1 : a.location > b.location ? 1 : 0))) {
    const branch = elsewhere.get(record.path);
    const filename = filenameOf(location).toLowerCase();
    const namesakes = unmarked.filter((doc) => filenameOf(doc.location).toLowerCase() === filename);
    let suggestion: MissingMarks["suggestion"] = null;
    const doc = namesakes.length === 1 && branch === undefined ? namesakes[0] : undefined;
    if (doc !== undefined) {
      const content = await fs.readFile(path.join(workspace, ...doc.location.split("/")), "utf8").catch(() => null);
      if (content !== null && evidence(record, content, new Set(doc.headings.map((h) => h.text)))) {
        suggestion = { docId: doc.id, location: doc.location };
      }
    }
    const note = storedNote(record.documentNote);
    listedMissing.push({
      recordId: id,
      location,
      bookmarks: record.bookmarks,
      highlights: record.highlights,
      ...(note === null ? {} : { note }),
      suggestion,
      ...(branch === undefined ? {} : { branch }),
    });
  }
  return { documents: listed, missing: listedMissing };
}

/** Move each missing file's marks to the one unmarked document with its content; true if any moved. */
async function relinkUnedited(
  store: MarksStore,
  workspace: string,
  missing: readonly WorkspaceRecord[],
  unmarked: readonly ListedDocument[],
): Promise<boolean> {
  // Missing files told apart by their content; two with the same content are left to the user
  const sha1s = missing.map((entry) => entry.record.fingerprint?.sha1);
  const wanted = new Map<string, WorkspaceRecord>();
  missing.forEach((entry, i) => {
    const sha1 = sha1s[i];
    if (sha1 && sha1s.filter((s) => s === sha1).length === 1) wanted.set(sha1, entry);
  });
  const sizes = new Set([...wanted.values()].map((entry) => entry.record.fingerprint.size));
  // Hash only documents of a size some missing file had
  const bySha1 = new Map<string, string[]>();
  for (const doc of unmarked) {
    const file = path.join(workspace, ...doc.location.split("/"));
    const size = await fs.stat(file).then((stat) => stat.size, () => -1);
    if (size > 0 && sizes.has(size)) {
      const { sha1 } = await fingerprint(file);
      bySha1.set(sha1, [...(bySha1.get(sha1) ?? []), file]);
    }
  }
  let moved = false;
  for (const [sha1, entry] of wanted) {
    const files = bySha1.get(sha1) ?? [];
    if (files.length === 1 && files[0] !== undefined) {
      await store.relink(entry.id, files[0]);
      moved = true;
    }
  }
  return moved;
}
