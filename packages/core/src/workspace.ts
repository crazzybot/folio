/**
 * workspace.ts — One open workspace's backend: its documents, marks, reads,
 * requests, agents and git, with what changes told through callbacks. The
 * desktop app's data IPC handlers call it, and so does the Folio server's
 * API, one instance per workspace it has open.
 *
 * Arguments come from a page, so the methods take them as `unknown` and
 * check each one, as the IPC handlers did. Folio never writes to the
 * workspace: marks and reads go through the stores, in the data folder.
 *
 * What spans every folder stays out: the marks folder's watcher (one per
 * data folder, telling every workspace) and Settings → Stored data.
 */

import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { AgentTracker, messageAbout } from "./agents";
import type { AgentSession, GitState, LastCommit, Repository } from "./desktopState";
import { gitOrNull, filesOnOtherBranches, GitTracker, lastCommit } from "./git";
import type { ChosenBase } from "./git";
import { listMarks, MarkError, newRoundId, realPath } from "./marks";
import type { Bookmark, DocumentMarks, DocumentNote, Highlight, MarksStore, MissingMarks } from "./marks";
import { findFiles, listFolder, readTextFile } from "./files";
import type { FileContent, FileEntry, FileMatches } from "./files";
import { serveImage } from "./images";
import { IMAGE_ONLY_TEXT, imagesOf, MAX_IMAGES } from "./markTypes";
import type { NoteImage } from "./markTypes";
import { ImageError } from "./noteImages";
import { hashFile } from "./reads";
import type { DocumentRead, ReadsStore } from "./reads";
import { RequestTracker } from "./requests";
import type { MessageRequest, RequestNews } from "./requests";
import { readRound } from "./round";
import type { WorkRound } from "./round";
import { findDocument, scanAttachments, scanWorkspace } from "./scanner";
import type { DocumentContent, DocumentMeta, ScanOptions } from "./scanner";
import { searchWorkspace } from "./search";
import type { SearchResult } from "./search";
import { watchWorkspace } from "./watcher";

/** What changes, for the windows or tabs open on the workspace. */
export interface WorkspaceEvents {
  /** Markdown files in the workspace changed, or the scan options did. */
  workspaceChanged?(): void;
  /** Any file changed, documents too: for the Files tab. */
  filesChanged?(): void;
  /** Marks changed through this workspace (others' writes come from the marks folder's watcher). */
  marksChanged?(): void;
  readsChanged?(): void;
  agentsChanged?(sessions: AgentSession[]): void;
  requestsChanged?(requests: MessageRequest[]): void;
  /** New answers from agents, for a notification. */
  requestNews?(news: RequestNews): void;
  gitChanged?(state: GitState | null): void;
}

export interface WorkspaceOptions {
  root: string;
  dataDir: string;
  marks: MarksStore;
  reads: ReadsStore;
  /** Read on each scan: the user's settings can change while the workspace is open. */
  scanOptions: () => ScanOptions;
  /** The base branch the user chose for a repository (git.md). */
  chosenBase?: ChosenBase;
  events?: WorkspaceEvents;
}

/** A round sent from a window: per document, the notes it made sent. */
export interface SentRound {
  roundId: string;
  documents: { docId: string; highlightIds: string[]; documentNote: boolean }[];
}

/**
 * The message a page sent with a round: its text, what it's about and the
 * sessions it's for, or null. `commit`: **Commit this round**, with the
 * repository's workspace location (request-answers.md §5).
 */
function sendMessage(value: unknown): { text: string; to: number[]; about: ReturnType<typeof messageAbout>; commit: string | null; images: NoteImage[] } | null {
  if (typeof value !== "object" || value === null) return null;
  const { text, to, about, commit } = value as { text?: unknown; to?: unknown; about?: unknown; commit?: unknown };
  const images = imagesOf(value).slice(0, MAX_IMAGES);
  if (typeof text !== "string" || (text.trim() === "" && images.length === 0) || !Array.isArray(to)) return null;
  return {
    text: text.trim() || IMAGE_ONLY_TEXT,
    images,
    to: to.filter((pid): pid is number => Number.isInteger(pid)),
    about: messageAbout(about),
    commit: typeof commit === "string" ? commit : null,
  };
}

