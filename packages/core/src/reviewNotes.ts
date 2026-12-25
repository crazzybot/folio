/**
 * reviewNotes.ts — A document's highlights and notes as Markdown for a
 * coding agent as review feedback (docs/design/review-notes.md): copied by
 * the app, or fetched by the MCP server.
 *
 * Each quote is located in the document's source (sourceMap.ts), which gives
 * the passage's lines and the headings above it. A quote that isn't found
 * keeps its quote and note without a line.
 *
 * Formatting is stateless: nothing here changes or records the marks. No
 * Node imports: the frontend compiles this for the browser too.
 */

import { imagesOf, noteImageName } from "./markTypes";
import type { Author, DocumentNote, Highlight, NoteImage, NoteKind, Reply } from "./markTypes";
import { approvalPending, PRESETS, stepOf, UNIT_STATE_LABELS } from "./presets";
import type { FrameworkUnit } from "./presets";
import { locateInSource } from "./sourceMap";

// Quotes longer than this are shortened to their first and last QUOTE_KEEP
const QUOTE_MAX = 400;
const QUOTE_KEEP = 150;

// ─── Which notes are feedback ─────────────────────────────────────────────────

// Statuses people write as two words, read as one ("In progress" → "in-progress")
const TWO_WORD_STATUS = /^(in|on)\s+(progress|hold)\b/i;

/**
 * A status as the scanners read it: its first word, lowercased, without
 * trailing punctuation ("Accepted." → "accepted"), with "in progress" and
 * "on hold" taken as one word.
 */
