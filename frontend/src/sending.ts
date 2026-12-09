/**
 * sending.ts — Which marks are feedback and where each is in the review
 * loop, and what the Send dialog lists and ticks (docs/design/sending-notes.md).
 *
 * A highlight without a note is private, one with a note is feedback,
 * unless the user chose otherwise (`private`: Not for the agent, or Send to agent).
 * Feedback is open until sent; the agent may then say it's addressed, and
 * the user resolves it, or answer it, and the user replies or resolves it. Private marks have no part in any of it.
 */

import type { FrameworkUnit } from "./frameworks";
import type { NoteIconKind } from "./noteIcons";
import { agentAsks, answeredBy, isPrivate, openOptions, optionsBefore, pickedOption, sendableNote } from "../../packages/core/src/reviewNotes";
import { inFolder } from "./documentTree";
import { latestMessage, newsOf, type LatestMessage } from "./threads";
import type { DocumentMeta, DocumentNote, Highlight, NoteKind, NoteState, Round, SendDocument } from "./types";

/** What the Marks view's state filter tells apart: the four states, and private marks. */
export type StateFilter = NoteState | "private";

export const STATE_FILTERS: readonly { value: StateFilter; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "sent", label: "Sent" },
  { value: "addressed", label: "Addressed" },
  { value: "resolved", label: "Resolved" },
  { value: "private", label: "Private" },
];

/** What the Marks view shows while no state is picked: everything but resolved notes. */
export const DEFAULT_STATE_FILTER: ReadonlySet<StateFilter> = new Set(["open", "sent", "addressed", "private"]);

/** The states shown for the ones picked in the filter: picking narrows, none picked is the default. */
export function shownStates(picked: ReadonlySet<StateFilter>): ReadonlySet<StateFilter> {
  return picked.size === 0 ? DEFAULT_STATE_FILTER : picked;
}

export function stateOf(mark: { state?: NoteState | undefined }): NoteState {
  return mark.state ?? "open";
}

/** Unresolve's tooltip: it goes back to the state Resolve took the note from (`resolvedFrom`). */
export const UNRESOLVE_TITLE = "Back to where it was before you resolved it";

// Shared with the MCP server, which sends the same notes
export { answeredBy, isPrivate, openOptions, optionsBefore, pickedOption, sendableNote };

/**
 * A note's icon, for a note in the loop: a question when the agent spoke
 * last on a sent note and asks something, answered when it spoke last
 * without asking, else its state.
 */
export function loopKind(mark: Pick<Highlight, "state" | "replies" | "author" | "kind" | "options">): Exclude<NoteIconKind, "private"> {
  if (answeredBy(mark) === null) return stateOf(mark);
  return agentAsks(mark) ? "question" : "answered";
}

const NOTE_KIND_LABELS: Record<NoteKind, string> = { question: "Question", decision: "Decision", comment: "Comment" };

/** An agent's own note (agent-notes.md): "Question from Claude Code". Null for the user's notes. */
export function agentNoteLabel(h: Pick<Highlight, "kind" | "author">): string | null {
  return h.kind === undefined || h.author?.kind !== "agent" ? null : `${NOTE_KIND_LABELS[h.kind]} from ${h.author.name}`;
}

/**
 * A question from the agent waiting on the user's answer
 * (docs/design/agent-questions.md): the agent spoke last on a sent note,
 * and its message asks, as its own question or decision, or a reply with
 * options or `kind: "question"`.
 */
export function isOpenQuestion(h: Pick<Highlight, "state" | "replies" | "author" | "kind" | "options">): boolean {
  return loopKind(h) === "question";
}

/**
 * An agent's Markdown as plain text, for the places too small to render it
 * (an inline note, a hover card, a row): emphasis and code marks dropped,
 * links and images by their text, list and heading marks off line starts.
 */