/** The documents of a send or unsend; each one's fields are checked by the store. */
function sendList(value: unknown): { docId: string; highlightIds: unknown; documentNote: unknown; to: unknown }[] {
  if (!Array.isArray(value) || value.length > 1_000) throw new MarkError(400, "Expected a list of documents");
  return value.map((doc: unknown) => {
    if (typeof doc !== "object" || doc === null || typeof (doc as { docId?: unknown }).docId !== "string") {
      throw new MarkError(400, "Each document needs a docId");
    }
    const { docId, highlightIds, documentNote, to } = doc as { docId: string; highlightIds?: unknown; documentNote?: unknown; to?: unknown };
    return { docId, highlightIds, documentNote, to };
  });
}

function assertString(value: unknown, what: string): asserts value is string {
  if (typeof value !== "string") throw new Error(`${what} must be a string`);
}

function assertStringOrNull(value: unknown, what: string): asserts value is string | null {
  if (value !== null && typeof value !== "string") throw new Error(`${what} must be a string or null`);
}

export class Workspace {
  readonly root: string;
  readonly agents: AgentTracker;
  readonly requests: RequestTracker;
  readonly git: GitTracker;
  private readonly marks: MarksStore;
  private readonly reads: ReadsStore;
  private readonly scanOptions: () => ScanOptions;
  private readonly events: WorkspaceEvents;
  private stopWatching: () => void = () => {};
  private closed = false;

  constructor(options: WorkspaceOptions) {
    this.root = options.root;
    this.marks = options.marks;
    this.reads = options.reads;
    this.scanOptions = options.scanOptions;
    // Nothing is told once closed: a git read or a refresh still under way when it closes ends quietly
    const events = options.events ?? {};
    const tell = <K extends keyof WorkspaceEvents>(name: K, ...args: Parameters<NonNullable<WorkspaceEvents[K]>>) => {
      if (this.closed) return;
      (events[name] as ((...a: typeof args) => void) | undefined)?.(...args);
    };
    this.events = {
      workspaceChanged: () => tell("workspaceChanged"),
      filesChanged: () => tell("filesChanged"),
      marksChanged: () => tell("marksChanged"),
      readsChanged: () => tell("readsChanged"),
    };
    this.agents = new AgentTracker(options.dataDir, (sessions) => {
      tell("agentsChanged", sessions);
      // A session gone: its requests nobody took read as not taken
      void this.requests.refresh();
    });
    this.requests = new RequestTracker(
      options.dataDir,
      () => this.agents.current(),
      (list) => tell("requestsChanged", list),
      (news) => tell("requestNews", news),
    );
    this.git = new GitTracker((state) => {
      tell("gitChanged", state);
      // After Commit this round: a new HEAD is the request's commit
      void this.requests.checkCommits(state).catch(() => {});
    }, options.chosenBase);
  }

  /** Start watching the workspace, its agents, requests and repositories. */
  open(): void {
    this.agents.start();
    this.requests.start();
    this.agents.setWorkspace(this.root);
    this.requests.setWorkspace(this.root);
    this.watch();
  }

  /** Watch the files again, after the scan options changed. The caller tells the pages to scan again. */
  rescan(): void {
    this.watch();
  }

  private watch(): void {
    this.stopWatching();
    this.stopWatching = watchWorkspace(
      this.root,
      new Set(this.scanOptions().skipDirs ?? []),
      () => {
        this.events.workspaceChanged?.();
        void this.refreshGit();
      },
      () => this.events.filesChanged?.(),
    );
    void this.refreshGit();
  }

