import type { DataSource, HighlightChanges, NoteChanges, WorkspaceInfo } from "./dataSource";
import { GUIDE_KEYS, IS_GUIDE } from "./demo/links";
import type { GuideState } from "./demo/guide";
import { createDemoSource } from "./demo/source";
import { folderName } from "./git";
import type {
  AgentSession,
  Bookmark,
  BookmarkHeading,
  DocumentContent,
  DocumentMeta,
  DocumentNote,
  DocumentRead,
  FileContent,
  FileEntry,
  FileMatches,
  Highlight,
  HighlightColor,
  MarksListing,
  NoteImage,
  SearchResult,
  SendDocument,
  SendMessage,
  SentRound,
  TextAnchor,
} from "./types";

// ─── window.markdownApi: the desktop app and a tab, both over the Folio server ──

function desktopSource(api: NonNullable<Window["markdownApi"]>): DataSource {
  const path = api.workspacePath;
  return {
    // Read once: a new workspace reloads the page
    workspace: async () => (path === null ? null : { name: folderName(path), path }),
    listDocuments: () => api.listDocuments(),
    listAttachments: () => api.listAttachments(),
    searchDocuments: (query) => api.searchDocuments(query),
    workspaceFileUrl: (encoded) => api.workspaceFileBaseUrl + encoded,
    getDocumentContent: (id) => api.getDocumentContent(id),
    onWorkspaceChange: (callback) => api.onWorkspaceChange(callback),
    files: {
      list: (folder) => api.files.list(folder),
      content: (location, showSecret) => api.files.content(location, showSecret),
      find: (query, folder) => api.files.find(query, folder),
      onChange: (callback) => api.files.onChange(callback),
    },
    reads: {
      list: () => api.reads.list(),
      mark: (docId, sha1) => api.reads.mark(docId, sha1),
      unmark: (docId) => api.reads.unmark(docId),
      snapshot: (docId) => api.reads.snapshot(docId),
      markFolder: (folder) => api.reads.markFolder(folder),
    },
    images: {
      add: (image) => api.images.add(image),
      read: (sha1) => api.images.read(sha1),
    },
    marks: {
      list: () => api.marks.list(),
      addHighlight: (docId, body) => api.marks.addHighlight(docId, body),
      updateHighlight: (docId, highlightId, changes) => api.marks.updateHighlight(docId, highlightId, changes),
      deleteHighlight: (docId, highlightId) => api.marks.deleteHighlight(docId, highlightId),
      addBookmark: (docId, heading) => api.marks.addBookmark(docId, { heading }),
      deleteBookmark: (docId, bookmarkId) => api.marks.deleteBookmark(docId, bookmarkId),
      setNote: (docId, note) => api.marks.setNote(docId, note),
      deleteNote: (docId) => api.marks.deleteNote(docId),
      relink: (recordId, docId) => api.marks.relink(recordId, docId),
      forget: (recordId) => api.marks.forget(recordId),
      send: (docs, markSent, agent, message) => api.marks.send(docs, markSent, agent, message),
      unsend: (round) => api.marks.unsend(round),
      reply: (docId, highlightId, text, choice, images) => api.marks.reply(docId, highlightId, text, choice, images),
      editReply: (docId, highlightId, replyId, text, choice, images) =>
        api.marks.editReply(docId, highlightId, replyId, text, choice, images),
      deleteReply: (docId, highlightId, replyId) => api.marks.deleteReply(docId, highlightId, replyId),
      markSeen: (docId, highlightId, status) => api.marks.markSeen(docId, highlightId, status ?? null),
    },
  };
}

// ─── Anywhere else ────────────────────────────────────────────────────────────

/** Folio's frontend opened outside the desktop app and the demo build, e.g. `npm run dev` in a browser. */
export const UNAVAILABLE_MESSAGE =
  "No documents here: Folio's frontend runs in the desktop app. For the live demo in a browser, run 'npm run dev:demo'.";

function unavailable(): Promise<never> {
  return Promise.reject(new Error(UNAVAILABLE_MESSAGE));
}

const unavailableSource: DataSource = {
  workspace: async () => null,
  listDocuments: unavailable,
  listAttachments: unavailable,
  searchDocuments: unavailable,
  workspaceFileUrl: () => "",
  getDocumentContent: unavailable,
  onWorkspaceChange: () => () => undefined,
  files: null,
  reads: {
    list: unavailable,
    mark: unavailable,
    unmark: unavailable,
    snapshot: unavailable,
    markFolder: unavailable,
  },
  images: null,
  marks: {
    list: unavailable,
    addHighlight: unavailable,
    updateHighlight: unavailable,
    deleteHighlight: unavailable,
    addBookmark: unavailable,
    deleteBookmark: unavailable,
    setNote: unavailable,
    deleteNote: unavailable,
    relink: unavailable,
    forget: unavailable,
    send: unavailable,
    unsend: unavailable,
    reply: unavailable,
    editReply: unavailable,
    deleteReply: unavailable,
    markSeen: unavailable,
  },
};