export function plainMarkdown(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/^[ \t]{0,3}(?:#{1,6}|[-*+]|\d+[.)])[ \t]+/gm, "");
}

/** A highlight's note as shown in one line: the agent's Markdown as plain text, the user's as written. */
export function noteText(h: Pick<Highlight, "note" | "kind" | "author">): string | null {
  return h.note !== null && agentNoteLabel(h) !== null ? plainMarkdown(h.note) : h.note;
}

/** A highlight's thread as a note in the text shows it: its latest message, as plain text when someone else wrote it. */
export function latestShown(h: Pick<Highlight, "note" | "kind" | "author" | "replies" | "seen">, now?: Date): LatestMessage | null {
  const latest = latestMessage(h, noteText(h) ?? "", now);
  return latest !== null && latest.fromOthers ? { ...latest, text: plainMarkdown(latest.text) } : latest;
}

/**
 * Where a highlight falls in the state filter. A resolved note stays under
 * Resolved even when kept to yourself, so it hides with the others.
 */
export function filterOf(h: Highlight): StateFilter {
  return stateOf(h) !== "resolved" && isPrivate(h) ? "private" : stateOf(h);
}

/**
 * Whether a highlight counts in the Documents list and the outline: a
 * resolved note is done with, so only what's left to look at is counted.
 */
export function isCounted(h: Highlight): boolean {
  return stateOf(h) !== "resolved";
}

/** How many of each document's highlights pass `test`; documents with none are absent. */
export function countsByDoc(
  byDoc: ReadonlyMap<string, { highlights: readonly Highlight[] }>,
  test: (h: Highlight) => boolean,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [id, { highlights }] of byDoc) {
    const n = highlights.filter(test).length;
    if (n > 0) counts.set(id, n);
  }
  return counts;
}

/**
 * Of the highlights not found in the document's current text, those shown
 * above it at once (docs/design/marks.md): notes still in the loop, or with
 * replies the user hasn't seen. Resolved notes and bare highlights wait
 * behind "N more", so the strip doesn't grow with every old mark.
 */
export function unplacedFirst(h: Highlight): boolean {
  if (newsOf(h) !== "") return true;
  return (h.note !== null || h.private === false) && stateOf(h) !== "resolved";
}

/** Where a document's note falls in the state filter. */
export function noteFilterOf(note: DocumentNote, status: string | null | undefined): StateFilter {
  // Resolved first: once its status change is made, a note without a comment has nothing to send
  return stateOf(note) !== "resolved" && sendableNote(note, status) === null ? "private" : stateOf(note);
}

/** A document's feedback by state, for its row in the Marks view: "3 unsent · 2 sent · 1 answered · 1 addressed". */
export function feedbackSummary(
  highlights: readonly Highlight[],
  note: DocumentNote | undefined,
  status: string | null | undefined,
): string {
  const counts: Record<Exclude<NoteIconKind, "private">, number> = { open: 0, sent: 0, question: 0, answered: 0, addressed: 0, resolved: 0 };
  for (const h of highlights) if (!isPrivate(h)) counts[loopKind(h)]++;
  if (note !== undefined && sendableNote(note, status) !== null) counts[loopKind(note)]++;
  return [
    counts.open > 0 && `${counts.open} unsent`,
    counts.sent > 0 && `${counts.sent} sent`,
    counts.question > 0 && `${counts.question} ${counts.question === 1 ? "question" : "questions"}`,
    counts.answered > 0 && `${counts.answered} answered`,
    counts.addressed > 0 && `${counts.addressed} addressed`,
  ]
    .filter(Boolean)
    .join(" · ");
}

const TIME = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The latest round that sent a highlight (null: the note on the document as a whole). */
function lastRound(rounds: readonly Round[] | undefined, highlightId: string | null): Round | undefined {
  return [...(rounds ?? [])]
    .reverse()
    .find((r) => (highlightId === null ? r.documentNote === true : r.notes.includes(highlightId)));
}

/** When a highlight (null: the note on the document as a whole) was last sent, from the rounds that list it. */
export function lastSent(rounds: readonly Round[] | undefined, highlightId: string | null): string | null {
  const round = lastRound(rounds, highlightId);
  return round === undefined ? null : TIME.format(new Date(round.at));
}

/**
 * The agent working on a sent note ("Claude Code"): it took the round that
 * last sent it, from a review loop or by fetching it. Null while the notes
 * wait for it, or when they were copied.
 */
export function pickedUpBy(rounds: readonly Round[] | undefined, highlightId: string | null): string | null {
  const round = lastRound(rounds, highlightId);
  if (round === undefined || round.client === undefined) return null;
  return round.via === "mcp" || round.picked !== undefined ? round.client : null;
}

