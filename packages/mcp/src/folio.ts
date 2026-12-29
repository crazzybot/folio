/**
 * folio.ts — What the MCP tools do, without MCP: list the documents under the
 * root, hand an agent their review notes (recording a round), and keep its
 * replies. See docs/design/agent-integration.md.
 *
 * Folio never writes to documents, and neither does this: the agent edits
 * them with its own tools. Only marks in the data folder change.
 */

import { randomBytes } from "node:crypto";
import { rmSync, watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { agentsFolder, dropMessages, messagesFor, presenceFile, readPresence, stopFile, stopRequested, writePresence } from "../../core/src/agents";
import type { StopReason } from "../../core/src/agents";
import { filesOnOtherBranches } from "../../core/src/git";
import { answerRequest, findRequest, markTaken, setProgress, shortRequestId } from "../../core/src/requests";
import { PROGRESS_MAX } from "../../core/src/requestTypes";
import type { RequestRecord } from "../../core/src/requestTypes";
import { listMarks, MarkError, MarksStore, newRoundId, realPath } from "../../core/src/marks";
import { noteImageName } from "../../core/src/markTypes";
import type { AgentNoteRequest, DocumentMarks, DocumentNote, Highlight, NoteState, Round } from "../../core/src/marks";
import { frameworkUnits, unitWithMain } from "../../core/src/presets";
import type { FrameworkUnit } from "../../core/src/presets";
import { answeredBy, formatReviewNotes, isPrivate, reviewPath, sendableNote, shortNoteId } from "../../core/src/reviewNotes";
import type { MessageAbout, ReviewDocument, ReviewImage } from "../../core/src/reviewNotes";
import { scanWorkspace } from "../../core/src/scanner";
import { findPassage } from "../../core/src/sourceMap";
import type { DocumentMeta, ScanOptions } from "../../core/src/scanner";
import { frameworksSetting, maxDepthSetting, readSharedSettings, reviewIntroSetting, skipDirsSetting } from "../../core/src/settings";

// Paths differ only by case on these platforms' default file systems
const CASE_INSENSITIVE = process.platform === "darwin" || process.platform === "win32";
const MARKDOWN = /\.(md|markdown)$/i;
// While waiting for notes: check again this often without a change seen, and
// this long after the last change to the marks folder
const RECHECK_MS = 10_000;
const SETTLE_MS = 300;
// A background wait renews its presence this often
const RENEW_MS = 60_000;

// A document only on another git branch keeps its marks where they are, as
// in the desktop app: not moved to a namesake with the same content
const MARKS_OPTIONS = { onOtherBranches: filesOnOtherBranches };

/** A refusal the agent is told about: a bad path or note id. */
export class FolioError extends Error {}

export interface FolioOptions {
  /** The folder the agent works in; documents outside it are refused. */
  root: string;
  /** Where marks live: ~/.folio by default. */
  dataDir: string;
  /** The app's settings, read again on each call; defaults to its settings.json. */
  settings?: () => Record<string, unknown>;
  /** Watch the root to keep the scan cached (off in tests). */
  watch?: boolean;
  /**
   * The session whose presence this keeps: the MCP server's process id.
   * Default: this process. `folio-mcp wait` passes its server's
   * (background-wait.md).
   */
  session?: number;
  /**
   * Where the agent runs, for the app's presence file. Default: this
   * process's environment, as it is at each wait. The Folio server runs a session's Folio, and
   * passes the environment its MCP process sent (serve/sessions.ts).
   */
  agentEnv?: AgentEnv;
}

/** What the app learns of where an agent runs, from its MCP process's environment. */
export interface AgentEnv {
  /** Set by Folio's agent panel for the agent it starts, which passes it on to us. */
  panelSession?: string | undefined;
  /** Where the agent runs, for the app to tell apart sessions in one folder. */
  entrypoint?: string | undefined;
  terminal?: string | undefined;
}

/** This process's AgentEnv. */
export function agentEnv(env: NodeJS.ProcessEnv = process.env): AgentEnv {
  const value = (name: string) => {
    const v = env[name];
    return v === undefined || v === "" ? undefined : v;
  };
  return { panelSession: value("FOLIO_AGENT_SESSION"), entrypoint: value("CLAUDE_CODE_ENTRYPOINT"), terminal: value("TERM_PROGRAM") };
}

/** A document as `folio_list_documents` returns it. */
export interface ListedDocument {
  path: string;
  title: string;
  status: string | null;
  tags: string[];
  /** Notes for the agent not yet addressed: unsent and sent. */
  openNotes: number;
}

export interface ListFilter {
  folder?: string | undefined;
  status?: string | undefined;
  tag?: string | undefined;
  withOpenNotes?: boolean | undefined;
}

export interface NotesRequest {
  paths?: string[] | undefined;
  includeSent?: boolean | undefined;
  includeAddressed?: boolean | undefined;
}

export interface WaitRequest {
  /** Only notes sent after this time (ISO 8601); default: from now. */
  since?: string | undefined;
  timeoutMs: number;
  signal?: AbortSignal | undefined;
}

export interface SendWaitRequest {
  /** Notes sent after this time (ISO 8601). */
  since: string;
  timeoutMs: number;
  signal?: AbortSignal | undefined;
  /** Whether the session's server still runs: when it doesn't, nothing would fetch the notes. */
  alive?: (() => boolean) | undefined;
}

/** A screenshot shown to the agent as an image, besides its path in the text. */
export interface ShownImage {
  /** "Image 2, note 1a2b3c4d: 3f2a….png": its number, what it's on, and its file, as a note and its replies each count from 1. */
  label: string;
  sha1: string;
  type: "png" | "jpg";
}

// Claude Code limits a tool's result to 25,000 tokens by default, images
// included, and one of 2000 × 1500 px takes about 3,900. The others have
// their path in the text
const MAX_SHOWN = 5;

/** The images to show with a round: the latest the user added, those the agent hasn't seen. */
function shownImages(images: readonly ReviewImage[]): { images?: ShownImage[] } {
  const shown = images.filter((i) => i.fresh).slice(0, MAX_SHOWN);
  return shown.length === 0 ? {} : { images: shown.map(({ n, on, image }) => ({ label: `Image ${n}, ${on}: ${noteImageName(image)}`, sha1: image.sha1, type: image.type })) };
}

/** Notes the user sent, and the time to wait for the next ones after. */
export interface SentNotes {
  text: string;
  /** The screenshots the agent hasn't seen, to show it with the text (note-screenshots.md §4). */
  images?: ShownImage[];
  notes: number;
  documents: number;
  since: string;
  /** The user's message from the Send dialog, also first in `text` (send-message.md). */
  message?: string;
  /** What the latest message is about, when it names a document or folder. */
  about?: MessageAbout;
  /** The short ids of the messages the agent answers with folio_reply (request-answers.md): only those the app keeps. */
  requests?: string[];
}

export interface ReplyRequest {
  noteId?: string | undefined;
  /** Instead of noteId: the user's message from Folio being answered (request-answers.md). */
  messageId?: string | undefined;
  path?: string | undefined;
  text: string;
  addressed?: boolean | undefined;
  /** The text that replaced the note's quote, from the file as it is now (placing-notes.md). */
  passage?: string | undefined;
  /** 2 to 4 options for the user to pick from: a question asked as a decision. */
  options?: string[] | undefined;
  /** question: the reply asks something, to answer in words (agent-questions.md). */
  kind?: "question" | undefined;
}

export interface ProgressRequest {
  messageId: string;
  text: string;
}

export interface AddNotesRequest {
  path: string;
  notes: AgentNoteRequest[];
}

/**
 * What the MCP tools need of a session (server.ts): a Folio in this
 * process, or the one the Folio server runs for it (remote.ts).
 */
export interface FolioSession {
  readonly root: string;
  readonly dataDir: string;
  /** The MCP process's id: the session's presence is named by it. */
  readonly session: number;
  listDocuments(filter?: ListFilter): Promise<ListedDocument[]>;
  reviewNotes(request: NotesRequest, client: string): Promise<ReviewNotes | null>;
  waitForReview(request: WaitRequest, client: string): Promise<SentNotes | StopReason | null>;
  reply(request: ReplyRequest, client: string): Promise<string>;
  progress(request: ProgressRequest, client: string): Promise<string>;
  addNotes(request: AddNotesRequest, client: string): Promise<string>;
}

/** Review notes as `folio_get_review_notes` gives them. */
export interface ReviewNotes {
  text: string;
  images?: ShownImage[];
  notes: number;
  documents: number;
}

export class Folio implements FolioSession {
  readonly root: string;
  readonly dataDir: string;
  /** The session's process id: its presence and stop files are named by it. */
  readonly session: number;
  private readonly store: MarksStore;
  /** Rounds this session's waits have given the agent, by `delivery`. */
  private readonly delivered = new Set<string>();
  private readonly settings: () => Record<string, unknown>;
  private readonly watching: boolean;
  private readonly env: AgentEnv | null;
  private scan: { key: string; documents: Promise<DocumentMeta[]> } | null = null;
  private watcher: FSWatcher | null = null;

  constructor(options: FolioOptions) {
    this.root = realPath(options.root);
    this.store = new MarksStore(options.dataDir);
    this.dataDir = options.dataDir;
    this.settings = options.settings ?? (() => readSharedSettings(this.dataDir) ?? {});
    this.watching = options.watch ?? true;
    this.session = options.session ?? process.pid;
    this.env = options.agentEnv ?? null;
  }

  close(): void {
    this.watcher?.close();
    this.watcher = null;
  }

  // ── Documents ────────────────────────────────────────────────────────────

  private scanOptions(): ScanOptions {
    const settings = this.settings();
    return {
      skipDirs: new Set(skipDirsSetting(settings["skipDirs"])),
      maxDepth: maxDepthSetting(settings["maxDepth"]),
      frameworks: frameworksSetting(settings["frameworks"]),
    };
  }

  /**
   * The documents under the root. The scan is kept until a Markdown file or
   * folder under the root changes (or the scan settings do), so only the
   * first call in a session pays for it.
   */
  private documents(): Promise<DocumentMeta[]> {
    const options = this.scanOptions();
    const key = JSON.stringify([[...(options.skipDirs ?? [])], options.maxDepth, options.frameworks]);
    if (this.scan === null || this.scan.key !== key || !this.watching) {
      this.startWatching();
      this.scan = { key, documents: scanWorkspace(this.root, options) };
    }
    return this.scan.documents;
  }

  private startWatching(): void {
    if (!this.watching || this.watcher !== null) return;
    try {
      this.watcher = watch(this.root, { recursive: true }, (_event, name) => {
        // A folder rename has no extension; anything else that isn't Markdown can't change the list
        if (name === null || MARKDOWN.test(name) || path.extname(name) === "") this.scan = null;
      });
      this.watcher.on("error", () => this.stopWatching());
      this.watcher.unref();
    } catch {
      // No recursive watching here: scan on every call
      this.stopWatching();
    }
  }

  private stopWatching(): void {
    this.close();
    this.scan = null;
  }

  /** The workspace-relative location of `p` (absolute, or relative to the root), refused outside the root. */
  location(p: string): string {
    const full = realPath(path.resolve(this.root, p));
    const fold = (s: string) => (CASE_INSENSITIVE ? s.toLowerCase() : s);
    const relative = path.relative(fold(this.root), fold(full));
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new FolioError(`${p} is outside ${this.root}, the folder Folio was started in`);
    }
    // In the file's own case: the folded one only tells whether it's inside
    return full.slice(full.length - relative.length).split(path.sep).join("/");
  }

  /** The absolute path the agent is given for a location. */
  private absolute(location: string): string {
    return reviewPath(location, this.root, process.platform);
  }

  async listDocuments(filter: ListFilter = {}): Promise<ListedDocument[]> {
    const documents = await this.documents();
    const folder = filter.folder === undefined ? null : this.location(filter.folder);
    const inFolder = (location: string) => folder === null || folder === "" || location.startsWith(`${folder}/`);
    const status = filter.status?.trim().toLowerCase();
    const tag = filter.tag?.trim().toLowerCase().replace(/^#/, "");
    const shown = documents.filter(
      (doc) =>
        inFolder(doc.location) &&
        (status === undefined || doc.meta?.status === status) &&
        (tag === undefined || (doc.meta?.tags ?? []).includes(tag)),
    );
    const { documents: marked } = await listMarks(this.store, this.root, shown, MARKS_OPTIONS);
    const open = new Map(marked.map((m) => [m.docId, waiting(m, shown.find((d) => d.id === m.docId)?.meta?.status)]));
    return shown
      .map((doc) => ({
        path: this.absolute(doc.location),
        title: doc.title,
        status: doc.meta?.status ?? null,
        tags: doc.meta?.tags ?? [],
        openNotes: open.get(doc.id) ?? 0,
      }))
      .filter((doc) => filter.withOpenNotes !== true || doc.openNotes > 0);
  }

  // ── Review notes ─────────────────────────────────────────────────────────

  /**
   * The review notes for `paths` (default: every document under the root
   * with notes to send), as Copy review notes words them, with each note's
   * id and replies. Unsent notes become sent, and a round is recorded for
   * each document. Null when there's nothing to send.
   */
  async reviewNotes(request: NotesRequest, client: string): Promise<ReviewNotes | null> {
    const all = await this.documents();
    let documents = all;
    if (request.paths !== undefined && request.paths.length > 0) {
      const wanted = new Set(request.paths.map((p) => key(this.location(p))));
      documents = all.filter((doc) => wanted.has(key(doc.location)));
      const found = new Set(documents.map((doc) => key(doc.location)));
      const missing = request.paths.filter((p) => !found.has(key(this.location(p))));
      if (missing.length > 0) throw new FolioError(`Not a Markdown document Folio lists: ${missing.join(", ")}`);
    }

    const sendable = new Set<NoteState>(["open"]);
    if (request.includeSent === true) sendable.add("sent");
    if (request.includeAddressed === true) sendable.add("addressed");

    const { documents: marked } = await listMarks(this.store, this.root, documents, MARKS_OPTIONS);
    const picked: { review: ReviewDocument; highlightIds: string[]; documentNote: boolean }[] = [];
    for (const marks of marked) {
      const doc = documents.find((d) => d.id === marks.docId);
      if (doc === undefined) continue;
      const status = doc.meta?.status ?? null;
      const highlights = marks.highlights.filter((h) => !isPrivate(h) && sendable.has(h.state ?? "open"));
      const sendableDocNote = sendableNote(marks.note, status, await this.unitOf(doc));
      const note = sendableDocNote !== null && sendable.has(sendableDocNote.state ?? "open") ? sendableDocNote : undefined;
      if (highlights.length === 0 && note === undefined) continue;
      picked.push({
        review: await this.reviewDocument(doc, highlights, note),
        highlightIds: highlights.map((h) => h.id),
        documentNote: note !== undefined,
      });
    }
    if (picked.length === 0) return null;

    const formatted = formatReviewNotes(
      picked.map((p) => p.review),
      reviewIntroSetting(this.settings()),
      { noteIds: true, imagesFolder: this.store.images.folder },
    );
    const roundId = newRoundId();
    for (const p of picked) {
      await this.store.send(p.review.path, {
        roundId,
        highlightIds: p.highlightIds,
        documentNote: p.documentNote,
        via: "mcp",
        client,
      });
    }
    return { text: formatted.text, ...shownImages(formatted.images), notes: formatted.notes.length + formatted.documentNotes, documents: picked.length };
  }

  /** The spec-kit feature or OpenSpec change whose main document `doc` is, if it's one. */
  private async unitOf(doc: DocumentMeta): Promise<FrameworkUnit | undefined> {
    return doc.framework?.unit === undefined ? undefined : unitWithMain(doc, frameworkUnits(await this.documents()));
  }

  private async reviewDocument(doc: DocumentMeta, highlights: Highlight[], note: DocumentNote | undefined): Promise<ReviewDocument> {
    const source = await readFile(path.join(this.root, ...doc.location.split("/")), "utf8");
    // A spec-kit feature's or OpenSpec change's main document: an approval asks for its next step
    const unit = await this.unitOf(doc);
    return {
      ...(unit === undefined ? {} : { unit }),
      docId: doc.id,
      path: this.absolute(doc.location),
      name: doc.filename,
      source,
      highlights,
      note,
      status: doc.meta?.status ?? null,
      statusLine: doc.meta?.statusLine ?? null,
    };
  }

  // ── Waiting for the user's notes ─────────────────────────────────────────

  /**
   * Wait until the user sends notes on documents under the root after
   * `since` (default: now), then give them as `reviewNotes` does. Sending is
   * Send in the app's Send dialog, offered while this session is live there,
   * which records a round `via: "send"`: an explicit "these are ready",
   * unlike a new highlight, which may be the first of many. Copy, for
   * pasting elsewhere, doesn't count. The round is already recorded, so
   * none is added here.
   *
   * Resolves to `null` at the timeout, and the agent calls again with the
   * same `since`. Also when `signal` aborts: the user interrupted the agent
   * (Esc in Claude Code), which ends the loop, so the session stops counting
   * as waiting in the app at once. Resolves to why the loop ended when
   * the user ended it in the app, closed its workspace there, or quit the
   * app, now or while the agent worked on the last notes.
   */
  async waitForReview(request: WaitRequest, client: string): Promise<SentNotes | StopReason | null> {
    const since = request.since ?? new Date().toISOString();
    const after = Date.parse(since);
    if (Number.isNaN(after)) throw new FolioError(`${since} isn't a time: pass the since value Folio gave you, or leave it out`);
    const deadline = Date.now() + request.timeoutMs;
    for (let first = true; ; first = false) {
      const stopped = await stopRequested(this.dataDir, this.session);
      if (stopped !== null) {
        this.leave();
        return stopped;
      }
      if (first) await this.announce({ state: "waiting", since, until: new Date(deadline).toISOString() }, client);
      if ((await this.roundsAfter(after)).length > 0 || (await messagesFor(this.dataDir, this.session)).length > 0) {
        // A send writes one record per document, and the message beside
        // them: let the app finish it, so they all come together
        await this.marksChange(SETTLE_MS, request.signal);
        const sent = await this.sentAfter(after, client);
        if (sent !== null) return sent;
      }
      if (request.signal?.aborted === true) {
        // Otherwise the app would show it waiting until the deadline had long passed
        this.leave();
        return null;
      }
      const left = deadline - Date.now();
      if (left <= 0) return null;
      await this.marksChange(Math.min(left, RECHECK_MS), request.signal);
    }
  }

  /**
   * `waitForReview` without taking the notes: for `folio-mcp wait`, which
   * runs in the background and wakes the agent, who then fetches them with
   * folio_wait_for_review (background-wait.md). Keeps the session's presence
   * as waiting, renewing `until` as it goes, so the app shows it live for as
   * long as it runs.
   *
   * Resolves to "sent" when the user sends notes after `since` (the round
   * isn't picked: the fetch does that), to why the loop ended when the app
   * asks, to "gone" when the session's server no longer runs, and to null at
   * the timeout or when `signal` aborts. Only "sent" and a timeout leave the
   * presence file: the agent fetches, or waits again, as the session.
   */
  async waitForSend(request: SendWaitRequest, client: string): Promise<"sent" | "gone" | StopReason | null> {
    const after = Date.parse(request.since);
    if (Number.isNaN(after)) throw new FolioError(`${request.since} isn't a time: pass the since value Folio gave you`);
    const deadline = Date.now() + request.timeoutMs;
    let renewed = 0;
    for (;;) {
      const stopped = await stopRequested(this.dataDir, this.session);
      if (stopped !== null) {
        this.leave();
        return stopped;
      }
      if (request.alive !== undefined && !request.alive()) {
        this.leave();
        return "gone";
      }
      if (request.signal?.aborted === true) {
        this.leave();
        return null;
      }
      if (Date.now() - renewed >= RENEW_MS) {
        // A short until, renewed: the app stops showing a wait whose command was killed
        const until = Math.min(deadline, Date.now() + 2 * RENEW_MS);
        await this.announce({ state: "waiting", since: request.since, until: new Date(until).toISOString() }, client);
        renewed = Date.now();
      }
      // Picked rounds went to the session already: a round in the same second as since is one
      if ((await this.roundsAfter(after, true)).length > 0 || (await messagesFor(this.dataDir, this.session)).length > 0) {
        // Let a send that spans documents finish before waking the agent
        await this.marksChange(SETTLE_MS, request.signal);
        return "sent";
      }
      const left = deadline - Date.now();
      if (left <= 0) return null;
      await this.marksChange(Math.min(left, RECHECK_MS), request.signal);
    }
  }

  /**
   * Tell the app this session is in a review loop on the root (core
   * agents.ts). Removed by `leave`. Best effort: the wait works without it.
   */
  private async announce(status: { state: "waiting" | "working"; since: string; until?: string }, client: string): Promise<void> {
    try {
      const { panelSession, entrypoint, terminal } = this.env ?? agentEnv();
      // The loop started at its first wait; the file is gone once it ends
      const started = (await readPresence(this.dataDir, this.session))?.started ?? new Date().toISOString();
      await writePresence(this.dataDir, {
        pid: this.session,
        root: this.root,
        client,
        ...status,
        ...(panelSession !== undefined && panelSession !== "" ? { panelSession } : {}),
        ...(entrypoint !== undefined && entrypoint !== "" ? { entrypoint } : {}),
        ...(terminal !== undefined && terminal !== "" ? { terminal } : {}),
        started,
      });
    } catch {
      // Unwritable data folder: the app just won't know a session is waiting
    }
  }

  /** Remove this session's presence file: on exit, synchronously. */
  leave(): void {
    rmSync(presenceFile(this.dataDir, this.session), { force: true });
    rmSync(stopFile(this.dataDir, this.session), { force: true });
    // Messages nobody will take now
    dropMessages(this.dataDir, this.session);
  }

  /**
   * The notes in rounds sent to agents after `after` (ms), as they are now: resolved
   * and private ones left out. Rounds are timed to the second, so one in the
   * same second as `after` counts, unless this session already had it. The
   * rounds are marked picked up, so the app shows their notes being worked on.
   */
  private async sentAfter(after: number, client: string): Promise<SentNotes | null> {
    const picked: ReviewDocument[] = [];
    let latest = after;
    for (const { doc, marks, rounds } of await this.roundsAfter(after)) {
      for (const r of rounds) {
        latest = Math.max(latest, Date.parse(r.at));
        this.delivered.add(delivery(doc, r));
      }
      try {
        await this.store.markPicked(path.join(this.root, ...doc.location.split("/")), rounds.map((r) => r.id));
      } catch {
        // Best effort: the notes reach the agent either way
      }
      const ids = new Set(rounds.flatMap((r) => r.notes));
      const highlights = marks.highlights.filter((h) => ids.has(h.id) && !isPrivate(h) && h.state !== "resolved");
      const docNote = rounds.some((r) => r.documentNote === true) ? sendableNote(marks.note, doc.meta?.status, await this.unitOf(doc)) : null;
      const note = docNote !== null && docNote.state !== "resolved" ? docNote : undefined;
      if (highlights.length === 0 && note === undefined) continue;
      picked.push(await this.reviewDocument(doc, highlights, note));
    }
    // The user's messages to this session, said once: taken with the notes
    const messages = (await messagesFor(this.dataDir, this.session, { take: true })).filter((m) => m.text.trim() !== "");
    const message = messages.map((m) => m.text.trim()).join("\n\n");
    if (picked.length === 0 && message === "") return null;
    const next = new Date(latest).toISOString();
    // Until the agent calls again, it's working on these. Before the messages
    // are taken: one taken by a session that waits reads as stopped
    await this.announce({ state: "working", since: next }, client);
    // A message the app keeps as a request gets its id, to be answered by;
    // the request records that this session took it
    const requests: string[] = [];
    const said = [];
    for (const m of messages) {
      const kept = await this.taken(m.id, client);
      if (kept) requests.push(shortRequestId(m.id));
      said.push({
        ...m,
        ...(kept ? { id: shortRequestId(m.id) } : { id: undefined }),
        ...(m.inReplyTo === undefined ? {} : { inReplyTo: shortRequestId(m.inReplyTo) }),
      });
    }
    const formatted = formatReviewNotes(picked, reviewIntroSetting(this.settings()), { noteIds: true, message: said, imagesFolder: this.store.images.folder });
    const about = messages[messages.length - 1]?.about;
    return {
      ...(requests.length === 0 ? {} : { requests }),
      text: formatted.text,
      ...shownImages(formatted.images),
      notes: formatted.notes.length + formatted.documentNotes,
      documents: picked.length,
      since: next,
      ...(message === "" ? {} : { message }),
      ...(about === undefined ? {} : { about }),
    };
  }

  /** Record that this session took message `id`; false when the app keeps no request for it (an older app). */
  private async taken(id: string, client: string): Promise<boolean> {
    try {
      return await markTaken(this.dataDir, id, client);
    } catch {
      // A malformed id, or an unwritable data folder: the message still reaches the agent
      return false;
    }
  }

  /**
   * Each document's rounds sent to agents after `after` (ms) that this session hasn't had, as `sentAfter` takes them;
   * with `unpicked`, only those no session has picked up. A round for another session is left to it.
   */
  private async roundsAfter(after: number, unpicked = false): Promise<{ doc: DocumentMeta; marks: DocumentMarks; rounds: Round[] }[]> {
    const from = Math.floor(after / 1000) * 1000;
    const documents = await this.documents();
    const { documents: marked } = await listMarks(this.store, this.root, documents, MARKS_OPTIONS);
    return marked.flatMap((marks) => {
      const doc = documents.find((d) => d.id === marks.docId);
      if (doc === undefined) return [];
      const rounds = (marks.rounds ?? []).filter((r) => r.via === "send" && (r.to === undefined || r.to === this.session) && Date.parse(r.at) >= from && !this.delivered.has(delivery(doc, r)) && !(unpicked && r.picked !== undefined));
      return rounds.length === 0 ? [] : [{ doc, marks, rounds }];
    });
  }

  /**
   * Resolves when the marks folder or the agents folder (a stop) changes,
   * once the writes settle, after `ms`, or when `signal` aborts. The timer
   * also covers a folder that doesn't exist yet and file systems where
   * watching misses events.
   */
  private marksChange(ms: number, signal: AbortSignal | undefined): Promise<void> {
    return new Promise((resolve) => {
      const watchers: FSWatcher[] = [];
      let timer: NodeJS.Timeout | undefined = undefined;
      const done = () => {
        clearTimeout(timer);
        for (const w of watchers) w.close();
        signal?.removeEventListener("abort", done);
        resolve();
      };
      timer = setTimeout(done, ms);
      signal?.addEventListener("abort", done, { once: true });
      for (const folder of [this.store.folder, agentsFolder(this.dataDir)]) {
        try {
          // A send writes one record per document: wait for the last of them
          const watcher = watch(folder, () => {
            clearTimeout(timer);
            timer = setTimeout(done, SETTLE_MS);
          });
          watcher.on("error", () => watcher.close());
          watchers.push(watcher);
        } catch {
          // No such folder yet: the timer checks again
        }
      }
    });
  }

  // ── Replies ──────────────────────────────────────────────────────────────

  /**
   * Answer a note: the highlight `noteId` (its id, or the first 8 hex digits
   * the review notes give), or with `path` alone the note on that document as
   * a whole. Resolves to a sentence saying what happened.
   */
  async reply(request: ReplyRequest, client: string): Promise<string> {
    const { passage, options, kind } = request;
    if (options !== undefined && request.addressed === true) {
      throw new FolioError("options ask the user to pick: leave addressed out, and set it once you've recorded their choice");
    }
    if (kind === "question" && request.addressed === true) {
      throw new FolioError("kind: question asks the user something: leave addressed out, and set it once you've recorded their answer");
    }
    if (request.messageId !== undefined) return this.answerMessage(request, client);
    const body = { author: { kind: "agent", name: client }, text: request.text, addressed: request.addressed === true, passage, options, kind };
    try {
      if (request.noteId !== undefined) {
        const { file, highlight } = await this.findNote(request.noteId);
        // Checked before anything is saved, so the agent can send it again as it is in the file
        if (passage !== undefined) {
          const source = await readFile(file, "utf8").catch(() => null);
          if (source === null || findPassage(source, passage) === null) {
            throw new FolioError(
              `The passage isn't in ${file}. Nothing was saved: copy the passage exactly from the file as it is now, or leave passage out.`,
            );
          }
        }
        const note = (await this.store.reply(file, highlight.id, body)) as Highlight;
        return (
          replied(`note ${shortNoteId(note.id)}`, note) +
          (options === undefined ? "" : " The user picks one of your options, or answers in words.") +
          (passage === undefined ? "" : " Folio highlights the new passage.")
        );
      }
      if (request.path !== undefined) {
        if (passage !== undefined) throw new FolioError("passage is for a note on a passage: give noteId");
        if (options !== undefined) throw new FolioError("options are for a note on a passage: give noteId");
        const location = this.location(request.path);
        const file = path.join(this.root, ...location.split("/"));
        const note = (await this.store.reply(file, null, body)) as DocumentNote;
        return replied(`the note on ${this.absolute(location)}`, note);
      }
    } catch (err) {
      if (err instanceof MarkError) throw new FolioError(err.message);
      throw err;
    }
    throw new FolioError("Give noteId for a note on a passage, path for the note on a document as a whole, or messageId for a message");
  }

  /** The kept request of the message `messageId` names (the first hex digits of its id). */
  private async findMessage(messageId: string): Promise<RequestRecord> {
    const id = messageId.trim().toLowerCase();
    if (!/^[0-9a-f]{8,32}$/.test(id)) throw new FolioError(`${messageId} isn't a message id: 8 hex digits, as the message's line gives it`);
    const found = await findRequest(this.dataDir, id);
    if (found === "several") throw new FolioError(`Several messages start with ${messageId}: give more of its id`);
    if (found === null) {
      throw new FolioError(
        `No message ${messageId} kept in Folio: the user cleared it, or this version of Folio doesn't keep answers. Tell the user here instead.`,
      );
    }
    return found;
  }

  /**
   * What the agent is doing on the user's message `messageId`, for Messages
   * to show until the answer (message-progress.md). The session counts as
   * working for longer too: one silent for 30 minutes counts as stopped.
   */
  async progress(request: ProgressRequest, client: string): Promise<string> {
    const text = request.text.replace(/\s+/g, " ").trim();
    if (text === "") throw new FolioError("Say what you're doing in text");
    if (text.length > PROGRESS_MAX) throw new FolioError(`That's ${text.length} characters: say it in ${PROGRESS_MAX} at most`);
    const found = await this.findMessage(request.messageId);
    const kept = await setProgress(this.dataDir, found.id, client, { text, at: new Date().toISOString() });
    if (kept === "answered") {
      throw new FolioError(`Message ${shortRequestId(found.id)} is already answered: progress is only for one you're still working on`);
    }
    const presence = await readPresence(this.dataDir, this.session);
    if (presence?.state === "working") await this.announce({ state: "working", since: presence.since }, client);
    return "Shown.";
  }

  /** Answer the user's message `messageId`: kept beside its request, for the app's Messages panel. */
  private async answerMessage(request: ReplyRequest, client: string): Promise<string> {
    if (request.noteId !== undefined || request.path !== undefined) throw new FolioError("Give messageId alone, without noteId or path");
    if (request.passage !== undefined) throw new FolioError("passage is for a note on a passage: a message has none");
    const found = await this.findMessage(request.messageId ?? "");
    const options = request.options;
    const reply = {
      id: randomBytes(8).toString("hex"),
      author: { kind: "agent" as const, name: client },
      text: request.text,
      at: new Date().toISOString(),
      ...(options === undefined ? {} : { options }),
      ...(request.kind === "question" ? { kind: "question" as const } : {}),
    };
    await answerRequest(this.dataDir, found.id, reply, request.addressed === true);
    const short = shortRequestId(found.id);
    if (options !== undefined || request.kind === "question") {
      return `Answered message ${short}; the user answers in Folio, and their answer comes to you as a message that names it.`;
    }
    return request.addressed === true ? `Answered message ${short}, marked done.` : `Answered message ${short}.`;
  }

  // ── The agent's own notes ────────────────────────────────────────────────

  /**
   * Put the agent's notes on passages of a document: questions and
   * decisions for the user to answer, comments to read. All of them, or
   * none when a passage isn't in the file. Resolves to a sentence saying
   * what happened, with the notes' ids.
   */
  async addNotes(request: AddNotesRequest, client: string): Promise<string> {
    const location = this.location(request.path);
    const doc = (await this.documents()).find((d) => key(d.location) === key(location));
    if (doc === undefined) throw new FolioError(`Not a Markdown document Folio lists: ${request.path}`);
    const file = path.join(this.root, ...doc.location.split("/"));
    const source = await readFile(file, "utf8");
    let added: Highlight[];
    try {
      added = await this.store.addAgentNotes(file, source, { kind: "agent", name: client }, request.notes);
    } catch (err) {
      if (err instanceof MarkError) {
        throw new FolioError(
          `${err.message.replace(/^notes\[(\d+)\]/, (_m, i: string) => `Note ${Number(i) + 1}`)}. Nothing was saved` +
            (err.status === 404 ? ": copy each passage exactly from the file as it is now." : "."),
        );
      }
      throw err;
    }
    const asks = added.filter((h) => h.kind !== "comment").length;
    const ids = added.map((h) => shortNoteId(h.id)).join(", ");
    return (
      `Added ${added.length === 1 ? "1 note" : `${added.length} notes`} on ${this.absolute(doc.location)} (${ids}). ` +
      (asks === 0
        ? "The user reads them in Folio; comments need no answer."
        : "The user answers in Folio; their answers come to you with their next review notes, like any note.")
    );
  }

  /** The highlight whose id starts with `noteId`, among the root's documents. */
  private async findNote(noteId: string): Promise<{ file: string; highlight: Highlight }> {
    const id = noteId.trim().toLowerCase();
    if (!/^[0-9a-f]{8,16}$/.test(id)) throw new FolioError(`${noteId} isn't a note id: 8 to 16 hex digits, as the review notes give it`);
    const found = [...(await this.store.inWorkspace(this.root)).values()].flatMap(({ record }) =>
      record.highlights.filter((h) => h.id.startsWith(id)).map((highlight) => ({ file: record.path, highlight })),
    );
    const [first, second] = found;
    if (first === undefined) throw new FolioError(`No note ${noteId} under ${this.root}`);
    if (second !== undefined) throw new FolioError(`Several notes start with ${noteId}: give more of its id`);
    return first;
  }
}

/** A document's notes waiting on the agent: unsent, and sent but not answered yet; not private. */
function waiting(marks: DocumentMarks, status: string | null | undefined): number {
  const busy = (n: { state?: NoteState; replies?: DocumentNote["replies"] }) =>
    n.state === undefined || n.state === "open" || (n.state === "sent" && answeredBy(n) === null);
  const note = sendableNote(marks.note, status);
  return marks.highlights.filter((h) => !isPrivate(h) && busy(h)).length + (note !== null && busy(note) ? 1 : 0);
}

/** A round as given to the agent: one send records the same round id on each of its documents. */
function delivery(doc: DocumentMeta, round: { id: string }): string {
  return `${doc.id} ${round.id}`;
}

function key(location: string): string {
  return CASE_INSENSITIVE ? location.normalize("NFC").toLowerCase() : location.normalize("NFC");
}

function replied(what: string, note: { state?: NoteState }): string {
  return note.state === "addressed"
    ? `Replied to ${what}; it's marked addressed for the user to check and resolve.`
    : `Replied to ${what}; it waits for the user to answer or resolve it, and isn't sent to you again until they reply.`;
}

/** The agent's name for its replies, from the MCP client's: "claude-code" → "Claude Code". */
export function agentName(clientName: string | undefined): string {
  const known: Record<string, string> = {
    "claude-code": "Claude Code",
    "claude-ai": "Claude",
    cursor: "Cursor",
    "cursor-vscode": "Cursor",
    "codex-mcp-client": "Codex",
    codex: "Codex",
    "gemini-cli-mcp-client": "Gemini CLI",
    windsurf: "Windsurf",
    zed: "Zed",
  };
  const name = clientName?.trim() ?? "";
  if (name === "") return "Agent";
  const lower = name.toLowerCase();
  if (known[lower] !== undefined) return known[lower];
  // "my-agent" → "My Agent"; a name with capitals or spaces is kept as it is
  return /^[a-z0-9_-]+$/.test(name)
    ? name.split(/[-_]+/).filter(Boolean).map((w) => w[0]?.toUpperCase() + w.slice(1)).join(" ")
    : name.slice(0, 100);
}