// In the desktop app the documents come over IPC; the live demo
// (`vite build --mode demo`) brings its own. Other builds leave the demo
// out: the mode is a constant, so its branch is dropped.
const demoSource = (base: string) => (IS_GUIDE ? createDemoSource(`${base}guide/`, undefined, GUIDE_KEYS) : createDemoSource(base));
const demo = import.meta.env.MODE === "demo" ? demoSource(import.meta.env.BASE_URL) : null;
const source: DataSource = demo ?? (window.markdownApi ? desktopSource(window.markdownApi) : unavailableSource);

// ─── Documents ────────────────────────────────────────────────────────────────

/** Call `callback` when the workspace's documents change; returns an unsubscribe function. */
export function onWorkspaceChange(callback: () => void): () => void {
  return source.onWorkspaceChange(callback);
}

export async function fetchDocuments(): Promise<DocumentMeta[]> {
  return source.listDocuments();
}

/** Workspace-relative paths of the image files, for ![[image.png]] embeds. */
export async function fetchAttachments(): Promise<string[]> {
  return source.listAttachments();
}

// ─── Read records ─────────────────────────────────────────────────────────────

export async function fetchReads(): Promise<DocumentRead[]> {
  return source.reads.list();
}

export async function markRead(docId: string, sha1: string): Promise<void> {
  return source.reads.mark(docId, sha1);
}

export async function markUnread(docId: string): Promise<void> {
  return source.reads.unmark(docId);
}

/** The text of the version of a document last read; null without one. */
export async function fetchLastRead(docId: string): Promise<string | null> {
  return source.reads.snapshot(docId);
}

/** Mark every document under `folder` ("" for all) read. */
export async function markFolderRead(folder: string): Promise<void> {
  return source.reads.markFolder(folder);
}

/** Documents whose text contains `query` (case-insensitive; at least 2 characters). */
export async function searchDocuments(query: string): Promise<SearchResult[]> {
  return source.searchDocuments(query);
}

/** The open workspace folder: the status bar's name. */
export async function fetchWorkspace(): Promise<WorkspaceInfo | null> {
  return source.workspace();
}

/** URL of the workspace file at `location` (workspace-relative, "/"-separated). */
export function workspaceFileUrl(location: string): string {
  return source.workspaceFileUrl(location.split("/").map(encodeURIComponent).join("/"));
}

export async function fetchDocumentContent(id: string): Promise<DocumentContent> {
  return source.getDocumentContent(id);
}

// ─── Files ────────────────────────────────────────────────────────────────────

/** Whether there's a Files tab: not in the live demo, which has only its documents. */
export const canListFiles = source.files !== null;

/** The entries of a workspace folder ("" is the workspace): folders first, then files. */
export async function fetchFolder(folder: string): Promise<FileEntry[]> {
  return source.files === null ? unavailable() : source.files.list(folder);
}

/** What to show of a file; one that may hold secrets keeps its text back unless `showSecret`. */
export async function fetchFile(location: string, showSecret = false): Promise<FileContent> {
  return source.files === null ? unavailable() : source.files.content(location, showSecret);
}

/** Files under `folder` whose name or path holds every word of `query`. */
export async function findFiles(query: string, folder: string): Promise<FileMatches> {
  return source.files === null ? unavailable() : source.files.find(query, folder);
}

/** Called when any file of the workspace changed; returns an unsubscribe function. */
export function onFilesChange(callback: () => void): () => void {
  return source.files === null ? () => {} : source.files.onChange(callback);
}

// ─── Screenshots on notes ─────────────────────────────────────────────────────

/** Whether screenshots can be added: not in the live demo, whose marks are in localStorage. */
export const canAddImages = source.images !== null;

/** Each image read so far, as a `data:` URL: named by content, one never changes. */
const imageUrls = new Map<string, Promise<string>>();

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("Couldn't read the image"));
    reader.readAsDataURL(blob);
  });
}

/** Keep a screenshot, prepared by screenshots.ts, for a note, reply or message to point at. */
export async function addNoteImage(blob: Blob): Promise<NoteImage> {
  if (source.images === null) return unavailable();
  const image = await source.images.add(blob);
  imageUrls.set(image.sha1, dataUrl(blob));
  return image;
}

/** A screenshot as a `data:` URL: an `<img>` can't send the token the server asks for. */
export function noteImageUrl(sha1: string): Promise<string> {
  const known = imageUrls.get(sha1);
  if (known !== undefined) return known;
  if (source.images === null) return unavailable();
  const url = source.images.read(sha1).then(dataUrl);
  imageUrls.set(sha1, url);
  // Tried again next time it's shown
  url.catch(() => imageUrls.delete(sha1));
  return url;
}