/** How the agent a note was sent to is getting on with it: what the note's dialog shows below the thread. */
export interface AgentProgress {
  /** Sent, not taken yet; taken and being worked on; or the agent's loop ended before it answered. */
  stage: "queued" | "working" | "stopped";
  /** "Claude Code". */
  agent: string;
}

/**
 * Where the agent is with a note sent to it from a review loop (null: the
 * note isn't waiting on one). `live` names the agents in a loop on the
 * document now; none means the one it was sent to won't answer it.
 */
export function agentProgress(
  mark: { state?: NoteState | undefined; replies?: Highlight["replies"] },
  rounds: readonly Round[] | undefined,
  highlightId: string | null,
  live: string | null,
): AgentProgress | null {
  if (stateOf(mark) !== "sent" || answeredBy(mark) !== null) return null;
  // Copied or fetched: no agent in a loop to wait for
  const round = lastRound(rounds, highlightId);
  if (round === undefined || round.via !== "send" || round.client === undefined) return null;
  const agent = round.client;
  if (live === null) return { stage: "stopped", agent };
  return { stage: round.picked === undefined ? "queued" : "working", agent };
}

/** What the dialog says for each stage. */
export function progressSentence({ stage, agent }: AgentProgress): string {
  switch (stage) {
    case "queued":
      return `Sent to ${agent} · waiting for it to take the note`;
    case "working":
      return `${agent} is working on it`;
    case "stopped":
      return `${agent}'s review loop ended before it replied`;
  }
}

/**
 * Where a note is in the review loop, in a sentence: "Sent Nov 11, 10:02 ·
 * waiting for the agent", or "… · Claude Code is working on it" once
 * `pickedBy` took it. For an answered note, `pickedBy` is the agent that answered.
 */
export function loopSentence(kind: NoteIconKind, sent: string | null = null, pickedBy: string | null = null): string {
  switch (kind) {
    case "private":
      return "Private: only you see it, never sent";
    case "open":
      return "Not sent yet";
    case "sent":
      return `Sent${sent === null ? "" : ` ${sent}`} · ${pickedBy === null ? "waiting for the agent" : `${pickedBy} is working on it`}`;
    case "question":
      return `${pickedBy ?? "The agent"} asks · waiting on your answer`;
    case "answered":
      return `Answered by ${pickedBy ?? "the agent"} · reply or resolve it`;
    case "addressed":
      return "Addressed by the agent · resolve or reply to it";
    case "resolved":
      return "Resolved";
  }
}

/** Whether a note waits on the user: not sent yet, a question or answered and to be replied to, or addressed and to be checked. */
export function needsYou(kind: NoteIconKind): boolean {
  return kind === "open" || kind === "question" || kind === "answered" || kind === "addressed";
}

// ─── The Send dialog ─────────────────────────────────────────────────────────

/** A document offered in the Send dialog, with its source and marks. */
export interface SendSource {
  doc: DocumentMeta;
  source: string;
  highlights: readonly Highlight[];
  note?: DocumentNote | undefined;
  /** Highlights known not to be in the current text (the open document's). */
  unplaced?: ReadonlySet<string> | undefined;
  /** The spec-kit feature or OpenSpec change it's the main document of: its note's approval goes while it's still to do. */
  unit?: Pick<FrameworkUnit, "state"> | undefined;
}

/** A note that can be ticked: a highlight, or (highlight null) the note on the document as a whole. */
export interface SendItem {
  key: string;
  docId: string;
  highlight: Highlight | null;
  /** For the document's note: the part that's sent. */
  note: DocumentNote | null;
  state: NoteState;
}

export interface SendGroup {
  doc: DocumentMeta;
  source: string;
  /** Not sent yet: the document's note first, then highlights in text order. */
  items: SendItem[];
  /** Sent before, answered or not: offered unticked. */
  sentBefore: SendItem[];
  /** Counted, not listed. */
  privateCount: number;
  unplacedCount: number;
}

export const noteKey = (docId: string) => `n:${docId}`;
export const highlightKey = (docId: string, highlightId: string) => `h:${docId}:${highlightId}`;