export function normaliseStatus(text: string): string {
  const value = text.replace(/[*`]/g, "").trim().replace(TWO_WORD_STATUS, "$1-$2");
  return (/^\S+/.exec(value)?.[0] ?? "").replace(/[.,;:!]+$/, "").toLowerCase();
}

/** Whether a document note's requested status is already the document's status. */
export function requestDone(currentStatus: string | null | undefined, requested: string | null | undefined): boolean {
  return currentStatus != null && requested != null && normaliseStatus(requested) === currentStatus;
}

/** Whether a highlight stays out of the loop: locked, or without a note and never sent to the agent. */
export function isPrivate(h: { note: string | null; private?: boolean | undefined }): boolean {
  return h.private ?? (h.note === null || h.note.trim() === "");
}

/**
 * The part of a document's note that goes to the agent: its comment unless
 * locked, and a status change the document doesn't have yet (always
 * feedback). A thread whose latest reply is the user's goes too, even with
 * nothing else left to send: the agent gets the thread. An approval goes
 * while its unit is in the state it was approved in; without `unit` it's
 * taken to be. Null when there's nothing to send.
 */
export function sendableNote<
  T extends Pick<DocumentNote, "text" | "requestedStatus"> & {
    approval?: DocumentNote["approval"] | undefined;
    private?: boolean | undefined;
    replies?: readonly { author: Author }[] | undefined;
  },
>(note: T | undefined, status: string | null | undefined, unit?: Pick<FrameworkUnit, "state">): T | null {
  if (note === undefined) return null;
  const approving = note.approval !== undefined && (unit === undefined || approvalPending(note.approval, unit));
  const text = note.private === true ? null : note.text;
  const requestedStatus = requestDone(status, note.requestedStatus) ? null : note.requestedStatus;
  const userReplied = note.private !== true && note.replies?.[note.replies.length - 1]?.author.kind === "user";
  // An approval goes whatever the comment's privacy, as a status change does
  return text === null && requestedStatus === null && !approving && !userReplied
    ? null
    : { ...note, text, requestedStatus };
}

/**
 * The agent that answered a sent note without addressing it ("Claude Code"):
 * its reply is the thread's latest, or it wrote the note and nobody has
 * replied, so the note waits on the user, not the agent. Null otherwise.
 */
export function answeredBy(note: {
  state?: string | undefined;
  author?: Author | undefined;
  replies?: readonly { author: Author }[] | undefined;
}): string | null {
  const last = note.replies?.[note.replies.length - 1]?.author ?? note.author;
  return note.state === "sent" && last?.kind === "agent" ? last.name : null;
}

// ─── Formatting ───────────────────────────────────────────────────────────────

/** A highlight as formatted: the app's and the store's both fit. */
export type ReviewHighlight = Pick<Highlight, "id" | "note" | "quote" | "position"> & {
  author?: Author | undefined;
  kind?: NoteKind | undefined;
  options?: readonly string[] | undefined;
  replies?: readonly Reply[] | undefined;
  section?: readonly { text: string }[] | undefined;
  images?: readonly NoteImage[] | undefined;
};

/** A document's note as formatted. */
export type ReviewDocumentNote = Pick<DocumentNote, "text" | "requestedStatus"> & {
  replies?: readonly Reply[] | undefined;
  approval?: DocumentNote["approval"] | undefined;
  images?: readonly NoteImage[] | undefined;
};

/**
 * What a message from the Send dialog is about (send-message.md): a document
 * or a folder, by the path the agent is given (a folder's ends with its
 * separator). None: the agent's whole root.
 */
export interface MessageAbout {
  kind: "document" | "folder";
  path: string;
}

/** A message from the user, with what it's about. */
export interface UserMessage {
  text: string;
  about?: MessageAbout | undefined;
  /**
   * The id the agent answers it by (request-answers.md), its first 8 hex
   * digits; absent when the app keeps no answers.
   */
  id?: string | undefined;
  /** The short id of the request it answers: the user's answer to the agent's question. */
  inReplyTo?: string | undefined;
  images?: readonly NoteImage[] | undefined;
}

/**
 * A message's first line as the agent reads it: "Message from the user
 * (message 1a2b3c4d), about docs/x.md: …".
 */
export function messageLead(about: MessageAbout | undefined, id?: string, inReplyTo?: string): string {
  const named = id === undefined ? "" : ` (message ${id})`;
  const answering = inReplyTo === undefined ? "" : `, answering message ${inReplyTo}`;
  if (about === undefined) return `Message from the user${named}${answering}: `;
  return about.kind === "document"
    ? `Message from the user${named}${answering}, about ${about.path}: `
    : `Message from the user${named}${answering}, about the documents in ${about.path}: `;
}

/** One document's notes to copy. */
export interface ReviewDocument {
  docId: string;
  /** The path the agent is given: absolute in the desktop app, workspace-relative in the browser. */
  path: string;
  /** The file name, for the opening line. */
  name: string;
  /** The document's Markdown source. */
  source: string;
  highlights: readonly ReviewHighlight[];
  /** Highlights known not to be in the current text (the open document's); left out. */
  unplaced?: ReadonlySet<string>;
  /** The note on the document as a whole (document-notes.md): copied before its highlights. */
  note?: ReviewDocumentNote | undefined;
  /** The document's status now (meta.status), and the line it's written on (meta.statusLine). */
  status?: string | null | undefined;
  statusLine?: number | null | undefined;
  /**
   * The spec-kit feature or OpenSpec change it's the main document of
   * (presets.ts): an approval on its note asks for the framework's next
   * step (framework-presets.md §5).
   */
  unit?: Pick<FrameworkUnit, "preset" | "location" | "state"> | undefined;
}

/** A note in the copied text. */
export interface ReviewNote {
  docId: string;
  highlightId: string;
  /** The text lines it fills, 0-based, end exclusive. */
  lines: { start: number; end: number };
  /** Found in the source: it has a line and section. */
  located: boolean;
}

/** A screenshot named in the text, "Image 2" (note-screenshots.md §4). */
export interface ReviewImage {
  /** Its number on its note, reply or message, as the user sees it there. */
  n: number;
  image: NoteImage;
  /** What it's on, for its line before the image itself: "note 1a2b3c4d". */
  on: string;
  /** Added since the agent's last reply there: it hasn't seen it. */
  fresh: boolean;
}

export interface ReviewNotes {
  text: string;
  /** The screenshots, in the order of the text. */
  images: ReviewImage[];
  notes: ReviewNote[];
  /** Notes copied without a line number (not found in the source). */
  withoutLine: number;
  /** Highlights left out because they're no longer in the document. */
  leftOut: number;
  /** Notes on documents as a whole copied (a comment, or a status change still to make). */
  documentNotes: number;
  /** Status changes asked for that the documents already have: left out. */
  requestsDone: number;
}

/** "file.md", or "3 documents": what {documents} in the opening line stands for. */
function documentsLabel(documents: readonly Pick<ReviewDocument, "name">[]): string {
  return documents.length === 1 ? (documents[0]?.name ?? "the document") : `${documents.length} documents`;
}

/**
 * The default opening line. `withNotes`: some document has a note on it as
 * a whole, copied first; `withQuotes`: some highlight is copied.
 */
export function defaultIntro(
  documents: readonly Pick<ReviewDocument, "name">[],
  { withNotes = false, withQuotes = true }: { withNotes?: boolean; withQuotes?: boolean } = {},
): string {
  const one = documents.length === 1;
  const on = `Review notes on ${one ? (documents[0]?.name ?? "the document") : `${documents.length} documents`}.`;
  const revise = one ? "Please revise the document" : "Please revise the documents";
  if (!withQuotes) return `${on} ${revise} as described below.`;
  const quotes = one ? "each quote from the document" : "each quote from it";
  if (withNotes) {
    const first = one ? "My overall comment comes first" : "Each document's overall comment comes first";
    return `${on} ${first}, then ${quotes} followed by my comment. ${revise} to address them.`;
  }
  return one
    ? `${on} Each quote is from the document, followed by my comment. ${revise} to address them.`
    : `${on} Each quote is from its document, followed by my comment. ${revise} to address them.`;
}

/** `text` as inline code, with enough backticks around it for the ones inside. */
function code(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return longest === 0 ? `${fence}${text}${fence}` : `${fence} ${text} ${fence}`;
}

// Front matter at the start of a source (as the scanners find it)
const FRONT_MATTER = /^\uFEFF?---[ \t]*\r?\n/;

/**
 * The status change a document's note asks for, as an instruction naming
 * where the status is written; null when there's none or it's already made.
 * It says the change is the user's own decision, in their word: projects
 * often leave approving a document to a person, and an agent that reads the
 * request as its own idea declines it, or writes a synonym.
 */
export function statusRequest(doc: Pick<ReviewDocument, "note" | "status" | "statusLine" | "source">): string | null {
  const wanted = doc.note?.requestedStatus?.trim();
  if (wanted == null || wanted === "" || requestDone(doc.status, wanted)) return null;
  const decided = `Status: I've decided on "${wanted}"`;
  const status = doc.status ?? null;
  if (status === null) {
    return FRONT_MATTER.test(doc.source)
      ? `${decided}: add ${code(`status: ${wanted}`)} to its front matter.`
      : `${decided}: add a ${code(`Status: ${wanted}`)} line under its title.`;
  }
  const line = doc.statusLine == null ? undefined : doc.source.split(/\r\n|\r|\n/)[doc.statusLine - 1]?.trim();
  return line === undefined || line === ""
    ? `${decided}: change it to that word. It is "${status}" now.`
    : `${decided}: change it to that word. It is "${status}" now, on line ${doc.statusLine}: ${code(line)}.`;
}

/**
 * The approval on a unit's main document's note (framework-presets.md §5),
 * as the framework's next step; null without one, or once the unit's state
 * has moved on from the one it was approved in. The status line stays: the
 * unit's state comes from its files.
 */
export function approvalRequest(doc: Pick<ReviewDocument, "note" | "unit">): string | null {
  const approval = doc.note?.approval;
  const unit = doc.unit;
  if (approval === undefined || unit === undefined || !approvalPending(approval, unit)) return null;
  const next = stepOf(approval);
  const name = PRESETS[unit.preset].name;
  const kind = unit.preset === "spec-kit" ? "feature" : "change";
  // The step by name and id; the skills say which command runs it
  return (
    `Approve: I've approved the ${name} ${kind} ${unit.location} (${UNIT_STATE_LABELS[approval.state].toLowerCase()}). ` +
    `Go ahead with its next step: ${next.step} (step \`${next.id}\`). Don't change its status line.`
  );
}

/** Who wrote a reply, as the agent is told. */
function byline(author: Author): string {
  switch (author.kind) {
    case "user":
      return "My reply";
    case "agent":
      return `Reply from ${author.name}`;
    case "github":
      return `Reply from @${author.login}`;
  }
}

/**
 * A thread's replies, each "Reply from Claude Code: …", indented by
 * `indent`. The user's answer to a decision says the option it picked ("My
 * choice: 2. SQLite"), then their comment, if it isn't just the option.
 */
function replyLines(note: Offering, indent: string, shots: Shots): string[] {
  const offered = optionsBefore(note);
  return (note.replies ?? []).flatMap((reply, i) => {
    const option = reply.choice === undefined ? undefined : offered[i]?.[reply.choice];
    const text = option !== undefined && reply.text.trim() === option ? "" : reply.text.trim();
    const [first = "", ...rest] = text.split(/\r?\n/);
    const indented = rest.map((line) => (line.trim() === "" ? "" : `${indent}${line}`));
    // An agent's reply that asks the user to pick: its options numbered, as a decision's
    const asked = reply.author.kind === "agent" && reply.options !== undefined ? ["", ...reply.options.map((o, n) => `${indent}${n + 1}. ${o}`)] : [];
    const images = shots(reply, indent, !(note.replies ?? []).slice(i + 1).some((r) => r.author.kind === "agent"));
    if (option === undefined || reply.choice === undefined) return ["", `${indent}${byline(reply.author)}: ${first}`, ...indented, ...asked, ...images];
    const picked = `${indent}My choice: ${reply.choice + 1}. ${option}`;
    return text === "" ? ["", picked, ...images] : ["", picked, `${indent}${first}`, ...indented, ...images];
  });
}

/** A note as the options it offers are read: an agent's decision, or a thread whose agent replies offer some. */
type Offering = {
  author?: Author | undefined;
  kind?: NoteKind | undefined;
  options?: readonly string[] | undefined;
  replies?: readonly Reply[] | undefined;
};

/** The options a note itself offers: an agent's decision's. */
function noteOptions(note: Offering): readonly string[] | undefined {
  return note.kind === "decision" && note.author?.kind === "agent" ? note.options : undefined;
}

/**
 * For each reply, the options it can pick from: those of the agent's latest
 * message before it, the decision note or an agent's reply that offers some.
 */
export function optionsBefore(note: Offering): (readonly string[] | undefined)[] {
  let offered = noteOptions(note);
  return (note.replies ?? []).map((reply) => {
    const before = offered;
    if (reply.author.kind === "agent") offered = reply.options;
    return before;
  });
}

/**
 * The options open to the user now: the agent's latest message offers
 * them (the decision note, or its reply). Undefined once the agent has
 * spoken since without offering any.
 */
export function openOptions(note: Offering): readonly string[] | undefined {
  const replies = note.replies ?? [];
  const agent = [...replies].reverse().find((r) => r.author.kind === "agent");
  return agent === undefined ? noteOptions(note) : agent.options;
}

/**
 * Whether the agent's latest message asks the user something
 * (agent-questions.md): its own question or decision while it hasn't
 * replied, else its latest reply, with options or `kind: "question"`. The
 * agent says so; the words aren't read.
 */
export function agentAsks(note: Offering): boolean {
  const replies = note.replies ?? [];
  const agent = [...replies].reverse().find((r) => r.author.kind === "agent");
  if (agent !== undefined) return agent.options !== undefined || agent.kind === "question";
  return note.author?.kind === "agent" && (note.kind === "question" || note.kind === "decision");
}

/** The option the user has picked from the open options: their latest reply since the agent offered them that picks one. */
export function pickedOption(note: Offering): number | undefined {
  if (openOptions(note) === undefined) return undefined;
  for (const reply of [...(note.replies ?? [])].reverse()) {
    if (reply.author.kind === "agent") return undefined;
    if (reply.choice !== undefined) return reply.choice;
  }
  return undefined;
}

const KIND_LABELS: Record<NoteKind, string> = { question: "Question", decision: "Decision", comment: "Comment" };

/**
 * A highlight's note, indented: the user's comment, or "(no comment)". An
 * agent's note says it's the agent's ("Question from Claude Code: …"), with
 * a decision's options numbered; the user's pick is in their reply.
 */
function noteLines(h: ReviewHighlight, indent: string): string[] {
  const text = h.note?.trim() ? h.note.trim() : "(no comment)";
  const [first = "", ...rest] = text.split(/\r?\n/);
  const lines = h.kind !== undefined && h.author?.kind === "agent" ? [`${KIND_LABELS[h.kind]} from ${h.author.name}: ${first}`, ...rest] : [first, ...rest];
  const out = lines.map((line) => (line.trim() === "" ? "" : `${indent}${line}`));
  if (h.kind === "decision" && h.options !== undefined) out.push("", ...h.options.map((option, i) => `${indent}${i + 1}. ${option}`));
  return out;
}

/** The lines naming the screenshots of a note, reply or message; `fresh`: the agent hasn't seen them. */
type Shots = (mark: { images?: readonly NoteImage[] | undefined }, indent: string, fresh: boolean) => string[];

/** `name` in `folder`, with the folder's own separator. */
function inFolder(folder: string, name: string): string {
  const sep = folder.includes("\\") ? "\\" : "/";
  return folder.endsWith(sep) ? folder + name : folder + sep + name;
}

/** The id the agent is given for a note: its first 8 hex digits, as `folio_reply` takes it. */
export function shortNoteId(highlightId: string): string {
  return highlightId.slice(0, 8);
}

/** A quote over QUOTE_MAX characters, shortened to its first and last QUOTE_KEEP. */
function shorten(quote: string): string {
  const text = quote.trim();
  if (text.length <= QUOTE_MAX) return text;
  return `${text.slice(0, QUOTE_KEEP).trimEnd()} … ${text.slice(-QUOTE_KEEP).trimStart()}`;
}

/**
 * The documents' highlights as numbered review notes, in document order and
 * numbered across documents: the location (`path:line · Section › Sub`), the
 * quote and the note, or "(no comment)". Several documents get a `## path`
 * heading each. `intro`: the opening line, with {documents} replaced by the
 * file name or "3 documents"; undefined for the default, null for none.
 * The replies so far follow each note, so a note answered back and forth
 * reaches the agent as the whole thread. `noteIds`: for an agent that
 * answers in Folio, each note's id on its location line. `message`: the
 * user's message from the Send dialog (send-message.md), first, since it
 * frames the notes; with no notes, it goes alone, without the opening line.
 * Several messages (taken in one wait) each get their own line, with what
 * each is about. `imagesFolder`: where the screenshots are kept
 * (~/.folio/images, absolute), for the path on each one's line.
 */
export function formatReviewNotes(
  documents: readonly ReviewDocument[],
  intro?: string | null,
  {
    noteIds = false,
    message,
    imagesFolder = "~/.folio/images",
  }: { noteIds?: boolean; message?: string | UserMessage | readonly UserMessage[] | undefined; imagesFolder?: string | undefined } = {},
): ReviewNotes {
  const out: string[] = [];
  const images: ReviewImage[] = [];
  const shotsOn =
    (on: string): Shots =>
    (mark, indent, fresh) => {
      const lines = imagesOf(mark).map((image, i) => {
        // As its thumbnail says, so "Image 2" in the user's words is this one
        const n = i + 1;
        images.push({ n, image, on, fresh });
        return `${indent}Image ${n}: ${inFolder(imagesFolder, noteImageName(image))}`;
      });
      return lines.length === 0 ? [] : ["", ...lines];
    };
  const messages = (typeof message === "string" ? [{ text: message }] : message === undefined ? [] : "text" in message ? [message] : message)
    .map((m) => ({ ...m, text: m.text.trim() }))
    .filter((m) => m.text !== "");
  const said = messages.length > 0;
  for (const m of messages) {
    const [first = "", ...rest] = m.text.split(/\r?\n/);
    out.push(`${messageLead(m.about, m.id, m.inReplyTo)}${first}`, ...rest, ...shotsOn(m.id === undefined ? "the user's message" : `message ${m.id}`)(m, "", true), "");
  }
  const notes: ReviewNote[] = [];
  let withoutLine = 0;
  let leftOut = 0;
  let requestsDone = 0;
  let n = 0;

  // What each document has to copy: its note's status change and comment, then its highlights
  const parts = documents.flatMap((doc) => {
    const highlights = [...doc.highlights]
      .filter((h) => {
        const gone = doc.unplaced?.has(h.id) ?? false;
        if (gone) leftOut++;
        return !gone;
      })
      .sort((a, b) => a.position.start - b.position.start);
    const request = statusRequest(doc);
    if (request === null && requestDone(doc.status, doc.note?.requestedStatus)) requestsDone++;
    const approval = approvalRequest(doc);
    if (approval === null && doc.note?.approval !== undefined) requestsDone++;
    const comment = doc.note?.text?.trim() || null;
    // A thread goes even without a comment: the user's reply after a status change that's made
    const thread = (doc.note?.replies?.length ?? 0) > 0;
    const noted = approval !== null || request !== null || comment !== null || thread;
    return highlights.length === 0 && !noted ? [] : [{ doc, highlights, approval, request, comment, noted }];
  });
  const copied = parts.length > 0 ? parts.map((part) => part.doc) : documents;
  const documentNotes = parts.filter((part) => part.noted).length;

  const opening =
    intro === undefined
      ? defaultIntro(copied, { withNotes: documentNotes > 0, withQuotes: parts.some((part) => part.highlights.length > 0) })
      : (intro?.replace(/\{documents\}/g, documentsLabel(copied)) ?? null);
  // A message alone: nothing to revise, so no opening line
  if (opening !== null && opening.trim() !== "" && (parts.length > 0 || !said)) out.push(opening.trim(), "");

  for (const { doc, highlights, approval, request, comment, noted } of parts) {
    if (documents.length > 1) out.push(`## ${doc.path}`, "");
    // One document: the opening line names only the file, so its note says which one
    else if (noted) out.push(`Document: ${doc.path}`);
    if (approval !== null) out.push(approval, "");
    if (request !== null) out.push(request, "");
    const shots = shotsOn(`the note on ${doc.name}`);
    const answered = (thread: { replies?: readonly Reply[] | undefined } | undefined) => (thread?.replies ?? []).some((reply) => reply.author.kind === "agent");
    // Numbered in the order they're read: the comment's before its replies'
    const commentShots = comment === null || doc.note === undefined ? [] : shots(doc.note, "", !answered(doc.note));
    const replies = replyLines({ replies: doc.note?.replies }, "", shots);
    if (comment !== null) {
      const [first = "", ...rest] = comment.split(/\r?\n/);
      out.push(`Overall: ${first}`, ...rest, ...commentShots, ...replies, "");
    } else if (replies.length > 0) {
      // No comment to follow: the thread starts on the next line
      out.push(...replies.slice(1), "");
    }

    for (const h of highlights) {
      n++;
      const marker = `${n}. `;
      const indent = " ".repeat(marker.length);
      const where = locateInSource(doc.source, h);
      if (where === null) withoutLine++;
      const start = out.length;

      const lines =
        where === null
          ? ""
          : where.endLine > where.startLine
            ? `:${where.startLine}-${where.endLine}`
            : `:${where.startLine}`;
      // Not in the source: the section the passage was in, as the viewer last found it
      const kept = h.section?.map((heading) => heading.text) ?? [];
      const section =
        where !== null
          ? where.section.length > 0
            ? ` · ${where.section.join(" › ")}`
            : ""
          : kept.length > 0
            ? ` · ${kept.join(" › ")} (passage not found)`
            : "";
      const id = noteIds ? ` · note ${shortNoteId(h.id)}` : "";
      out.push(`${marker}${doc.path}${lines}${section}${id}`);
      for (const line of shorten(h.quote.exact).split(/\r?\n/)) {
        out.push(line.trim() === "" ? `${indent}>` : `${indent}> ${line}`);
      }
      out.push("");
      out.push(...noteLines(h, indent));
      if (h.author?.kind === "github") out.push(`${indent}— @${h.author.login}`);
      const noteShots = shotsOn(`note ${shortNoteId(h.id)}`);
      out.push(...noteShots(h, indent, !answered(h)));
      out.push(...replyLines(h, indent, noteShots));

      notes.push({ docId: doc.docId, highlightId: h.id, lines: { start, end: out.length }, located: where !== null });
      out.push("");
    }
  }
  // No trailing blank line
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return { text: out.join("\n"), images, notes, withoutLine, leftOut, documentNotes, requestsDone };
}

/**
 * The path to give the agent: absolute in the desktop app (the workspace
 * isn't always the repository the agent runs in, so a relative path could be
 * wrong), the workspace-relative location in the browser.
 */
export function reviewPath(location: string, workspacePath: string | null | undefined, platform?: string): string {
  if (!workspacePath) return location;
  const windows = platform === "win32";
  const sep = windows ? "\\" : "/";
  const root = workspacePath.replace(/[\\/]+$/, "");
  return root + sep + (windows ? location.replace(/\//g, "\\") : location);
}