// ─── Marks ────────────────────────────────────────────────────────────────────

/** Bookmarks and highlights of every document in the workspace that has any. */
export async function fetchMarks(): Promise<MarksListing> {
  return source.marks.list();
}

export async function addHighlight(
  docId: string,
  anchor: TextAnchor,
  color: HighlightColor,
  note: string | null = null,
): Promise<Highlight> {
  return source.marks.addHighlight(docId, { ...anchor, color, note });
}

export async function updateHighlight(docId: string, highlightId: string, changes: HighlightChanges): Promise<Highlight> {
  return source.marks.updateHighlight(docId, highlightId, changes);
}

export async function deleteHighlight(docId: string, highlightId: string): Promise<void> {
  return source.marks.deleteHighlight(docId, highlightId);
}

/** Bookmark a document (`heading` null) or one of its headings; returns the existing bookmark if there is one. */
export async function addBookmark(docId: string, heading: BookmarkHeading | null): Promise<Bookmark> {
  return source.marks.addBookmark(docId, heading);
}

export async function deleteBookmark(docId: string, bookmarkId: string): Promise<void> {
  return source.marks.deleteBookmark(docId, bookmarkId);
}

/** Set the note on a document as a whole; resolves to it, or null when both parts are empty (removed). */
export async function setDocumentNote(docId: string, note: NoteChanges): Promise<DocumentNote | null> {
  return source.marks.setNote(docId, note);
}

export async function deleteDocumentNote(docId: string): Promise<void> {
  return source.marks.deleteNote(docId);
}

/** Move a missing document's marks to `docId` (merged with any it has). */
export async function relinkMarks(recordId: string, docId: string): Promise<void> {
  return source.marks.relink(recordId, docId);
}

/** Delete a missing document's marks. */
export async function forgetMarks(recordId: string): Promise<void> {
  return source.marks.forget(recordId);
}

/**
 * Record that notes were sent (docs/design/sending-notes.md); with
 * `markSent`, open ones become sent. With `agent`, to the agents in a review
 * loop on them; else copied.
 */
export async function sendNotes(
  docs: readonly SendDocument[],
  markSent: boolean,
  agent: string | null = null,
  message: SendMessage | null = null,
): Promise<SentRound> {
  return source.marks.send(docs, markSent, agent, message);
}

/** Undo a send. */
export async function unsendNotes(round: SentRound): Promise<void> {
  return source.marks.unsend(round);
}

/** Reply to a highlight's note (null: the document's note), as the user; `choice`: the option of a decision it picks. */
export async function replyToNote(docId: string, highlightId: string | null, text: string, choice?: number, images?: readonly NoteImage[]): Promise<Highlight | DocumentNote> {
  return source.marks.reply(docId, highlightId, text, choice, images);
}

/** Change the user's latest reply to a note (highlightId null: the document's note). */
export async function editNoteReply(
  docId: string,
  highlightId: string | null,
  replyId: string,
  text: string,
  choice?: number | null,
  images?: readonly NoteImage[],
): Promise<Highlight | DocumentNote> {
  return source.marks.editReply(docId, highlightId, replyId, text, choice, images);
}

/** Delete the user's latest reply to a note, before it's sent (highlightId null: the document's note). */
export async function deleteNoteReply(docId: string, highlightId: string | null, replyId: string): Promise<Highlight | DocumentNote> {
  return source.marks.deleteReply(docId, highlightId, replyId);
}

/** Record that the user saw a note's thread; for the document's note, with the document's status then. */
export async function markNoteSeen(docId: string, highlightId: string | null, status: string | null = null): Promise<void> {
  return source.marks.markSeen(docId, highlightId, status);
}

/** Live demo: its simulated agent. Elsewhere null: agents come from the desktop API (agents.ts). */
export async function fetchDemoAgent(): Promise<AgentSession | null> {
  return (await demo?.agent()) ?? null;
}

/** The demo's guide: where it is; null elsewhere, the sample repository included. */
export async function fetchGuide(): Promise<GuideState | null> {
  return (await demo?.guide()) ?? null;
}

/** The demo's guide: run its step's prompt (`fromMessages`: asked for in Messages), or skip the step. Resolves when the step's documents are there. */
export async function runGuide(fromMessages = false): Promise<void> {
  await demo?.runGuide(fromMessages);
}

export async function skipGuide(): Promise<void> {
  await demo?.skipGuide();
}

/** Live demo: back to the documents, marks and read records a first visit starts with. Elsewhere, nothing. */
export async function resetDemoData(): Promise<void> {
  await demo?.reset();
}