/** The documents' notes as the Send dialog lists them; documents with nothing to list or count are left out. */
export function sendGroups(sources: readonly SendSource[]): SendGroup[] {
  return sources.flatMap(({ doc, source, highlights, note, unplaced, unit }) => {
    const items: SendItem[] = [];
    const sentBefore: SendItem[] = [];
    let privateCount = 0;
    let unplacedCount = 0;
    const offer = (item: SendItem) => {
      if (item.state === "open") items.push(item);
      else if (item.state === "sent") sentBefore.push(item);
      // Addressed and resolved notes go again once the user replies
    };

    const sendable = sendableNote(note, doc.meta?.status, unit);
    // A locked comment; its status change, if any, is still offered
    if (note?.private === true && note.text !== null) privateCount++;
    if (sendable !== null) {
      offer({ key: noteKey(doc.id), docId: doc.id, highlight: null, note: sendable, state: stateOf(sendable) });
    }
    for (const h of [...highlights].sort((a, b) => a.position.start - b.position.start)) {
      if (isPrivate(h)) privateCount++;
      else if (unplaced?.has(h.id) === true) unplacedCount++;
      else offer({ key: highlightKey(doc.id, h.id), docId: doc.id, highlight: h, note: null, state: stateOf(h) });
    }
    return items.length + sentBefore.length + privateCount + unplacedCount === 0
      ? []
      : [{ doc, source, items, sentBefore, privateCount, unplacedCount }];
  });
}

/** What's ticked when the dialog opens: every note not sent yet. */
export function defaultSelection(groups: readonly SendGroup[]): Set<string> {
  return new Set(groups.flatMap((g) => g.items.map((item) => item.key)));
}

/** How many notes the dialog would tick: the count on the Send button. */
export function unsentCount(groups: readonly SendGroup[]): number {
  return groups.reduce((n, g) => n + g.items.length, 0);
}

/** The ticked notes of one document: its highlights and (if ticked) its note. */
export interface Picked {
  group: SendGroup;
  highlights: Highlight[];
  note: DocumentNote | undefined;
}

/** The ticked notes, by document, in the dialog's order; documents with none ticked are left out. */
export function picked(groups: readonly SendGroup[], selected: ReadonlySet<string>): Picked[] {
  return groups.flatMap((group) => {
    const ticked = [...group.items, ...group.sentBefore].filter((item) => selected.has(item.key));
    if (ticked.length === 0) return [];
    const highlights = ticked
      .flatMap((item) => (item.highlight === null ? [] : [item.highlight]))
      .sort((a, b) => a.position.start - b.position.start);
    const note = ticked.find((item) => item.highlight === null)?.note ?? undefined;
    return [{ group, highlights, note }];
  });
}

/** The send to record for the ticked notes. */
export function sendDocuments(picks: readonly Picked[]): SendDocument[] {
  return picks.map(({ group, highlights, note }) => ({
    docId: group.doc.id,
    highlightIds: highlights.map((h) => h.id),
    documentNote: note !== undefined,
  }));
}

// ─── Notes left in other documents (send-other-documents.md) ─────────────────

/** The notes the Send dialog would tick in documents it wasn't opened for. */
export interface OthersToSend {
  /** Replies to the agent: on its questions, or after its answers. */
  answers: number;
  /** The user's own notes, not sent yet. */
  notes: number;
  /** The documents they're in, in the order given. */
  docs: DocumentMeta[];
}

/**
 * What the dialog opened for one document leaves out: the notes it would
 * tick in the other documents under `roots` (the folders of the agents Live
 * on the open document), or in every document when `roots` is null. An
 * empty root is the whole workspace, as an agent's location is.
 */
export function othersToSend(
  documents: readonly DocumentMeta[],
  byDoc: ReadonlyMap<string, { highlights: readonly Highlight[]; note?: DocumentNote | undefined }>,
  openId: string,
  roots: readonly string[] | null,
): OthersToSend {
  const reached = (location: string) => roots === null || roots.some((root) => root === "" || location.startsWith(`${root}/`));
  const result: OthersToSend = { answers: 0, notes: 0, docs: [] };
  for (const doc of documents) {
    if (doc.id === openId || !reached(doc.location)) continue;
    const marks = byDoc.get(doc.id);
    if (marks === undefined) continue;
    // What the dialog ticks needs no text: the marks say it
    const items = sendGroups([{ doc, source: "", highlights: marks.highlights, note: marks.note }]).flatMap((g) => g.items);
    if (items.length === 0) continue;
    result.docs.push(doc);
    for (const item of items) {
      const mark = item.highlight ?? item.note;
      const withAgent = mark?.author?.kind === "agent" || (mark?.replies ?? []).some((r) => r.author.kind === "agent");
      if (withAgent) result.answers++;
      else result.notes++;
    }
  }
  return result;
}