  /**
   * Stop watching. `next` is the workspace opened in its place; with
   * `endLoops`, the loops of the sessions shown that don't overlap it end,
   * since nothing can send them notes from here any more.
   */
  async close({ next = null, endLoops = false }: { next?: string | null; endLoops?: boolean } = {}): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.stopWatching();
    this.requests.close();
    this.git.dispose();
    await this.agents.closeFor(next, endLoops);
  }

  /** Read the git state again; the documents tell where nested repositories are. */
  async refreshGit(): Promise<void> {
    const documents = await scanWorkspace(this.root, this.scanOptions()).catch(() => []);
    if (this.closed) return;
    await this.git.refresh(this.root, documents.map((doc) => doc.location));
  }

  // Documents ---------------------------------------------------------------

  documents(): Promise<DocumentMeta[]> {
    return scanWorkspace(this.root, this.scanOptions());
  }

  /** A document's text, with the SHA-1 of the version shown, which Mark as read records. */
  async content(docId: unknown): Promise<DocumentContent & { sha1?: string }> {
    assertString(docId, "Document id");
    const result = await findDocument(this.root, docId, this.scanOptions());
    if (result === null) throw new Error(`Document '${docId}' not found in workspace`);
    const sha1 = await hashFile(path.join(this.root, ...result.meta.location.split("/")));
    return { id: result.meta.id, content: result.content, ...(sha1 === null ? {} : { sha1 }) };
  }

  attachments(): Promise<string[]> {
    return scanAttachments(this.root, this.scanOptions());
  }

  async search(query: unknown): Promise<SearchResult[]> {
    if (typeof query !== "string") throw new Error("Search query must be a string");
    return searchWorkspace(this.root, query, this.scanOptions());
  }

  /** An image a document embeds, by workspace location: images only, inside the workspace (images.ts). */
  image(location: string): Promise<Response> {
    return serveImage(this.root, location, new Set(this.scanOptions().skipDirs ?? []));
  }

  // Files: the Files tab (files.ts) -----------------------------------------

  async files(folder: unknown): Promise<FileEntry[]> {
    assertString(folder, "Folder");
    return listFolder(this.root, folder, this.scanOptions());
  }

  /** What to show of a file. One that may hold secrets keeps its content back unless `showSecret`: the user asked for it. */
  async fileContent(location: unknown, showSecret: boolean): Promise<FileContent> {
    assertString(location, "Location");
    return readTextFile(this.root, location, { ...this.scanOptions(), showSecret });
  }

  async findFiles(query: unknown, folder: unknown): Promise<FileMatches> {
    assertString(query, "Search query");
    assertString(folder, "Folder");
    return findFiles(this.root, query.slice(0, 200), folder, this.scanOptions());
  }

  /** The path of a workspace document, for changing its marks. */
  async documentPath(docId: unknown): Promise<string> {
    assertString(docId, "Document id");
    const result = await findDocument(this.root, docId, this.scanOptions());
    if (result === null) throw new Error(`Document '${docId}' not found in workspace`);
    return path.join(this.root, ...result.meta.location.split("/"));
  }

  /** The workspace locations of documents `docIds`, for a request's "4 notes on x.md". */
  private async locations(docIds: readonly string[]): Promise<string[]> {
    if (docIds.length === 0) return [];
    const wanted = new Set(docIds);
    const documents = await scanWorkspace(this.root, this.scanOptions()).catch(() => []);
    return documents.filter((doc) => wanted.has(doc.id)).map((doc) => doc.location);
  }

  // Reads: new and changed documents, Mark as read and as unread -----------

  async readsList(): Promise<DocumentRead[]> {
    return this.reads.list(this.root, await this.documents());
  }

  async markRead(docId: unknown, sha1: unknown): Promise<void> {
    await this.reads.mark(await this.documentPath(docId), sha1);
    this.events.readsChanged?.();
  }

  /** The text of the version last read, to show what changed since; null without one. */
  async lastRead(docId: unknown): Promise<string | null> {
    return this.reads.lastRead(await this.documentPath(docId));
  }

  async markUnread(docId: unknown): Promise<void> {
    await this.reads.unmark(await this.documentPath(docId));
    this.events.readsChanged?.();
  }

  /** Every document under a folder ("" for the whole workspace), at its current version. */
  async markFolderRead(folder: unknown): Promise<void> {
    assertString(folder, "Folder");
    const inside = (await this.documents()).filter((doc) => folder === "" || doc.location.startsWith(`${folder}/`));
    await this.reads.markAll(inside.map((doc) => path.join(this.root, ...doc.location.split("/"))));
    this.events.readsChanged?.();
  }

  // Marks: highlights, bookmarks, the document's note, threads, and missing
  // documents' marks (relink, forget) --------------------------------------

  /** With where the notes' screenshots are kept: **Copy** names their files. */
  async marksList(): Promise<{ documents: DocumentMarks[]; missing: MissingMarks[]; imagesFolder: string }> {
    const listed = await listMarks(this.marks, this.root, await this.documents(), { onOtherBranches: filesOnOtherBranches });
    return { ...listed, imagesFolder: this.marks.images.folder };
  }

  /** Keep a screenshot, for a note, reply or message to point at (note-screenshots.md). */
  async addImage(bytes: Buffer): Promise<NoteImage> {
    try {
      return await this.marks.images.save(bytes);
    } catch (err) {
      if (err instanceof ImageError) throw new MarkError(400, err.message);
      throw err;
    }
  }

  /** The screenshot named by `sha1`, or null. */
  noteImage(sha1: unknown): Promise<{ bytes: Buffer; type: NoteImage["type"] } | null> {
    return this.marks.images.read(sha1);
  }

  /** `images`, refused when one isn't kept any more. */
  private async kept(images: NoteImage[]): Promise<NoteImage[]> {
    for (const image of images) if (!(await this.marks.images.has(image))) throw new MarkError(400, "A screenshot isn't in Folio's folder any more: add it again");
    return images;
  }

  private async changed<T>(change: Promise<T>): Promise<T> {
    const result = await change;
    this.events.marksChanged?.();
    return result;
  }

  async addHighlight(docId: unknown, body: unknown): Promise<Highlight> {
    return this.changed(this.marks.addHighlight(await this.documentPath(docId), body));
  }

  async updateHighlight(docId: unknown, highlightId: unknown, body: unknown): Promise<Highlight> {
    assertString(highlightId, "Highlight id");
    return this.changed(this.marks.updateHighlight(await this.documentPath(docId), highlightId, body));
  }

  async deleteHighlight(docId: unknown, highlightId: unknown): Promise<void> {
    assertString(highlightId, "Highlight id");
    await this.changed(this.marks.deleteHighlight(await this.documentPath(docId), highlightId));
  }

  async addBookmark(docId: unknown, body: unknown): Promise<Bookmark> {
    return this.changed(this.marks.addBookmark(await this.documentPath(docId), body));
  }

  async deleteBookmark(docId: unknown, bookmarkId: unknown): Promise<void> {
    assertString(bookmarkId, "Bookmark id");
    await this.changed(this.marks.deleteBookmark(await this.documentPath(docId), bookmarkId));
  }

  async setNote(docId: unknown, body: unknown): Promise<DocumentNote | null> {
    return this.changed(this.marks.setNote(await this.documentPath(docId), body));
  }

  async deleteNote(docId: unknown): Promise<void> {
    await this.changed(this.marks.deleteNote(await this.documentPath(docId)));
  }

  /**
   * Send notes (docs/design/sending-notes.md): one round across the
   * documents. With `agent` (its name), the round goes to the agents in a
   * review loop on the documents (`via: "send"`), each document saying which
   * session its round is for (`to`, its pid); their wait takes only those
   * rounds. `message`: the user's message from the dialog (send-message.md),
   * with the sessions it goes to; it's not a mark, so it's left for them
   * apart, and kept as a request for its answer (request-answers.md).
   */
  async send(docs: unknown, markSent: unknown, agent: unknown, message: unknown): Promise<SentRound> {
    const roundId = newRoundId();
    const via = typeof agent === "string" && agent !== "" ? { via: "send", client: agent } : { via: "copy", client: undefined };
    const sent: SentRound["documents"] = [];
    for (const doc of sendList(docs)) {
      const to = via.via === "send" ? doc.to : undefined;
      const client = this.agents.current().find((s) => s.pid === to)?.client ?? via.client;
      const done = await this.marks.send(await this.documentPath(doc.docId), { ...doc, ...via, client, to, roundId, markSent: markSent !== false });
      sent.push({ docId: doc.docId, ...done });
    }
    // After the notes: a wait that wakes on the message finds them recorded
    const said = sendMessage(message);
    if (said !== null && via.via === "send") {
      const documents = sent.filter((d) => d.highlightIds.length > 0 || d.documentNote).map((d) => d.docId);
      const count = sent.reduce((sum, d) => sum + d.highlightIds.length + (d.documentNote ? 1 : 0), 0);
      await this.requests.send({
        kind: said.commit === null ? "message" : "commit",
        text: said.text,
        about: said.about ?? undefined,
        to: this.liveSessions(said.to),
        notes: count === 0 ? undefined : { count, documents: await this.locations(documents) },
        round: said.commit === null ? undefined : await this.roundOf(said.commit),
        images: await this.kept(said.images),
      });
    }
    if (sent.length > 0) this.events.marksChanged?.();
    return { roundId, documents: sent };
  }

  /** Undo a round sent from here. */
  async unsend(round: unknown): Promise<void> {
    if (typeof round !== "object" || round === null) throw new Error("Expected a round");
    const { roundId, documents } = round as Partial<SentRound>;
    for (const doc of sendList(documents)) {
      await this.marks.unsend(await this.documentPath(doc.docId), { ...doc, roundId });
    }
    this.events.marksChanged?.();
  }

  /**
   * The user's reply in a thread (docs/design/agent-integration.md); only the
   * MCP server writes an agent's. `choice`: the option of an agent's
   * decision the reply picks (the store checks it).
   */
  async reply(docId: unknown, highlightId: unknown, text: unknown, choice: unknown, images?: unknown): Promise<Highlight | DocumentNote> {
    assertStringOrNull(highlightId, "Highlight id");
    return this.changed(
      this.marks.reply(await this.documentPath(docId), highlightId, {
        author: { kind: "user" },
        text,
        ...(choice === undefined ? {} : { choice }),
        ...(images === undefined ? {} : { images }),
      }),
    );
  }

  /** Only the user's latest reply, while nobody has answered it (the store checks). `choice` absent keeps its pick, null takes it out; `images` absent keeps its own. */
  async editReply(docId: unknown, highlightId: unknown, replyId: unknown, text: unknown, choice: unknown, images?: unknown): Promise<Highlight | DocumentNote> {
    assertStringOrNull(highlightId, "Highlight id");
    assertString(replyId, "Reply id");
    return this.changed(
      this.marks.editReply(await this.documentPath(docId), highlightId, replyId, {
        text,
        ...(choice === undefined ? {} : { choice }),
        ...(images === undefined ? {} : { images }),
      }),
    );
  }

  /** Only the user's latest reply, before it's sent (the store checks). */
  async deleteReply(docId: unknown, highlightId: unknown, replyId: unknown): Promise<Highlight | DocumentNote> {
    assertStringOrNull(highlightId, "Highlight id");
    assertString(replyId, "Reply id");
    return this.changed(this.marks.deleteReply(await this.documentPath(docId), highlightId, replyId));
  }

  /** The user saw a thread, or a document's status change. */
  async markSeen(docId: unknown, highlightId: unknown, status: unknown = null): Promise<void> {
    assertStringOrNull(highlightId, "Highlight id");
    assertStringOrNull(status, "Status");
    await this.changed(this.marks.markSeen(await this.documentPath(docId), highlightId, status));
  }

  /** Throws unless `recordId` is the marks of a file in the workspace that no longer exists. */
  private async assertMissingRecord(recordId: unknown): Promise<string> {
    const records = [...(await this.marks.inWorkspace(this.root)).values()];
    if (!records.some((entry) => entry.id === recordId && !existsSync(entry.record.path))) {
      throw new MarkError(404, `No missing document's marks '${String(recordId)}'`);
    }
    return recordId as string;
  }

  /** A missing document's marks, moved to a document. */
  async relink(recordId: unknown, docId: unknown): Promise<void> {
    const id = await this.assertMissingRecord(recordId);
    await this.changed(this.marks.relink(id, await this.documentPath(docId)));
  }

  /** A missing document's marks, deleted. */
  async forget(recordId: unknown): Promise<void> {
    const id = await this.assertMissingRecord(recordId);
    await this.changed(this.marks.forget(id));
  }

  // Requests (request-answers.md): the messages sent from this workspace and
  // their answers ----------------------------------------------------------

  requestsList(): MessageRequest[] {
    return this.requests.current();
  }

  /**
   * The Messages panel's box: a message to sessions `to`, or the user's
   * answer to request `inReplyTo` (with `choice`, the option picked). A new
   * message says what it's about; an answer keeps its request's.
   */
  async sendRequest(value: unknown): Promise<MessageRequest | null> {
    if (typeof value !== "object" || value === null) throw new Error("Expected a message");
    const { text, to, inReplyTo, choice, about } = value as { text?: unknown; to?: unknown; inReplyTo?: unknown; choice?: unknown; about?: unknown };
    const images = await this.kept(imagesOf(value).slice(0, MAX_IMAGES));
    if (typeof text !== "string" || (text.trim() === "" && images.length === 0) || text.length > 10_000) throw new Error("Expected the message's text");
    const answered = typeof inReplyTo === "string" ? this.requests.current().find((r) => r.id === inReplyTo) : undefined;
    if (inReplyTo !== undefined && answered === undefined) throw new Error("No such request");
    const options = answered?.answers[answered.answers.length - 1]?.options ?? [];
    const picked = Number.isInteger(choice) && (choice as number) >= 0 && (choice as number) < options.length ? (choice as number) : undefined;
    return this.requests.send({
      kind: "message",
      text: text.trim() || IMAGE_ONLY_TEXT,
      images,
      to: this.liveSessions(to),
      inReplyTo: answered?.id,
      choice: picked,
      about: answered === undefined ? (messageAbout(about) ?? undefined) : answered.about,
    });
  }

  async requestsSeen(ids: unknown): Promise<void> {
    if (!Array.isArray(ids)) throw new Error("Expected request ids");
    await this.requests.seen(ids.filter((id): id is string => typeof id === "string"));
  }

  /** The known requests among `value`, for asking before deleting them. */
  knownRequests(value: unknown): MessageRequest[] {
    if (!Array.isArray(value)) throw new Error("Expected request ids");
    return this.requests.current().filter((r) => value.includes(r.id));
  }

  /** Delete Conversation: its requests. There's no undo: the caller asks first. */
  async removeRequests(value: unknown): Promise<void> {
    if (!Array.isArray(value)) throw new Error("Expected request ids");
    await this.requests.remove(value.filter((id): id is string => typeof id === "string"));
  }

  // Agents waiting for notes on the workspace -------------------------------

  sessions(): AgentSession[] {
    return this.agents.current();
  }

  /** The live sessions among `pids` (from a page, so checked against the sessions we know). */
  liveSessions(pids: unknown): AgentSession[] {
    const wanted = new Set(Array.isArray(pids) ? pids.filter((p): p is number => typeof p === "number") : []);
    return this.agents.current().filter((s) => wanted.has(s.pid));
  }

  // Git -----------------------------------------------------------------------

  gitState(): Promise<GitState | null> {
    return this.git.current();
  }

  /** The repository at workspace location `location`, or undefined. */
  async repository(location: unknown): Promise<Repository | undefined> {
    return (await this.git.current())?.repositories.find((repo) => repo.location === location);
  }

  /** This round (round-summary.md): what's not committed in the repository at `location`. */
  async round(location: unknown): Promise<WorkRound | null> {
    const repository = await this.repository(location);
    if (repository === undefined) return null;
    return readRound(repository.root, await fs.realpath(this.root).catch(() => this.root));
  }

  /** A document's hover card: the last commit that touched it. */
  async lastCommit(docId: unknown): Promise<LastCommit | null> {
    return lastCommit(await this.documentPath(docId));
  }

  /** Where the repository at workspace location `location` is now, for a commit request. */
  private async roundOf(location: string): Promise<{ repository: string; branch: string | null; head: string | null } | undefined> {
    const repo = await this.repository(location);
    if (repo === undefined) return undefined;
    const head = (await gitOrNull(repo.root, ["rev-parse", "-q", "--verify", "HEAD"])) || null;
    return { repository: realPath(repo.root), branch: repo.branch, head };
  }
}