/** The bar's sentence: "3 answers and 1 note in 2 other documents aren't included"; null with nothing left out. */
export function othersSentence({ answers, notes, docs }: OthersToSend): string | null {
  const total = answers + notes;
  if (total === 0) return null;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const what = [answers > 0 ? count(answers, "answer") : null, notes > 0 ? count(notes, "note") : null].filter((part) => part !== null).join(" and ");
  const where = `${docs.length} other document${docs.length === 1 ? "" : "s"}`;
  return `${what} in ${where} ${total === 1 ? "isn't" : "aren't"} included`;
}

/** The documents' titles for the bar's hover: five, then "and 3 more". */
export function othersTitles(docs: readonly DocumentMeta[], shown = 5): string {
  const titles = docs.slice(0, shown).map((doc) => doc.title);
  const more = docs.length - titles.length;
  return [...titles, ...(more > 0 ? [`and ${more} more`] : [])].join("\n");
}

/** What the Send dialog's message can be about (send-message.md): a document, a folder, or the whole workspace. */
export type AboutKind = "document" | "folder" | "workspace";

export interface AboutChoice {
  kind: AboutKind;
  /** The chip's text: "marks-dropdown.md", "docs/design/", "whole workspace". */
  label: string;
  /** The document's or folder's workspace location; "" for the workspace. */
  location: string;
}

function folderOf(location: string): string {
  const slash = location.lastIndexOf("/");
  return slash < 0 ? "" : location.slice(0, slash);
}

/** The nearest folder that holds every one of `locations`; "" for the workspace. */
function commonFolder(locations: readonly string[]): string {
  let folder = folderOf(locations[0] ?? "");
  while (folder !== "" && !locations.every((location) => inFolder(location, folder))) folder = folderOf(folder);
  return folder;
}

/**
 * The chip's choices for a dialog showing `docs`, and the one it starts on.
 * This document, only for one document; the focused folder, or else the
 * nearest one holding the documents, when it's below the agent's `root`
 * (its workspace location, "" for the workspace); and the whole workspace.
 * Opened for one document, the chip starts on it; once other documents are
 * included, on their folder; from the Marks view, on the focused folder.
 */
export function aboutChoices({
  docs,
  forDocument,
  focus,
  root,
}: {
  docs: readonly DocumentMeta[];
  forDocument: boolean;
  focus: string | null;
  root: string;
}): { choices: AboutChoice[]; preferred: AboutKind } {
  const below = (folder: string) => folder !== "" && folder !== root && (root === "" || folder.startsWith(root + "/"));
  const locations = docs.map((doc) => doc.location);
  const focused = focus !== null && below(focus) && locations.every((location) => inFolder(location, focus));
  const folder = focused ? focus : commonFolder(locations);
  const one = docs.length === 1 ? docs[0] : undefined;

  const choices: AboutChoice[] = [];
  if (one !== undefined) choices.push({ kind: "document", label: one.filename, location: one.location });
  if (below(folder)) choices.push({ kind: "folder", label: `${folder}/`, location: folder });
  choices.push({ kind: "workspace", label: "whole workspace", location: "" });

  const hasFolder = choices.some((c) => c.kind === "folder");
  const preferred: AboutKind =
    forDocument && one !== undefined ? "document" : (forDocument || focused) && hasFolder ? "folder" : "workspace";
  return { choices, preferred };
}

/** The choice the chip shows: the user's, while it's offered, else the one it starts on. */
export function aboutShown(choices: readonly AboutChoice[], preferred: AboutKind, chosen: AboutKind | null): AboutChoice {
  const workspace: AboutChoice = { kind: "workspace", label: "whole workspace", location: "" };
  return choices.find((c) => c.kind === chosen) ?? choices.find((c) => c.kind === preferred) ?? workspace;
}
