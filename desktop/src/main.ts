/**
 * main.ts — Electron main process for the Folio desktop app.
 *
 * The workspace is scanned in-process and the renderer reaches it over IPC
 * (see preload.ts). The React build is served
 * from a privileged `app://` scheme with an index.html fallback, so the
 * frontend's BrowserRouter and /doc/<id>#anchor URLs work unchanged. Images
 * embedded by documents are served under app://bundle/@workspace/<location>
 * (see images.ts).
 *
 * Preferences (workspace, skipped folders, scan depth, theme) live in settings.json;
 * see settings.ts. Recently opened folders live in recent.json; see recent.ts.
 * Files and folders can be opened from the system — command line, Open With,
 * a second launch, a drop on the window — see openPaths.ts and cli.ts.
 * The workspace is watched for markdown changes (see watcher.ts), which the
 * renderer is told about so it can refresh without a reload; so are marks
 * written by other processes (the MCP server, the VS Code extension).
 * The branches and worktrees of the workspace's git repositories are read
 * with git (see git.ts) and pushed to the renderer when they change.
 *
 * Environment variables
 * ---------------------
 * VITE_DEV_SERVER_URL
 *     Load the renderer from a running Vite dev server instead of the bundle.
 *     Ignored in packaged builds, so it can't hand the document API to an
 *     arbitrary page.
 * FOLIO_AGENT_COMMAND
 *     The agent panel's command line, in place of `claude` (agentLaunch.ts).
 */

import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  Notification,
  protocol,
  session,
  shell,
  systemPreferences,
} from "electron";
import type { IpcMainInvokeEvent, MenuItemConstructorOptions, WebContents } from "electron";
import { existsSync, promises as fs, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  addRecentWorkspace,
  clearRecentWorkspaces,
  loadRecentWorkspaces,
  removeRecentWorkspace,
} from "./recent";
import { serveImage } from "./images";
import { canInstallCommand, installCommand } from "./cli";
import { ensureCustomCss, readCustomCss, watchCustomCss } from "./customCss";
import { AgentTracker } from "./agents";
import { AgentPanel, isPanelPosition, isPanelTab, panelSize, registerAgentIpc } from "./agentPanel";
import type { AgentSetup, RestartReason, SessionEnd } from "./agentPanel";
import { readClaudeFiles } from "./agentSetup";
import type { PanelLayout, PanelPosition, PanelSize, PanelTab, PanelTabState } from "./agentPanel";
import { DEFAULT_AGENT_COMMAND } from "./agentLaunch";
import type { AgentSession } from "./agents";
import { editorName, openInEditor } from "./editor";
import { openLinkedFile } from "./files";
import { branchesOf, GitTracker, lastCommit } from "./git";
import type { GitState, LastCommit, Repository } from "./git";
import { readRound } from "./round";
import type { WorkRound } from "./round";
import { chooseBase, chosenBase } from "./gitBases";
import { classifyPath, fileInWorkspace, folderInWorkspace, freeName, locationInWorkspace, pathsFromArgv } from "./openPaths";
import { liveAgents, messageAbout } from "../../packages/core/src/agents";
import { sessionLabels } from "../../packages/core/src/sessionLabels";
import { filesOnOtherBranches } from "../../packages/core/src/git";
import { defaultDataDir, listMarks, MarkError, MarksStore, newRoundId, realPath } from "../../packages/core/src/marks";
import { gitOrNull } from "../../packages/core/src/git";
import type { Bookmark, DocumentMarks, DocumentNote, Highlight, MissingMarks } from "../../packages/core/src/marks";
import { hashFile, ReadsStore } from "../../packages/core/src/reads";
import type { DocumentRead } from "../../packages/core/src/reads";
import type { MessageAbout } from "../../packages/core/src/reviewNotes";
import { installSample } from "../../packages/core/src/sample";
import type { SampleSource } from "../../packages/core/src/sample";
import { planMove, scanStoredData, storedDataView } from "../../packages/core/src/storedData";
import type { ScannedRow, StoredScan } from "../../packages/core/src/storedData";
import type { StoredData, StoredMove, StoredPart, StoredRemoval } from "../../packages/core/src/storedDataTypes";
import { findDocument, scanAttachments, scanWorkspace, stableId } from "../../packages/core/src/scanner";
import { searchWorkspace } from "./search";
import type { SearchResult } from "./search";
import type { DocumentContent, DocumentMeta, ScanOptions } from "../../packages/core/src/scanner";
import {
  DEFAULT_SETTINGS,
  DEFAULT_SKIP_DIRS,
  isTheme,
  loadSettings,
  normalizeSettings,
  saveSettings,
  settingsPath,
  watchSettings,
} from "./settings";
import type { Settings, Theme } from "./settings";
import { hasPendingViewState, loadViewState, saveViewState, setViewState, viewStateSnapshot } from "./viewState";
import { checkForUpdatesNow, initUpdater } from "./updater";
import { alertText, ReplyAlerts, unseenNotes } from "./replyAlerts";
import { newsText, RequestTracker } from "./requests";
import type { MessageRequest } from "./requests";
import {
  collectSnapshots,
  confirmation,
  finishRemovals,
  forGoodConfirmation,
  moveConfirmation,
  moveStored,
  RemovalError,
  removeStored,
} from "./storedData";
import { watchMarks, watchWorkspace } from "./watcher";
import { DEFAULT_SIZE, loadWindowState, trackWindowState } from "./windowState";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const APP_NAME = "Folio";
const APP_SCHEME = "app";
const APP_ORIGIN = `${APP_SCHEME}://bundle`;
// Path prefix for workspace images; must match preload.ts
const WORKSPACE_FILES_PREFIX = "/@workspace/";
// Compiled to dist/desktop/src/ (tsconfig.json: the core package is compiled with it)
const RENDERER_DIR = path.join(__dirname, "..", "..", "..", "renderer");
const DEV_SERVER_URL = app.isPackaged ? undefined : process.env["VITE_DEV_SERVER_URL"];
const DEV_SERVER_ORIGIN = DEV_SERVER_URL !== undefined ? new URL(DEV_SERVER_URL).origin : null;

// Match --color-bg of the dark and light themes and print (frontend/src/index.css)
const DARK_BACKGROUND_COLOR = "#1f1f1f";
const LIGHT_BACKGROUND_COLOR = "#ffffff";
const PRINT_BACKGROUND_COLOR = "#ffffff";

/** The window colour behind the page, shown before it paints. */
function windowBackgroundColor(): string {
  return nativeTheme.shouldUseDarkColors ? DARK_BACKGROUND_COLOR : LIGHT_BACKGROUND_COLOR;
}

// Inline styles are needed for React `style` props; images may be remote.
// Documents are sanitized before rendering (see MarkdownViewer.tsx); this
// policy is the second layer: no inline scripts, frames, plugins, forms or
// <base> rewriting even if markup slipped through.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

let settings: Settings = { ...DEFAULT_SETTINGS };
let recentWorkspaces: string[] = [];

function scanOptions(): ScanOptions {
  return { skipDirs: new Set(settings.skipDirs), maxDepth: settings.maxDepth, frameworks: settings.frameworks };
}
let mainWindow: BrowserWindow | null = null;

// Must run before `ready`: lets app:// behave like https (fetch, storage, history).
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);

// ---------------------------------------------------------------------------
// Renderer bundle (app:// scheme)
// ---------------------------------------------------------------------------

function isFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/** Serve renderer files, falling back to index.html for client-side routes. */
async function handleAppRequest(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith(WORKSPACE_FILES_PREFIX)) {
    let location: string;
    try {
      location = decodeURIComponent(pathname.slice(WORKSPACE_FILES_PREFIX.length));
    } catch {
      return new Response("Not found", { status: 404 });
    }
    return serveImage(settings.workspace, location, new Set(settings.skipDirs));
  }
  const requested = path.normalize(path.join(RENDERER_DIR, decodeURIComponent(pathname)));
  const insideBundle = requested.startsWith(RENDERER_DIR + path.sep);

  let filePath: string;
  if (insideBundle && isFile(requested)) {
    filePath = requested;
  } else if (insideBundle && path.extname(requested) !== "") {
    // A missing asset — don't mask it with index.html
    return new Response("Not found", { status: 404 });
  } else {
    filePath = path.join(RENDERER_DIR, "index.html");
  }

  const body = await fs.readFile(filePath);
  return new Response(body, {
    headers: {
      "content-type": MIME_TYPES[path.extname(filePath)] ?? "application/octet-stream",
      "content-security-policy": CONTENT_SECURITY_POLICY,
    },
  });
}

function rendererUrl(): string {
  return DEV_SERVER_URL ?? `${APP_ORIGIN}/`;
}

/** The agent panel's page, a second entry of the frontend build. */
function agentPanelUrl(): string {
  return new URL("agent.html", rendererUrl()).href;
}

function isRendererUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    // Node reports custom-scheme origins as "null", so compare scheme + host
    if (parsed.protocol === `${APP_SCHEME}:`) return `${parsed.protocol}//${parsed.host}` === APP_ORIGIN;
    return parsed.origin === DEV_SERVER_ORIGIN;
  } catch {
    return false;
  }
}

/** The user docs (docs-site/), published with the product site. */
const DOCS_URL = "https://crazzybot.github.io/folio/docs/";

/** Open http(s)/mailto links in the default browser; ignore anything else. */
function openExternal(url: string): void {
  if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url);
}

// ---------------------------------------------------------------------------
// Document API (IPC): the document list, a document's content and full-text search
// ---------------------------------------------------------------------------

function assertTrustedSender(event: IpcMainInvokeEvent): void {
  const url = event.senderFrame?.url ?? "";
  if (!isRendererUrl(url)) throw new Error(`Untrusted IPC sender: ${url}`);
}

// Highlights, kept in ~/.folio/marks (never in the workspace); see marks.ts
const marks = new MarksStore(defaultDataDir());

/** The path of a workspace document, for changing its marks. */
async function markedDocument(docId: unknown): Promise<string> {
  if (typeof docId !== "string") throw new Error("Document id must be a string");
  const result = settings.workspace === null ? null : await findDocument(settings.workspace, docId, scanOptions());
  if (result === null || settings.workspace === null) throw new Error(`Document '${docId}' not found in workspace`);
  return path.join(settings.workspace, ...result.meta.location.split("/"));
}

/** The workspace locations of documents `docIds`, for a request's "4 notes on x.md". */
async function documentLocations(workspace: string, docIds: readonly string[]): Promise<string[]> {
  if (docIds.length === 0) return [];
  const wanted = new Set(docIds);
  const documents = await scanWorkspace(workspace, scanOptions()).catch(() => []);
  return documents.filter((doc) => wanted.has(doc.id)).map((doc) => doc.location);
}

/** Throws unless `recordId` is the marks of a file in the workspace that no longer exists. */
async function assertMissingRecord(recordId: unknown): Promise<void> {
  const records = settings.workspace === null ? [] : [...(await marks.inWorkspace(settings.workspace)).values()];
  if (!records.some((entry) => entry.id === recordId && !existsSync(entry.record.path))) {
    throw new Error(`No missing document's marks '${String(recordId)}'`);
  }
}

/** A round sent from this window: per document, the notes it made sent. */
interface SentRound {
  roundId: string;
  documents: { docId: string; highlightIds: string[]; documentNote: boolean }[];
}

/** The documents of a send or unsend; each one's fields are checked by the store. */
/**
 * The message the renderer sent with a round: its text, what it's about and
 * the sessions it's for, or null. `commit`: **Commit this round**, with the
 * repository's workspace location (request-answers.md §5).
 */
function sendMessage(value: unknown): { text: string; to: number[]; about: MessageAbout | null; commit: string | null } | null {
  if (typeof value !== "object" || value === null) return null;
  const { text, to, about, commit } = value as { text?: unknown; to?: unknown; about?: unknown; commit?: unknown };
  if (typeof text !== "string" || text.trim() === "" || !Array.isArray(to)) return null;
  return {
    text: text.trim(),
    to: to.filter((pid): pid is number => Number.isInteger(pid)),
    about: messageAbout(about),
    commit: typeof commit === "string" ? commit : null,
  };
}

/** Where the repository at workspace location `location` is now, for a commit request. */
async function roundOf(location: string): Promise<{ repository: string; branch: string | null; head: string | null } | undefined> {
  const repo = (await git.current())?.repositories.find((r) => r.location === location);
  if (repo === undefined) return undefined;
  const head = (await gitOrNull(repo.root, ["rev-parse", "-q", "--verify", "HEAD"])) || null;
  return { repository: realPath(repo.root), branch: repo.branch, head };
}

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

// Which version of each document was last read, in ~/.folio/reads; see reads.ts
const reads = new ReadsStore(defaultDataDir());

// Settings → Stored data: what Folio keeps, by folder, and removing it (storedData.ts)
const stores = { dataDir: defaultDataDir(), marks, reads };
const TRASH = process.platform === "win32" ? "Recycle Bin" : "Trash";
const moveToTrash = (folder: string) => shell.trashItem(folder);
let changingStored = false;

async function scanStored(): Promise<StoredScan> {
  return scanStoredData(stores.dataDir, {
    open: settings.workspace === null ? null : realPath(settings.workspace),
    agents: (await liveAgents(stores.dataDir)).map(({ root, client }) => ({ root: realPath(root), client })),
    onOtherBranches: filesOnOtherBranches,
    home: realPath(os.homedir()),
  });
}

/** A row's part that can be removed now, or why not, in words for the user. */
function removable(scan: StoredScan, rowId: string, part: StoredPart): ScannedRow | string {
  const row = scan.rows.find((r) => r.id === rowId);
  if (row === undefined) return "Folio has no data for it any more.";
  if (part === "deleted") return row.deletedItems.length > 0 ? row : "It has no data of deleted documents any more.";
  if (row.blocked?.kind === "agent") return `${row.blocked.client} is in a review loop there.`;
  return row.blocked === null ? row : "It's in the open folder. Open another folder first.";
}

/** Remove `part` of row `rowId` once the user confirms, as it is then and not as the page showed it. */
async function removeStoredRow(win: BrowserWindow, rowId: string, part: StoredPart): Promise<StoredRemoval> {
  const confirmed = removable(await scanStored(), rowId, part);
  if (typeof confirmed === "string") return { status: "failed", message: confirmed };
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    ...confirmation(confirmed, part, TRASH),
    buttons: [`Move to ${TRASH}`, "Cancel", "Delete for Good…"],
    defaultId: 1,
    cancelId: 1,
  });
  if (response === 1) return { status: "cancelled" };
  if (response === 2) {
    const again = await dialog.showMessageBox(win, {
      type: "warning",
      ...forGoodConfirmation(confirmed, part),
      buttons: ["Delete for Good", "Cancel"],
      defaultId: 1,
      cancelId: 1,
    });
    if (again.response !== 0) return { status: "cancelled" };
  }
  // The dialogs can stay open for long: what's in use or changed since is seen now
  const current = removable(await scanStored(), rowId, part);
  if (typeof current === "string") return { status: "failed", message: current };
  try {
    const { kept } = await removeStored(stores, confirmed, current, part, response === 2 ? "for-good" : { trash: moveToTrash });
    return { status: "removed", kept };
  } catch (err) {
    if (!(err instanceof RemovalError)) throw err;
    return { status: "failed", message: `Nothing was removed: ${err.message}` };
  } finally {
    notifyMarksChanged();
    notifyReadsChanged();
    void requests.refresh();
  }
}

/** Tell every window that read records changed, so markers repaint. */
function notifyReadsChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send("reads:changed");
  }
}

/** Tell every window that marks changed, so lists and documents repaint. */
function notifyMarksChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send("marks:changed");
  }
  void checkReplies().catch(() => {});
}

const replyAlerts = new ReplyAlerts();

/**
 * Agents' replies the user hasn't seen: the Dock badge counts their notes,
 * and new ones get a system notification while Folio isn't the focused app,
 * so the user doesn't have to watch Folio for the agent to finish.
 */
async function checkReplies(): Promise<void> {
  const workspace = settings.workspace;
  if (workspace === null) return;
  const records = (await marks.records()).map(([, record]) => record);
  const { badge, fresh } = replyAlerts.check(unseenNotes(realPath(workspace), records));
  app.setBadgeCount(badge);
  const text = alertText(fresh);
  if (text === null || BrowserWindow.getFocusedWindow() !== null || !Notification.isSupported()) return;
  const notification = new Notification({ ...text, silent: false });
  notification.on("click", () => {
    const win = mainWindow ?? BrowserWindow.getAllWindows()[0];
    if (win === undefined) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    // The window opens the first note with new replies, as the status bar's link does
    win.webContents.send("replies:show");
  });
  notification.show();
}

/** **Locate…** on a folder that isn't found: the user picks where it is now, and its data moves there. */
async function locateStoredRow(win: BrowserWindow, rowId: string): Promise<StoredMove> {
  const row = (await scanStored()).rows.find((r) => r.id === rowId);
  if (row === undefined || row.root === null) return { status: "failed", message: "Folio has no data for it any more." };
  // The closest folder above it that's still there
  let near = path.dirname(row.root);
  while (!existsSync(near) && path.dirname(near) !== near) near = path.dirname(near);
  const picked = await dialog.showOpenDialog(win, {
    title: `Where is ${row.name ?? "the folder"} now?`,
    message: `Where is ${row.name ?? "the folder"} now?`,
    buttonLabel: "Choose",
    defaultPath: near,
    properties: ["openDirectory"],
  });
  const folder = picked.filePaths[0];
  if (picked.canceled || folder === undefined) return { status: "cancelled" };
  const plan = async () => {
    const scan = await scanStored();
    const now = scan.rows.find((r) => r.id === rowId);
    return now === undefined || now.blocked !== null ? null : planMove(scan, now, realPath(folder));
  };
  const failed: StoredMove = { status: "failed", message: `Nothing was moved: ${row.name ?? "the folder"} is back, or in use.` };
  const confirmed = await plan();
  if (confirmed === null) return failed;
  const { response } = await dialog.showMessageBox(win, {
    type: confirmed.documents > 0 && confirmed.found === 0 ? "warning" : "question",
    ...moveConfirmation(confirmed),
    buttons: ["Move Data", "Cancel"],
    // Merged data can't be told apart again: not by a hasty Return on the wrong folder
    defaultId: confirmed.documents > 0 && confirmed.found === 0 ? 1 : 0,
    cancelId: 1,
  });
  if (response !== 0) return { status: "cancelled" };
  // Again: the dialog can stay open for long
  const current = await plan();
  if (current === null) return failed;
  try {
    const { kept } = await moveStored(stores, current);
    return { status: "moved", to: path.basename(current.to), kept };
  } finally {
    notifyMarksChanged();
    notifyReadsChanged();
    void requests.refresh();
  }
}

/** Ask in one window at a time: a second click while the dialog opens does nothing. */
async function oneStoredChange<T>(event: IpcMainInvokeEvent, change: (win: BrowserWindow) => Promise<T>): Promise<T | { status: "cancelled" }> {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win === null || changingStored) return { status: "cancelled" };
  changingStored = true;
  try {
    return await change(win);
  } finally {
    changingStored = false;
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle("documents:list", async (event): Promise<DocumentMeta[]> => {
    assertTrustedSender(event);
    if (settings.workspace === null) return [];
    return scanWorkspace(settings.workspace, scanOptions());
  });

  // With the SHA-1 of the version shown, which Mark as read records
  ipcMain.handle("documents:content", async (event, docId: unknown): Promise<DocumentContent & { sha1?: string }> => {
    assertTrustedSender(event);
    if (typeof docId !== "string") throw new Error("Document id must be a string");
    const { workspace } = settings;
    const result = workspace === null ? null : await findDocument(workspace, docId, scanOptions());
    if (result === null || workspace === null) throw new Error(`Document '${docId}' not found in workspace`);
    const sha1 = await hashFile(path.join(workspace, ...result.meta.location.split("/")));
    return { id: result.meta.id, content: result.content, ...(sha1 === null ? {} : { sha1 }) };
  });

  ipcMain.handle("attachments:list", async (event): Promise<string[]> => {
    assertTrustedSender(event);
    if (settings.workspace === null) return [];
    return scanAttachments(settings.workspace, scanOptions());
  });

  ipcMain.handle("documents:search", async (event, query: unknown): Promise<SearchResult[]> => {
    assertTrustedSender(event);
    if (typeof query !== "string") throw new Error("Search query must be a string");
    if (settings.workspace === null) return [];
    return searchWorkspace(settings.workspace, query, scanOptions());
  });

  // Read records: new and changed documents, Mark as read and as unread
  ipcMain.handle("reads:list", async (event): Promise<DocumentRead[]> => {
    assertTrustedSender(event);
    if (settings.workspace === null) return [];
    return reads.list(settings.workspace, await scanWorkspace(settings.workspace, scanOptions()));
  });
  ipcMain.handle("reads:mark", async (event, docId: unknown, sha1: unknown): Promise<void> => {
    assertTrustedSender(event);
    await reads.mark(await markedDocument(docId), sha1);
    notifyReadsChanged();
  });
  // The text of the version last read, to show what changed since; null without one
  ipcMain.handle("reads:snapshot", async (event, docId: unknown): Promise<string | null> => {
    assertTrustedSender(event);
    return reads.lastRead(await markedDocument(docId));
  });
  ipcMain.handle("reads:unmark", async (event, docId: unknown): Promise<void> => {
    assertTrustedSender(event);
    await reads.unmark(await markedDocument(docId));
    notifyReadsChanged();
  });
  // Every document under a folder ("" for the whole workspace), at its current version
  ipcMain.handle("reads:mark-folder", async (event, folder: unknown): Promise<void> => {
    assertTrustedSender(event);
    const { workspace } = settings;
    if (typeof folder !== "string" || workspace === null) throw new Error("Folder must be a string");
    const inside = (await scanWorkspace(workspace, scanOptions())).filter(
      (doc) => folder === "" || doc.location.startsWith(`${folder}/`),
    );
    await reads.markAll(inside.map((doc) => path.join(workspace, ...doc.location.split("/"))));
    notifyReadsChanged();
  });

  // Marks: listing, highlights, bookmarks, the document's note, and missing
  // documents' marks (relink, forget)
  ipcMain.handle("marks:list", async (event): Promise<{ documents: DocumentMarks[]; missing: MissingMarks[] }> => {
    assertTrustedSender(event);
    if (settings.workspace === null) return { documents: [], missing: [] };
    return listMarks(marks, settings.workspace, await scanWorkspace(settings.workspace, scanOptions()), {
      onOtherBranches: filesOnOtherBranches,
    });
  });
  ipcMain.handle("marks:highlight-add", async (event, docId: unknown, body: unknown): Promise<Highlight> => {
    assertTrustedSender(event);
    const highlight = await marks.addHighlight(await markedDocument(docId), body);
    notifyMarksChanged();
    return highlight;
  });
  ipcMain.handle(
    "marks:highlight-update",
    async (event, docId: unknown, highlightId: unknown, body: unknown): Promise<Highlight> => {
      assertTrustedSender(event);
      if (typeof highlightId !== "string") throw new Error("Highlight id must be a string");
      const highlight = await marks.updateHighlight(await markedDocument(docId), highlightId, body);
      notifyMarksChanged();
      return highlight;
    },
  );
  ipcMain.handle("marks:highlight-delete", async (event, docId: unknown, highlightId: unknown): Promise<void> => {
    assertTrustedSender(event);
    if (typeof highlightId !== "string") throw new Error("Highlight id must be a string");
    await marks.deleteHighlight(await markedDocument(docId), highlightId);
    notifyMarksChanged();
  });
  ipcMain.handle("marks:bookmark-add", async (event, docId: unknown, body: unknown): Promise<Bookmark> => {
    assertTrustedSender(event);
    const bookmark = await marks.addBookmark(await markedDocument(docId), body);
    notifyMarksChanged();
    return bookmark;
  });
  ipcMain.handle("marks:bookmark-delete", async (event, docId: unknown, bookmarkId: unknown): Promise<void> => {
    assertTrustedSender(event);
    if (typeof bookmarkId !== "string") throw new Error("Bookmark id must be a string");
    await marks.deleteBookmark(await markedDocument(docId), bookmarkId);
    notifyMarksChanged();
  });
  ipcMain.handle("marks:note-set", async (event, docId: unknown, body: unknown): Promise<DocumentNote | null> => {
    assertTrustedSender(event);
    const note = await marks.setNote(await markedDocument(docId), body);
    notifyMarksChanged();
    return note;
  });
  ipcMain.handle("marks:note-delete", async (event, docId: unknown): Promise<void> => {
    assertTrustedSender(event);
    await marks.deleteNote(await markedDocument(docId));
    notifyMarksChanged();
  });
  // Sending notes (docs/design/sending-notes.md): one round across the
  // documents copied, and undoing it
  // With `agent` (its name), the round goes to the agents in a review loop
  // on the documents (`via: "send"`); their wait takes only those rounds.
  // Each document says which session its round is for (`to`, its pid)
  // `message`: the user's message from the dialog (send-message.md), with
  // the sessions it goes to; it's not a mark, so it's left for them apart
  ipcMain.handle("marks:send", async (event, docs: unknown, markSent: unknown, agent: unknown, message: unknown): Promise<SentRound> => {
    assertTrustedSender(event);
    const roundId = newRoundId();
    const via = typeof agent === "string" && agent !== "" ? { via: "send", client: agent } : { via: "copy", client: undefined };
    const sent: SentRound["documents"] = [];
    for (const doc of sendList(docs)) {
      const to = via.via === "send" ? doc.to : undefined;
      const client = agents.current().find((s) => s.pid === to)?.client ?? via.client;
      const done = await marks.send(await markedDocument(doc.docId), { ...doc, ...via, client, to, roundId, markSent: markSent !== false });
      sent.push({ docId: doc.docId, ...done });
    }
    // After the notes: a wait that wakes on the message finds them recorded.
    // The message is kept as a request, for its answer (request-answers.md)
    const said = sendMessage(message);
    if (said !== null && via.via === "send") {
      const workspace = settings.workspace;
      const documents = sent
        .filter((d) => d.highlightIds.length > 0 || d.documentNote)
        .map((d) => d.docId);
      const count = sent.reduce((sum, d) => sum + d.highlightIds.length + (d.documentNote ? 1 : 0), 0);
      const locations = workspace === null ? [] : await documentLocations(workspace, documents);
      await requests.send({
        kind: said.commit === null ? "message" : "commit",
        text: said.text,
        about: said.about ?? undefined,
        to: liveSessions(said.to),
        notes: count === 0 ? undefined : { count, documents: locations },
        round: said.commit === null ? undefined : await roundOf(said.commit),
      });
    }
    if (sent.length > 0) notifyMarksChanged();
    return { roundId, documents: sent };
  });
  ipcMain.handle("marks:unsend", async (event, round: unknown): Promise<void> => {
    assertTrustedSender(event);
    if (typeof round !== "object" || round === null) throw new Error("Expected a round");
    const { roundId, documents } = round as Partial<SentRound>;
    for (const doc of sendList(documents)) {
      await marks.unsend(await markedDocument(doc.docId), { ...doc, roundId });
    }
    notifyMarksChanged();
  });
  // Threads (docs/design/agent-integration.md): the user's replies, and
  // that they saw a thread. Replies from here are always the user's: only
  // the MCP server writes an agent's
  // `choice`: the option of an agent's decision the reply picks (the store checks it)
  ipcMain.handle(
    "marks:reply",
    async (event, docId: unknown, highlightId: unknown, text: unknown, choice: unknown): Promise<Highlight | DocumentNote> => {
      assertTrustedSender(event);
      if (highlightId !== null && typeof highlightId !== "string") throw new Error("Highlight id must be a string or null");
      const note = await marks.reply(await markedDocument(docId), highlightId, {
        author: { kind: "user" },
        text,
        ...(choice === undefined ? {} : { choice }),
      });
      notifyMarksChanged();
      return note;
    },
  );
  // Only the user's latest reply, while nobody has answered it (the store checks)
  ipcMain.handle(
    "marks:editReply",
    async (event, docId: unknown, highlightId: unknown, replyId: unknown, text: unknown, choice: unknown): Promise<Highlight | DocumentNote> => {
      assertTrustedSender(event);
      if (highlightId !== null && typeof highlightId !== "string") throw new Error("Highlight id must be a string or null");
      if (typeof replyId !== "string") throw new Error("Reply id must be a string");
      // `choice` absent keeps the reply's pick, null takes it out
      const note = await marks.editReply(await markedDocument(docId), highlightId, replyId, {
        text,
        ...(choice === undefined ? {} : { choice }),
      });
      notifyMarksChanged();
      return note;
    },
  );
  // Only the user's latest reply, before it's sent (the store checks)
  ipcMain.handle(
    "marks:deleteReply",
    async (event, docId: unknown, highlightId: unknown, replyId: unknown): Promise<Highlight | DocumentNote> => {
      assertTrustedSender(event);
      if (highlightId !== null && typeof highlightId !== "string") throw new Error("Highlight id must be a string or null");
      if (typeof replyId !== "string") throw new Error("Reply id must be a string");
      const note = await marks.deleteReply(await markedDocument(docId), highlightId, replyId);
      notifyMarksChanged();
      return note;
    },
  );
  ipcMain.handle("marks:seen", async (event, docId: unknown, highlightId: unknown, status: unknown = null): Promise<void> => {
    assertTrustedSender(event);
    if (highlightId !== null && typeof highlightId !== "string") throw new Error("Highlight id must be a string or null");
    if (status !== null && typeof status !== "string") throw new Error("Status must be a string or null");
    await marks.markSeen(await markedDocument(docId), highlightId, status);
    notifyMarksChanged();
  });
  // A missing document's marks: moved to a document, or deleted
  ipcMain.handle("marks:relink", async (event, recordId: unknown, docId: unknown): Promise<void> => {
    assertTrustedSender(event);
    await assertMissingRecord(recordId);
    await marks.relink(recordId as string, await markedDocument(docId));
    notifyMarksChanged();
  });
  ipcMain.handle("marks:forget", async (event, recordId: unknown): Promise<void> => {
    assertTrustedSender(event);
    await assertMissingRecord(recordId);
    await marks.forget(recordId as string);
    notifyMarksChanged();
  });

  // Settings → Stored data. The page names a row, never a path or a file
  ipcMain.handle("stored:list", async (event): Promise<StoredData> => {
    assertTrustedSender(event);
    return storedDataView(await scanStored());
  });
  ipcMain.handle("stored:remove", async (event, rowId: unknown, part: unknown): Promise<StoredRemoval> => {
    assertTrustedSender(event);
    if (typeof rowId !== "string") throw new Error("Row id must be a string");
    if (part !== "all" && part !== "deleted") throw new Error("Part must be all or deleted");
    return oneStoredChange(event, (win) => removeStoredRow(win, rowId, part));
  });
  ipcMain.handle("stored:locate", async (event, rowId: unknown): Promise<StoredMove> => {
    assertTrustedSender(event);
    if (typeof rowId !== "string") throw new Error("Row id must be a string");
    return oneStoredChange(event, (win) => locateStoredRow(win, rowId));
  });
  ipcMain.handle("stored:reveal", async (event): Promise<void> => {
    assertTrustedSender(event);
    await shell.openPath(stores.dataDir);
  });

  // The settings panel: read, change, and the actions it offers
  ipcMain.handle("settings:get", (event): SettingsView => {
    assertTrustedSender(event);
    return settingsView();
  });
  ipcMain.handle("settings:set", (event, patch: unknown): SettingsView => {
    assertTrustedSender(event);
    return updateSettings(patch);
  });
  for (const [channel, action] of [
    ["settings:choose-workspace", chooseWorkspace],
    ["settings:new-project", chooseNewProject],
    ["settings:open-sample", chooseSample],
    ["settings:open-file", openSettingsFile],
    ["settings:edit-custom-css", editCustomCss],
  ] as const) {
    ipcMain.handle(channel, async (event): Promise<void> => {
      assertTrustedSender(event);
      const win = BrowserWindow.fromWebContents(event.sender);
      if (win !== null) await action(win);
    });
  }

  // The user's custom.css: asked for at page load, then pushed on each save
  ipcMain.handle("custom-css:get", (event): string | null => {
    assertTrustedSender(event);
    return readCustomCss();
  });

  // View preferences: all of them once at page load (synchronously, so the
  // first render uses them), then each change
  ipcMain.on("view-state:load", (event) => {
    event.returnValue = isRendererUrl(event.senderFrame?.url ?? "") ? viewStateSnapshot() : {};
  });
  ipcMain.on("view-state:set", (event, key: unknown, value: unknown) => {
    if (isRendererUrl(event.senderFrame?.url ?? "")) setViewState(key, value);
  });

  // A file a document links to ([report](report.pdf)), by workspace location
  ipcMain.handle("workspace:open-file", async (event, location: unknown): Promise<void> => {
    assertTrustedSender(event);
    if (typeof location !== "string") throw new Error("Location must be a string");
    const result = await openLinkedFile(settings.workspace, location, new Set(settings.skipDirs));
    const win = BrowserWindow.fromWebContents(event.sender);
    if (result === "opened" || win === null) return;
    const name = path.basename(location);
    const messages = {
      "not-allowed": [
        `Folio doesn't open ${path.extname(location) || "this kind of"} files from documents`,
        `${name} could run code or isn't a document. Open it from ${process.platform === "darwin" ? "Finder" : "your file manager"} if you trust it.`,
      ],
      "not-found": ["File not found", `${location} isn't in this workspace.`],
      failed: ["Couldn't open the file", `No app could open ${name}.`],
    } as const;
    const [message, detail] = messages[result];
    await dialog.showMessageBox(win, { type: "warning", message, detail });
  });

  // The workspace folder, read once by the preload script (a new one reloads the page)
  ipcMain.on("workspace:path", (event) => {
    event.returnValue = isRendererUrl(event.senderFrame?.url ?? "") ? settings.workspace : null;
  });

  // A folder's context menu in the document list: Focus on Folder (Show All
  // Documents on the focused folder's bar) and Mark All as Read are the
  // page's to apply; Open Folder as Workspace and Reveal in Finder are done
  // here. At the pointer, or below the point `at` (the focus bar's button)
  ipcMain.handle(
    "folder:context-menu",
    async (
      event,
      location: unknown,
      hasUnread: unknown,
      repositoryAt: unknown,
      agentPids: unknown,
      focused: unknown,
      at: unknown,
    ): Promise<"focus" | "unfocus" | "mark-read" | null> => {
      assertTrustedSender(event);
      const win = BrowserWindow.fromWebContents(event.sender);
      const folder =
        settings.workspace === null || typeof location !== "string" ? null : await folderInWorkspace(settings.workspace, location);
      if (win === null || folder === null) return null;
      // A nested repository's root: its base branch is chosen here too, beside its documents
      const repository =
        typeof repositoryAt === "string" && repositoryAt !== ""
          ? (await git.current())?.repositories.find((repo) => repo.location === repositoryAt)
          : undefined;
      const compare = repository === undefined ? [] : [null, compareWithItem(repository, await branchesOf(repository.root))];
      const endLoop = endLoopItems(agentPids);
      const choice = await popupChoice<"focus" | "unfocus" | "mark-read" | "agent" | "open" | "reveal">(
        win,
        [
          focused === true ? { label: "Show All Documents", choice: "unfocus" } : { label: "Focus on Folder", choice: "focus" },
          { label: "Mark All as Read", choice: "mark-read", enabled: hasUnread === true },
          ...compare,
          ...(endLoop.length > 0 ? [null, ...endLoop] : []),
          null,
          { label: "Open Agent Here", choice: "agent" },
          { label: "Open Folder as Workspace", choice: "open" },
          { label: revealLabel(), choice: "reveal" },
        ],
        pointOf(at),
      );
      if (choice === "open") await openWorkspace(win, folder);
      if (choice === "reveal") shell.showItemInFolder(folder);
      if (choice === "agent") await agentPanel?.openIn(folder);
      return choice === "open" || choice === "reveal" || choice === "agent" ? null : choice;
    },
  );

  // A document's context menu in the document list: the page applies Mark as
  // Read / Unread; Open in Editor and Reveal in Finder are done here
  ipcMain.handle(
    "document:context-menu",
    async (event, docId: unknown, unread: unknown): Promise<"read" | "unread" | null> => {
      assertTrustedSender(event);
      const win = BrowserWindow.fromWebContents(event.sender);
      const file = typeof docId === "string" ? await docPath(docId) : null;
      if (win === null || file === null) return null;
      const choice = await popupChoice<"read" | "unread" | "editor" | "reveal">(win, [
        unread === true ? { label: "Mark as Read", choice: "read" } : { label: "Mark as Unread", choice: "unread" },
        null,
        { label: editorLabel(), choice: "editor" },
        { label: revealLabel(), choice: "reveal" },
      ]);
      if (choice === "editor") await openFileInEditor(win, file);
      if (choice === "reveal") shell.showItemInFolder(file);
      return choice === "editor" || choice === "reveal" ? null : choice;
    },
  );

  // A file or folder dropped on the window (the renderer resolves its path)
  ipcMain.handle("workspace:open-path", (event, target: unknown): void => {
    assertTrustedSender(event);
    if (typeof target !== "string" || !path.isAbsolute(target)) throw new Error("Path must be absolute");
    requestOpen([target]);
  });

  // The status bar's agent button: show or hide the panel, a new session in
  // the workspace whatever folder is focused (Open Agent Here narrows it).
  // The page can't reach the session itself (agentPanel.ts)
  ipcMain.handle("agent-panel:toggle", (event): void => {
    assertTrustedSender(event);
    agentPanel?.toggle();
  });
  // A note editor's Open Agent in Workspace: its document is outside the
  // folder the panel's session works in
  ipcMain.handle("agent-panel:open-workspace", async (event): Promise<void> => {
    assertTrustedSender(event);
    await agentPanel?.openInWorkspace();
  });
  ipcMain.handle("agent-panel:visible", (event): boolean => {
    assertTrustedSender(event);
    return agentPanel?.isVisible ?? false;
  });
  // The panel's tabs (request-answers.md §3): the status bar's buttons, a
  // tab in Messages' header, and what opens Messages on a request
  ipcMain.handle("agent-panel:toggle-tab", (event, tab: unknown): void => {
    assertTrustedSender(event);
    if (isPanelTab(tab)) agentPanel?.toggleTab(tab);
  });
  ipcMain.handle("agent-panel:show", (event, tab: unknown): void => {
    assertTrustedSender(event);
    if (isPanelTab(tab)) agentPanel?.show(null, tab);
  });
  ipcMain.handle("agent-panel:hide", (event): void => {
    assertTrustedSender(event);
    agentPanel?.hide();
  });
  ipcMain.handle("agent-panel:tab", (event): PanelTabState | null => {
    assertTrustedSender(event);
    return agentPanel?.tabState ?? null;
  });
  // Messages has answers the user hasn't seen: a dot on its tab in the agent's header
  ipcMain.on("agent-panel:news", (event, news: unknown) => {
    if (!isRendererUrl(event.senderFrame?.url ?? "") || event.sender !== mainWindow?.webContents) return;
    if (typeof news === "boolean") agentPanel?.setMessagesNews(news);
  });
  // Messages' edge dragged: the panel's width on the right or height at the bottom, in the page's CSS pixels
  ipcMain.on("agent-panel:size", (event, side: unknown, size: unknown) => {
    const win = mainWindow;
    if (win === null || !isRendererUrl(event.senderFrame?.url ?? "") || event.sender !== win.webContents) return;
    if (typeof size !== "number" || !Number.isFinite(size) || size <= 0 || size > 10_000) return;
    const scaled = Math.round(size * win.webContents.getZoomFactor());
    if (side === "width") agentPanel?.setWidth(scaled);
    else if (side === "height") agentPanel?.setHeight(scaled);
  });
  // Settings → Coding agents: the setup strip's steps, ticked the same way
  ipcMain.handle("agent-panel:setup", async (event): Promise<AgentSetup> => {
    assertTrustedSender(event);
    const files = await readClaudeFiles(settings.workspace);
    return { ...files, claude: agentPanel?.claudeFound ?? false, restart: false };
  });
  // The page's status bar below the panel (CSS pixels)
  ipcMain.on("agent-panel:gap", (event, gap: unknown) => {
    if (!isRendererUrl(event.senderFrame?.url ?? "") || event.sender !== mainWindow?.webContents) return;
    if (typeof gap === "number" && Number.isFinite(gap) && gap >= 0 && gap <= 200) agentPanel?.setBottomGap(gap);
  });

  // The header's Open in Editor button: its label, and the action
  ipcMain.handle("editor:name", (event): string | null => {
    assertTrustedSender(event);
    return editorName(settings.editor);
  });
  // The page gives the line of the section being read
  ipcMain.handle("editor:open", async (event, line: unknown): Promise<void> => {
    assertTrustedSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win !== null) await openCurrentInEditor(win, lineNumber(line));
  });
  // Code a message or a document names (handoffs.md): whether it's a file of the
  // workspace, and opening it, which checks again. Never in the default app
  // on Windows and Linux: it could run a script
  ipcMain.handle("editor:find-code", async (event, location: unknown): Promise<string | null> => {
    assertTrustedSender(event);
    if (typeof location !== "string") throw new Error("Location must be a string");
    return settings.workspace === null ? null : fileInWorkspace(settings.workspace, location);
  });
  ipcMain.handle("editor:open-code", async (event, location: unknown, line: unknown): Promise<void> => {
    assertTrustedSender(event);
    if (typeof location !== "string") throw new Error("Location must be a string");
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win === null || settings.workspace === null) return;
    if (process.platform !== "darwin" && settings.editor === null) return;
    const file = await fileInWorkspace(settings.workspace, location);
    if (file !== null) await openFileInEditor(win, file, lineNumber(line));
  });

  // Requests (request-answers.md): the messages sent from this workspace and
  // their answers; later changes are pushed ("requests:changed")
  ipcMain.handle("requests:list", (event): MessageRequest[] => {
    assertTrustedSender(event);
    return requests.current();
  });
  // The Messages panel's box: a message to sessions `to`, or the user's
  // answer to request `inReplyTo` (with `choice`, the option picked); a new
  // message says what it's about, an answer keeps its request's
  ipcMain.handle("requests:send", async (event, value: unknown): Promise<MessageRequest | null> => {
    assertTrustedSender(event);
    if (typeof value !== "object" || value === null) throw new Error("Expected a message");
    const { text, to, inReplyTo, choice, about } = value as { text?: unknown; to?: unknown; inReplyTo?: unknown; choice?: unknown; about?: unknown };
    if (typeof text !== "string" || text.trim() === "" || text.length > 10_000) throw new Error("Expected the message's text");
    const answered = typeof inReplyTo === "string" ? requests.current().find((r) => r.id === inReplyTo) : undefined;
    if (inReplyTo !== undefined && answered === undefined) throw new Error("No such request");
    const options = answered?.answers[answered.answers.length - 1]?.options ?? [];
    const picked = Number.isInteger(choice) && (choice as number) >= 0 && (choice as number) < options.length ? (choice as number) : undefined;
    return requests.send({
      kind: "message",
      text: text.trim(),
      to: liveSessions(to),
      inReplyTo: answered?.id,
      choice: picked,
      about: answered === undefined ? (messageAbout(about) ?? undefined) : answered.about,
    });
  });
  ipcMain.handle("requests:seen", async (event, ids: unknown): Promise<void> => {
    assertTrustedSender(event);
    if (!Array.isArray(ids)) throw new Error("Expected request ids");
    await requests.seen(ids.filter((id): id is string => typeof id === "string"));
  });
  // Delete Conversation: its requests. There's no undo, so it asks first,
  // unless there's only a message nobody answered
  ipcMain.handle("requests:remove", async (event, value: unknown): Promise<void> => {
    assertTrustedSender(event);
    if (!Array.isArray(value)) throw new Error("Expected request ids");
    const ids = value.filter((id): id is string => typeof id === "string");
    const known = requests.current().filter((r) => ids.includes(r.id));
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win !== null && (known.length > 1 || known.some((r) => r.answers.length > 0))) {
      const { response } = await dialog.showMessageBox(win, {
        type: "warning",
        message: "Delete this conversation?",
        detail: "Your messages and the agent's answers in it are removed from Folio. This can't be undone.",
        buttons: ["Delete", "Cancel"],
        defaultId: 1,
        cancelId: 1,
      });
      if (response !== 0) return;
    }
    await requests.remove(ids);
  });

  // Agents waiting for notes on the workspace; later changes are pushed (see agents.ts)
  ipcMain.handle("agents:list", (event): AgentSession[] => {
    assertTrustedSender(event);
    return agents.current();
  });
  // The status bar's Live pill: End Review Loop for its sessions, below the point (x, y)
  ipcMain.handle("agents:menu", (event, pids: unknown, x: unknown, y: unknown): void => {
    assertTrustedSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const items = liveMenuItems(pids);
    if (win === null || items.length === 0 || typeof x !== "number" || typeof y !== "number") return;
    Menu.buildFromTemplate(items).popup({ window: win, x: Math.round(x), y: Math.round(y) });
  });
  // The workspace's repositories; later changes are pushed (see refreshGit)
  ipcMain.handle("git:state", (event): Promise<GitState | null> => {
    assertTrustedSender(event);
    return git.current();
  });
  // The status bar's branch menu, for the repository at `location`, below the point (x, y)
  ipcMain.handle("git:menu", async (event, location: unknown, x: unknown, y: unknown): Promise<void> => {
    assertTrustedSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const repository = (await git.current())?.repositories.find((repo) => repo.location === location);
    if (win === null || repository === undefined || typeof x !== "number" || typeof y !== "number") return;
    const branches = await branchesOf(repository.root);
    Menu.buildFromTemplate(branchMenu(win, repository, branches)).popup({ window: win, x: Math.round(x), y: Math.round(y) });
  });
  // The status bar's workspace menu, above the point (x, y)
  ipcMain.handle("workspace:menu", (event, x: unknown, y: unknown): void => {
    assertTrustedSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const { workspace } = settings;
    if (win === null || workspace === null || typeof x !== "number" || typeof y !== "number") return;
    Menu.buildFromTemplate(workspaceMenu(workspace)).popup({ window: win, x: Math.round(x), y: Math.round(y) });
  });
  // This round (round-summary.md): what's not committed in the repository at `location`
  ipcMain.handle("git:round", async (event, location: unknown): Promise<WorkRound | null> => {
    assertTrustedSender(event);
    const repository = (await git.current())?.repositories.find((repo) => repo.location === location);
    const { workspace } = settings;
    if (repository === undefined || workspace === null) return null;
    return readRound(repository.root, await fs.realpath(workspace).catch(() => workspace));
  });
  // The round's hand-off: the repository's folder in the editor, or the file manager without one
  ipcMain.handle("git:open-in-editor", async (event, location: unknown): Promise<void> => {
    assertTrustedSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const repository = (await git.current())?.repositories.find((repo) => repo.location === location);
    if (win === null || repository === undefined) return;
    if (editorName(settings.editor) === null) await shell.openPath(repository.root);
    else await openFileInEditor(win, repository.root);
  });
  // A document's hover card: the last commit that touched it
  ipcMain.handle("git:last-commit", async (event, docId: unknown): Promise<LastCommit | null> => {
    assertTrustedSender(event);
    return lastCommit(await markedDocument(docId));
  });

  // The renderer asks once on load; later changes are pushed (see applyTheme)
  ipcMain.handle("theme:get", (event): Theme => {
    assertTrustedSender(event);
    return settings.theme;
  });

  // The header's display options menu
  ipcMain.handle("theme:set", (event, theme: unknown): void => {
    assertTrustedSender(event);
    if (!isTheme(theme)) throw new Error("Theme must be system, light or dark");
    setTheme(theme);
  });

  // The renderer asks once on load; later changes are pushed (see updateNavigationState)
  ipcMain.handle("navigation:state", (event): NavigationState => {
    assertTrustedSender(event);
    return navigationState(event.sender);
  });
}

/**
 * Show a context menu of `items` (null: a separator; a plain menu item acts
 * on its own) and resolve the choice of the one clicked, or null when the
 * menu closes without one.
 */
/** A point `{ x, y }` from the page, in whole pixels; undefined when it isn't one. */
function pointOf(at: unknown): { x: number; y: number } | undefined {
  if (typeof at !== "object" || at === null) return undefined;
  const { x, y } = at as { x?: unknown; y?: unknown };
  return typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y)
    ? { x: Math.round(x), y: Math.round(y) }
    : undefined;
}

function popupChoice<T>(
  win: BrowserWindow,
  // `checked`: one of a set of radio items, as the agent panel's folders
  items: readonly ({ label: string; choice: T; enabled?: boolean; checked?: boolean } | MenuItemConstructorOptions | null)[],
  at?: { x: number; y: number },
): Promise<T | null> {
  return new Promise((resolve) => {
    Menu.buildFromTemplate(
      items.map((item): MenuItemConstructorOptions =>
        item === null
          ? { type: "separator" }
          : // An item that acts on its own (a submenu) rather than resolving a choice
            !("choice" in item)
            ? item
            : {
                label: item.label,
                enabled: item.enabled ?? true,
                ...(item.checked === undefined ? {} : { type: "radio" as const, checked: item.checked }),
                click: () => resolve(item.choice),
              },
      ),
    ).popup({
      window: win,
      ...at,
      // Called when the menu closes, which can come before the item's
      // click: give the click a moment to resolve first
      callback: () => setTimeout(() => resolve(null), 100),
    });
  });
}

// ---------------------------------------------------------------------------
// Back / forward navigation
// ---------------------------------------------------------------------------

interface NavigationState {
  canGoBack: boolean;
  canGoForward: boolean;
}

function navigationState(contents: WebContents): NavigationState {
  const { navigationHistory } = contents;
  return { canGoBack: navigationHistory.canGoBack(), canGoForward: navigationHistory.canGoForward() };
}

/** Sync the Go menu and the renderer's back/forward buttons with the window's history. */
function updateNavigationState(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  const state = navigationState(win.webContents);
  win.webContents.send("navigation:state", state);

  const menu = Menu.getApplicationMenu();
  const back = menu?.getMenuItemById("go-back");
  const forward = menu?.getMenuItemById("go-forward");
  if (back) back.enabled = state.canGoBack;
  if (forward) forward.enabled = state.canGoForward;
}

function goBack(win: BrowserWindow): void {
  if (win.webContents.navigationHistory.canGoBack()) win.webContents.navigationHistory.goBack();
}

function goForward(win: BrowserWindow): void {
  if (win.webContents.navigationHistory.canGoForward()) win.webContents.navigationHistory.goForward();
}

// ---------------------------------------------------------------------------
// Live reload
// ---------------------------------------------------------------------------

/** Tell every window that markdown files in the workspace changed. */
function notifyWorkspaceChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send("workspace:changed");
  }
}

/** (Re)start watching the current workspace with the current skipped folders. */
function restartWatcher(): void {
  watchWorkspace(settings.workspace, new Set(settings.skipDirs), () => {
    notifyWorkspaceChanged();
    void refreshGit();
  });
  void refreshGit();
  agents.setWorkspace(settings.workspace);
  requests.setWorkspace(settings.workspace);
}

// ---------------------------------------------------------------------------
// Agents in a review loop (see agents.ts)
// ---------------------------------------------------------------------------

const agents = new AgentTracker(defaultDataDir(), (sessions) => {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send("agents:changed", sessions);
  }
  // The agent panel's own session among them: its header shows the loop
  void agentPanel?.updateLoop(sessions);
  // A session gone: its requests nobody took read as not taken
  void requests.refresh();
});

// ---------------------------------------------------------------------------
// Requests: messages sent to agents, and their answers (see requests.ts)
// ---------------------------------------------------------------------------

const requests = new RequestTracker(
  defaultDataDir(),
  () => agents.current(),
  (list: MessageRequest[]) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send("requests:changed", list);
    }
  },
  (news) => {
    // In the background only: in front, the status bar says it
    if (BrowserWindow.getFocusedWindow() !== null || !Notification.isSupported()) return;
    const notification = new Notification({ ...newsText(news), silent: false });
    notification.on("click", () => {
      const win = mainWindow ?? BrowserWindow.getAllWindows()[0];
      if (win === undefined) return;
      if (win.isMinimized()) win.restore();
      win.focus();
      win.webContents.send("requests:show");
    });
    notification.show();
  },
);

/**
 * End Review Loop, for each live session among `pids` (from the page, so
 * checked against the sessions we know): one item, or one per session.
 */
function endLoopItems(pids: unknown): MenuItemConstructorOptions[] {
  const sessions = liveSessions(pids);
  const labels = sessionLabels(sessions, loopFolder);
  return sessions.map((s) => ({
    label: sessions.length === 1 ? "End Review Loop" : `End Review Loop: ${labels.get(s.pid) ?? s.client}`,
    click: () => void agents.endLoop(s.pid),
  }));
}

/** The live sessions among `pids` (from the page, so checked against the sessions we know). */
function liveSessions(pids: unknown): AgentSession[] {
  const wanted = new Set(Array.isArray(pids) ? pids.filter((p): p is number => typeof p === "number") : []);
  return agents.current().filter((s) => wanted.has(s.pid));
}

/** Where a session listens: its folder in the workspace, or the folder's name when it holds the workspace. */
function loopFolder(session: AgentSession): string {
  return session.location === "" ? path.basename(session.root) : session.location;
}

/**
 * The status bar's Live pill, the one place for every review loop in the
 * workspace: where each session is and what it's doing, then End Review
 * Loop for each, and for all of them when there are several.
 */
function liveMenuItems(pids: unknown): MenuItemConstructorOptions[] {
  const sessions = liveSessions(pids);
  if (sessions.length === 0) return [];
  const doing = (s: AgentSession) => (s.state === "waiting" ? "waiting for your notes" : "working on your notes");
  // One alone keeps its folder: the menu says where it listens
  const labels = sessions.length > 1 ? sessionLabels(sessions, loopFolder) : new Map<number, string>();
  return [
    ...sessions.map((s): MenuItemConstructorOptions => ({ label: `${labels.get(s.pid) ?? `${s.client} in ${loopFolder(s)}`}: ${doing(s)}`, enabled: false })),
    { type: "separator" },
    ...endLoopItems(pids),
    ...(sessions.length > 1
      ? [{ label: "End All Review Loops", click: () => sessions.forEach((s) => void agents.endLoop(s.pid)) }]
      : []),
  ];
}

// ---------------------------------------------------------------------------
// Git: branches and worktrees (see git.ts)
// ---------------------------------------------------------------------------

const git = new GitTracker((state) => {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send("git:changed", state);
  }
  // After Commit this round: a new HEAD is the request's commit
  void requests.checkCommits(state).catch(() => {});
}, chosenBase);

/** Read the workspace's git state again; its documents tell where nested repositories are. */
async function refreshGit(): Promise<void> {
  const { workspace } = settings;
  const documents = workspace === null ? [] : await scanWorkspace(workspace, scanOptions()).catch(() => []);
  // Another workspace was opened during the scan: its own refresh is the one that counts
  if (settings.workspace !== workspace) return;
  await git.refresh(workspace, documents.map((doc) => doc.location));
}

/** `folder` with the home folder as ~, for menus. */
function tildify(folder: string): string {
  const home = os.homedir();
  return folder === home || folder.startsWith(home + path.sep) ? "~" + folder.slice(home.length) : folder;
}

/**
 * Open another worktree of `repository` as the workspace: the same folder
 * inside it when the workspace is a folder of the repository, else its root.
 */
async function openWorktree(win: BrowserWindow, repository: Repository, worktree: string): Promise<void> {
  const { workspace } = settings;
  const inside = workspace === null ? "" : path.relative(repository.root, await fs.realpath(workspace).catch(() => workspace));
  const sameFolder = inside !== "" && !inside.startsWith("..") && !path.isAbsolute(inside) ? path.join(worktree, inside) : worktree;
  await openWorkspace(win, existsSync(sameFolder) ? sameFolder : worktree);
}

/**
 * Compare <repository> With: the base branch its changes are compared with,
 * for the branch menu and a nested repository's folder menu. Named, since
 * the choice applies to every document in the repository, not only the
 * open one.
 */
function compareWithItem(repository: Repository, branches: readonly string[]): MenuItemConstructorOptions {
  const { branch, base, baseChosen } = repository;
  const mainCheckout = repository.mainCheckout ?? repository.root;
  const compareWith = (choice: string | null) => {
    chooseBase(mainCheckout, choice);
    void git.reread();
  };
  // The branch itself isn't offered: nothing would show as changed
  const others = branches.filter((name) => name !== branch && name !== base);
  const label = `Compare ${path.basename(mainCheckout)} With`;
  return {
    label: base === null ? label : `${label}: ${base}`,
    enabled: base !== null || others.length > 0,
    submenu: [
      ...(base === null ? [] : [{ label: base, type: "checkbox" as const, checked: true }]),
      ...(baseChosen ? [{ label: "Default Branch", click: () => compareWith(null) }] : []),
      ...(others.length === 0 ? [] : [{ type: "separator" as const }]),
      ...others.map((name) => ({ label: name, click: () => compareWith(name) })),
    ],
  };
}

/** The status bar's branch menu: the repository, Compare With, its worktrees, Copy Branch Name. */
function branchMenu(win: BrowserWindow, repository: Repository, branches: readonly string[]): MenuItemConstructorOptions[] {
  const { branch, worktrees } = repository;
  const items: MenuItemConstructorOptions[] = [
    { label: path.basename(repository.mainCheckout ?? repository.root), enabled: false },
    // The page shows it: it reads the round itself (round-summary.md)
    { label: "This Round…", click: () => win.webContents.send("round:show", repository.location) },
    compareWithItem(repository, branches),
  ];
  if (worktrees.length > 1) {
    items.push({ type: "separator" }, { label: "Worktrees", enabled: false });
    for (const worktree of worktrees) {
      items.push({
        label: `${worktree.branch ?? "detached"} — ${tildify(worktree.path)}`,
        type: "checkbox",
        checked: worktree.current,
        click: () => {
          if (!worktree.current) void openWorktree(win, repository, worktree.path);
        },
      });
    }
  }
  items.push(
    { type: "separator" },
    { label: "Copy Branch Name", enabled: branch !== null, click: () => branch !== null && clipboard.writeText(branch) },
  );
  return items;
}

// ---------------------------------------------------------------------------
// Workspace selection
// ---------------------------------------------------------------------------

function updateWindowTitle(win: BrowserWindow): void {
  const { workspace } = settings;
  win.setTitle(workspace === null ? APP_NAME : `${path.basename(workspace)} — ${APP_NAME}`);
  if (process.platform === "darwin") win.setRepresentedFilename(workspace ?? "");
}

/**
 * Reload at the root so the first document of the new workspace is selected,
 * or at `docId` when a particular document was asked for.
 */
async function loadWorkspaceRoot(win: BrowserWindow, docId?: string): Promise<void> {
  const url = docId === undefined ? rendererUrl() : new URL(`doc/${encodeURIComponent(docId)}`, rendererUrl()).href;
  await win.loadURL(url);
  // Documents of the previous workspace aren't reachable any more, so Back
  // must not lead to them
  win.webContents.navigationHistory.clear();
  updateNavigationState(win);
}

/** Put `folder` at the top of File → Open Recent. */
function rememberWorkspace(folder: string): void {
  recentWorkspaces = addRecentWorkspace(recentWorkspaces, folder);
  Menu.setApplicationMenu(buildMenu());
}

async function openWorkspace(win: BrowserWindow, folder: string, docId?: string): Promise<void> {
  if (!existsSync(folder)) {
    recentWorkspaces = removeRecentWorkspace(recentWorkspaces, folder);
    Menu.setApplicationMenu(buildMenu());
    await dialog.showMessageBox(win, {
      type: "warning",
      message: "Folder not found",
      detail: `${folder}\n\nIt may have been moved or deleted, and has been removed from the recent list.`,
    });
    return;
  }
  // Asked before the workspace changes: a session outside the new one ends
  if (agentPanel?.endsWithWorkspace(folder) === true && !(await agentPanel.confirmEnd("workspace"))) return;

  settings = { ...settings, workspace: folder };
  saveSettings(settings);
  restartWatcher();
  broadcastSettings();
  rememberWorkspace(folder);
  updateWindowTitle(win);
  await loadWorkspaceRoot(win, docId);
  agentPanel?.workspaceChanged();
}

// ---------------------------------------------------------------------------
// Opening files and folders from the system
// ---------------------------------------------------------------------------

// Paths that arrived before the window could take them (launch, no window)
let pendingPaths: string[] = [];
let windowReady = false;

/**
 * Open a folder as the workspace, or a markdown file: in place when it's in
 * the current workspace (keeping history), otherwise with its folder as
 * the new workspace.
 */
async function openPath(win: BrowserWindow, target: string): Promise<void> {
  const kind = await classifyPath(target);
  if (kind === "folder") {
    await openWorkspace(win, target);
    return;
  }
  if (kind !== "markdown") {
    await dialog.showMessageBox(win, {
      type: "warning",
      message: kind === "missing" ? "File not found" : "Folio opens Markdown files and folders",
      detail: kind === "missing" ? target : `${path.basename(target)} isn't a .md or .markdown file.`,
    });
    return;
  }

  if (settings.workspace !== null) {
    const location = await locationInWorkspace(target, settings.workspace);
    // Not listed when inside a skipped folder or below the depth cap
    const doc = location === null ? null : await findDocument(settings.workspace, stableId(location), scanOptions());
    if (doc !== null) {
      // Navigate as a user action: Chromium skips history entries a page adds
      // without one when going Back, and Back should return to where you were.
      // The renderer handles the event in App.tsx.
      const detail = JSON.stringify(doc.meta.id);
      await win.webContents.executeJavaScript(
        `window.dispatchEvent(new CustomEvent("folio:open-document", { detail: ${detail} }))`,
        true,
      );
      return;
    }
  }
  await openWorkspace(win, path.dirname(target), stableId(path.basename(target)));
}

/** Open `paths` in the main window (the last one wins), creating it if needed. */
function requestOpen(paths: readonly string[]): void {
  if (paths.length === 0) return;
  if (!app.isReady() || mainWindow === null || !windowReady) {
    pendingPaths.push(...paths);
    if (app.isReady() && mainWindow === null) mainWindow = createWindow();
    return;
  }
  const win = mainWindow;
  if (win.isMinimized()) win.restore();
  win.focus();
  void (async () => {
    for (const target of paths) await openPath(win, target);
  })();
}

/** Called once the window has loaded: open what was asked for, if anything. */
function takePendingPaths(): string[] {
  const paths = pendingPaths;
  pendingPaths = [];
  return paths;
}

async function chooseWorkspace(win: BrowserWindow): Promise<void> {
  const result = await dialog.showOpenDialog(win, {
    title: "Open Markdown Folder",
    buttonLabel: "Open",
    defaultPath: settings.workspace ?? app.getPath("documents"),
    properties: ["openDirectory", "createDirectory"],
  });
  const folder = result.filePaths[0];
  if (result.canceled || folder === undefined) return;
  await openWorkspace(win, folder);
}

/**
 * File → New Project… and the welcome page's Start a New Project…: name the
 * project and choose where it goes, then Folio makes the empty folder and
 * opens it with the agent panel shown (first-run.md §1). It makes a new
 * folder only, never one that exists, so no document is ever touched; the
 * folder's empty state then offers Start with Claude Code.
 */
async function chooseNewProject(win: BrowserWindow): Promise<void> {
  const parent = settings.workspace === null ? app.getPath("documents") : path.dirname(settings.workspace);
  const result = await dialog.showSaveDialog(win, {
    title: "New Project",
    message: "Name the new project and choose where its folder goes",
    nameFieldLabel: "Project name:",
    buttonLabel: "Create",
    defaultPath: freeName(parent, "new-project"),
    properties: ["createDirectory", "showOverwriteConfirmation"],
  });
  const folder = result.filePath;
  if (result.canceled || folder === undefined || folder === "") return;
  try {
    // Not recursive: an existing file or folder of that name is an error
    await fs.mkdir(folder);
  } catch (error) {
    const exists = (error as NodeJS.ErrnoException).code === "EEXIST";
    await dialog.showMessageBox(win, {
      type: "warning",
      message: exists ? `“${path.basename(folder)}” already exists` : "Couldn't create the project folder",
      detail: exists
        ? "Choose another name, or open the folder with File → Open Folder…."
        : `${folder}\n\n${error instanceof Error ? error.message : String(error)}`,
    });
    return;
  }
  await openWorkspace(win, folder);
  if (settings.workspace === folder && agentPanel !== null && !agentPanel.isVisible) agentPanel.show(null, "agent");
}

/**
 * The sample project's files and the demo's bundle with its seed marks:
 * packaged under the app's resources (electron-builder's extraResources),
 * and in the repository during development (`npm run demo:bundle` makes
 * the bundle).
 */
function sampleSource(): SampleSource {
  const root = app.isPackaged ? path.join(process.resourcesPath, "sample") : path.join(app.getAppPath(), "..", "demo");
  return app.isPackaged
    ? { files: path.join(root, "relay"), bundle: path.join(root, "bundle.json"), readme: path.join(root, "README.md") }
    : { files: path.join(root, "relay"), bundle: path.join(root, "build", "bundle.json"), readme: path.join(root, "sample", "README.md") };
}

/**
 * The welcome page's Try It on a Sample… and Help → Try It on a Sample…:
 * choose where the sample goes (first-run.md §2), then Folio copies it into
 * a new folder there, with the notes a coding agent left on it, and opens
 * it. As with New Project…, the folder must not exist yet.
 */
async function chooseSample(win: BrowserWindow): Promise<void> {
  const result = await dialog.showSaveDialog(win, {
    title: "Try It on a Sample",
    message: "Choose where the sample project goes",
    nameFieldLabel: "Folder name:",
    buttonLabel: "Create",
    defaultPath: freeName(app.getPath("documents"), "Folio Sample"),
    properties: ["createDirectory", "showOverwriteConfirmation"],
  });
  const folder = result.filePath;
  if (result.canceled || folder === undefined || folder === "") return;
  try {
    await installSample(sampleSource(), folder, marks, reads);
  } catch (error) {
    // EEXIST comes only from making the folder: it's made before anything is copied
    const exists = (error as NodeJS.ErrnoException).code === "EEXIST";
    await dialog.showMessageBox(win, {
      type: "warning",
      message: exists ? `“${path.basename(folder)}” already exists` : "Couldn't create the sample project",
      detail: exists
        ? "Choose another name, or open the folder with File → Open Folder…."
        : `${folder}\n\n${error instanceof Error ? error.message : String(error)}`,
    });
    return;
  }
  await openWorkspace(win, folder);
}

function clearRecent(): void {
  recentWorkspaces = clearRecentWorkspaces(settings.workspace);
  Menu.setApplicationMenu(buildMenu());
}

// ---------------------------------------------------------------------------
// Appearance
// ---------------------------------------------------------------------------

/**
 * Apply the theme setting. nativeTheme drives the page's
 * prefers-color-scheme, which the frontend resolves "system" with, along with
 * native scrollbars, menus and the macOS title bar. The renderer is told the
 * setting itself so its display options menu shows the current choice.
 */
function applyTheme(): void {
  nativeTheme.themeSource = settings.theme;
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send("theme:changed", settings.theme);
  }
}

/** View → Appearance or the display options menu: save, apply, and update the menu. */
function setTheme(theme: Theme): void {
  if (theme === settings.theme) return;
  settings = { ...settings, theme };
  saveSettings(settings);
  applyTheme();
  Menu.setApplicationMenu(buildMenu());
}

// ---------------------------------------------------------------------------
// Settings file
// ---------------------------------------------------------------------------

/** Open settings.json in the default editor, writing it out first if needed. */
async function openSettingsFile(win: BrowserWindow): Promise<void> {
  // Always write the current values so every option is visible to edit
  saveSettings(settings);
  const error = await shell.openPath(settingsPath());
  if (error) {
    await dialog.showMessageBox(win, {
      type: "warning",
      message: "Couldn't open the settings file",
      detail: `${error}\n\nEdit it manually at:\n${settingsPath()}`,
    });
  }
}

/** What the settings panel shows and edits (theme has its own calls; see applyTheme). */
interface SettingsView {
  workspace: string | null;
  skipDirs: string[];
  maxDepth: number | null;
  frameworks: boolean;
  editor: string | null;
  reviewIntroOn: boolean;
  reviewIntro: string;
  agentPanelReviewLoop: boolean;
  defaultSkipDirs: readonly string[];
  /** The editor used when `editor` is null, if one is installed (macOS). */
  detectedEditor: string | null;
}

function settingsView(): SettingsView {
  return {
    workspace: settings.workspace,
    skipDirs: settings.skipDirs,
    maxDepth: settings.maxDepth,
    frameworks: settings.frameworks,
    editor: settings.editor,
    reviewIntroOn: settings.reviewIntroOn,
    reviewIntro: settings.reviewIntro,
    agentPanelReviewLoop: settings.agentPanelReviewLoop,
    defaultSkipDirs: DEFAULT_SKIP_DIRS,
    detectedEditor: editorName(null),
  };
}

/** Tell open settings panels what the settings are now. */
function broadcastSettings(): void {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send("settings:changed", settingsView());
}

/**
 * Apply new settings — edits to settings.json made while the app runs, and
 * changes from the settings panel. Our own saves come back here unchanged.
 */
function applySettings(next: Settings): void {
  const workspaceChanged = next.workspace !== settings.workspace;
  const scanChanged =
    next.maxDepth !== settings.maxDepth ||
    next.frameworks !== settings.frameworks ||
    next.skipDirs.join("\0") !== settings.skipDirs.join("\0");
  const themeChanged = next.theme !== settings.theme;
  const editorChanged = next.editor !== settings.editor;
  const introChanged = next.reviewIntroOn !== settings.reviewIntroOn || next.reviewIntro !== settings.reviewIntro;
  // Read when the panel's next session starts: nothing to do now but tell the settings panels
  const loopChanged = next.agentPanelReviewLoop !== settings.agentPanelReviewLoop;
  if (!workspaceChanged && !scanChanged && !themeChanged && !editorChanged && !introChanged && !loopChanged) return;

  settings = next;
  if (themeChanged) applyTheme();
  if (themeChanged || editorChanged) Menu.setApplicationMenu(buildMenu());
  if (editorChanged) {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send("editor:changed", editorName(settings.editor));
    }
  }
  if (workspaceChanged || scanChanged) {
    restartWatcher();
    if (workspaceChanged && next.workspace !== null) rememberWorkspace(next.workspace);
    if (workspaceChanged) {
      replyAlerts.reset();
      void checkReplies().catch(() => {});
    }
    for (const win of BrowserWindow.getAllWindows()) {
      updateWindowTitle(win);
      // A new workspace starts at its first document
      if (workspaceChanged) void loadWorkspaceRoot(win);
    }
    // New scan options: the open page refreshes its list, like after a file
    // change (no reload, so an open settings panel stays open)
    if (!workspaceChanged) notifyWorkspaceChanged();
  }
  broadcastSettings();
}

/** A change from the settings panel: only the fields it edits, validated like settings.json. */
function updateSettings(patch: unknown): SettingsView {
  if (patch === null || typeof patch !== "object") return settingsView();
  const changes = patch as Record<string, unknown>;
  const editable = ["skipDirs", "maxDepth", "frameworks", "editor", "reviewIntroOn", "reviewIntro", "agentPanelReviewLoop"].filter(
    (key) => key in changes,
  );
  const next = normalizeSettings({ ...settings, ...Object.fromEntries(editable.map((key) => [key, changes[key]])) });
  saveSettings(next);
  applySettings(next);
  return settingsView();
}

// ---------------------------------------------------------------------------
// Printing / PDF export
// ---------------------------------------------------------------------------

/** The document id from the current /doc/<id> route, if any. */
function currentDocId(win: BrowserWindow): string | null {
  const { pathname } = new URL(win.webContents.getURL());
  const match = /^\/doc\/([^/]+)/.exec(pathname);
  return match?.[1] !== undefined ? decodeURIComponent(match[1]) : null;
}

/** The file of the workspace's document `docId`, or null when there's none. */
async function docPath(docId: string): Promise<string | null> {
  if (settings.workspace === null) return null;
  const doc = await findDocument(settings.workspace, docId, scanOptions());
  return doc === null ? null : path.join(settings.workspace, doc.meta.location);
}

/** The file of the document shown in `win`, or null when none is. */
async function currentDocPath(win: BrowserWindow): Promise<string | null> {
  const docId = currentDocId(win);
  return docId === null ? null : docPath(docId);
}

/** "Open in Visual Studio Code": the File menu and the document list's menu name the editor. */
function editorLabel(): string {
  return `Open in ${editorName(settings.editor) ?? "Editor"}`;
}

/** Finder on macOS; Explorer or the file manager elsewhere. */
function revealLabel(): string {
  return process.platform === "darwin" ? "Reveal in Finder" : "Show in Folder";
}

/** A 1-based line the page sent, or undefined when it isn't one. */
function lineNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : undefined;
}

/** Open the document shown in the editor, at the section being read. */
async function openCurrentInEditor(win: BrowserWindow, line: number | undefined): Promise<void> {
  const file = await currentDocPath(win);
  if (file !== null) await openFileInEditor(win, file, line);
}

/** Open a file in the editor, at `line` if it can, or say why it couldn't. */
async function openFileInEditor(win: BrowserWindow, file: string, line?: number): Promise<void> {
  try {
    await openInEditor(file, settings.editor, line);
  } catch (error) {
    const name = editorName(settings.editor);
    await dialog.showMessageBox(win, {
      type: "warning",
      message: name === null ? "Couldn't open the file in an editor" : `Couldn't open the file in ${name}`,
      detail:
        `${error instanceof Error ? error.message : String(error)}\n\n` +
        `Choose the editor with "editor" in settings.json (Settings…): ` +
        (process.platform === "darwin" ? `an app name, e.g. "Visual Studio Code".` : `a command, e.g. "code".`),
    });
  }
}

/** View → Edit Custom CSS…: create custom.css from its template if needed, and open it. */
async function editCustomCss(win: BrowserWindow): Promise<void> {
  const file = ensureCustomCss();
  try {
    await openInEditor(file, settings.editor);
  } catch (error) {
    await dialog.showMessageBox(win, {
      type: "warning",
      message: "Couldn't open custom.css",
      detail: `${error instanceof Error ? error.message : String(error)}\n\nEdit it at:\n${file}`,
    });
  }
}

/** File → Reveal in Finder / Show in Folder. */
async function revealCurrent(win: BrowserWindow): Promise<void> {
  const file = await currentDocPath(win);
  if (file !== null) shell.showItemInFolder(file);
}

async function exportPdf(win: BrowserWindow): Promise<void> {
  const docId = currentDocId(win);
  if (docId === null || settings.workspace === null) return;

  const doc = await findDocument(settings.workspace, docId, scanOptions());
  const stem = doc === null ? "document" : path.parse(doc.meta.filename).name;

  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: "Export as PDF",
    defaultPath: path.join(app.getPath("documents"), `${stem}.pdf`),
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (canceled || filePath === undefined) return;

  // Uses the same @media print / @page rules as the browser print dialog.
  // With printBackground the @page margins take the window's background
  // colour, so switch it to the print palette's white for the export.
  win.setBackgroundColor(PRINT_BACKGROUND_COLOR);
  try {
    const data = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
    await fs.writeFile(filePath, data);
  } finally {
    win.setBackgroundColor(windowBackgroundColor());
  }
}

// ---------------------------------------------------------------------------
// Window & menu
// ---------------------------------------------------------------------------

function withWindow(action: (win: BrowserWindow) => unknown): () => void {
  return () => {
    const win = BrowserWindow.getFocusedWindow() ?? mainWindow;
    if (win !== null) void action(win);
  };
}

/** A folder path for a menu label: "~" for the home folder, "&" not taken as a mnemonic. */
function folderLabel(folder: string): string {
  const home = os.homedir();
  const label = folder === home || folder.startsWith(home + path.sep) ? "~" + folder.slice(home.length) : folder;
  return process.platform === "win32" ? label.replaceAll("&", "&&") : label;
}

/** Other recently opened folders (the current one is already open), most recent first. */
function recentFolderItems(): MenuItemConstructorOptions[] {
  return recentWorkspaces
    .filter((folder) => folder !== settings.workspace)
    .map(
      (folder): MenuItemConstructorOptions => ({
        label: folderLabel(folder),
        click: withWindow((win) => openWorkspace(win, folder)),
      }),
    );
}

/** File → Open Recent. */
function recentMenu(): MenuItemConstructorOptions[] {
  const folders = recentFolderItems();
  return [
    ...folders,
    ...(folders.length > 0 ? [{ type: "separator" } satisfies MenuItemConstructorOptions] : []),
    { label: "Clear Recently Opened", enabled: folders.length > 0, click: clearRecent },
  ];
}

/**
 * The status bar's workspace menu: the open folder's actions, then the
 * recent folders inline, so switching takes one click. Clearing the list
 * stays in File → Open Recent.
 */
function workspaceMenu(workspace: string): MenuItemConstructorOptions[] {
  const folders = recentFolderItems();
  return [
    { label: "Open Folder…", accelerator: "CmdOrCtrl+O", click: withWindow(chooseWorkspace) },
    { label: revealLabel(), click: () => shell.showItemInFolder(workspace) },
    { label: "Copy Path", click: () => clipboard.writeText(workspace) },
    ...(folders.length > 0
      ? [{ type: "separator" } satisfies MenuItemConstructorOptions, { label: "Recent", enabled: false }, ...folders]
      : []),
  ];
}

function buildMenu(): Menu {
  const isMac = process.platform === "darwin";
  const win = BrowserWindow.getFocusedWindow() ?? mainWindow;
  const navigation = win !== null && !win.isDestroyed() ? navigationState(win.webContents) : null;
  const settingsItem: MenuItemConstructorOptions = {
    label: "Settings…",
    accelerator: "CmdOrCtrl+,",
    // The page shows its settings panel (which links to settings.json)
    click: withWindow((win) => win.webContents.send("settings:show")),
  };
  const template: MenuItemConstructorOptions[] = [
    // macOS keeps Settings… in the app menu; elsewhere it goes under File
    ...(isMac
      ? [
          {
            role: "appMenu",
            submenu: [
              { role: "about" },
              { label: "Check for Updates…", click: () => void checkForUpdatesNow() },
              { type: "separator" },
              settingsItem,
              ...(canInstallCommand()
                ? [{ label: "Install 'folio' Command in PATH…", click: withWindow(installCommand) }]
                : []),
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          } satisfies MenuItemConstructorOptions,
        ]
      : []),
    {
      label: "File",
      submenu: [
        { label: "New Project…", click: withWindow(chooseNewProject) },
        { label: "Open Folder…", accelerator: "CmdOrCtrl+O", click: withWindow(chooseWorkspace) },
        { label: "Open Recent", submenu: recentMenu() },
        ...(isMac ? [] : [settingsItem]),
        { type: "separator" },
        {
          label: editorLabel(),
          accelerator: "CmdOrCtrl+E",
          // Through the page, which knows the section being read
          click: withWindow((win) => win.webContents.send("find:command", "open-in-editor")),
        },
        {
          label: revealLabel(),
          accelerator: isMac ? "Alt+Cmd+R" : "Shift+Alt+R",
          click: withWindow(revealCurrent),
        },
        { type: "separator" },
        { label: "Print…", accelerator: "CmdOrCtrl+P", click: withWindow((win) => win.webContents.print()) },
        { label: "Export as PDF…", accelerator: "CmdOrCtrl+Shift+E", click: withWindow(exportPdf) },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        // A viewer has nothing to undo, cut or paste in the document, but the
        // search box, find bar and settings fields do: on macOS text fields
        // only get ⌘Z / ⌘X / ⌘V through the Edit menu, so these stay as
        // hidden items whose shortcuts still work
        { role: "undo", visible: false },
        { role: "redo", visible: false },
        { role: "cut", visible: false },
        { role: "paste", visible: false },
        { role: "delete", visible: false },
        { role: "copy" },
        { role: "selectAll" },
        { type: "separator" },
        // The page handles these keys itself (find bar, sidebar search,
        // highlights, bookmarks and review notes); the menu shows them and works by click,
        // without taking the keys
        ...(
          [
            ["Find…", "CmdOrCtrl+F", "open"],
            ["Find Next", isMac ? "Cmd+G" : "F3", "next"],
            ["Find Previous", isMac ? "Shift+Cmd+G" : "Shift+F3", "previous"],
            ["Search Document Text…", "Shift+CmdOrCtrl+F", "search-text"],
            ["Highlight Selection", "Shift+CmdOrCtrl+H", "highlight"],
            ["Bookmark Document", "CmdOrCtrl+D", "bookmark"],
            ["Copy Review Notes", "Shift+CmdOrCtrl+C", "copy-review-notes"],
          ] as const
        ).map(
          ([label, accelerator, command]): MenuItemConstructorOptions => ({
            label,
            accelerator,
            registerAccelerator: false,
            click: withWindow((win) => win.webContents.send("find:command", command)),
          }),
        ),
      ],
    },
    {
      label: "View",
      submenu: [
        {
          label: "Appearance",
          submenu: (
            [
              ["system", "System"],
              ["light", "Light"],
              ["dark", "Dark"],
            ] as const
          ).map(
            ([theme, label]): MenuItemConstructorOptions => ({
              label,
              type: "radio",
              checked: settings.theme === theme,
              click: () => setTheme(theme),
            }),
          ),
        },
        { label: "Edit Custom CSS…", click: withWindow(editCustomCss) },
        { type: "separator" },
        // The outline's drop-down, or unpinning it (docs/design/outline-dropdown.md).
        // The page handles the key, as for the notes modes below
        {
          label: "Outline",
          accelerator: "Shift+CmdOrCtrl+O",
          registerAccelerator: false,
          click: withWindow((win) => win.webContents.send("find:command", "outline")),
        },
        // The open document's marks as a drop-down (docs/design/marks-dropdown.md)
        {
          label: "Marks in This Document",
          accelerator: "Shift+CmdOrCtrl+M",
          registerAccelerator: false,
          click: withWindow((win) => win.webContents.send("find:command", "marks")),
        },
        // Where notes are shown (docs/design/notes-column.md). The page keeps
        // the setting and handles the key, as for the Edit menu's commands; so
        // these aren't radio items, which would need the page's choice here
        {
          label: "Notes",
          submenu: [
            { label: "Inline", click: withWindow((win) => win.webContents.send("find:command", "notes-inline")) },
            { label: "Beside", click: withWindow((win) => win.webContents.send("find:command", "notes-beside")) },
            { label: "Icons", click: withWindow((win) => win.webContents.send("find:command", "notes-icons")) },
            { type: "separator" },
            {
              label: "Next Notes Mode",
              accelerator: "Alt+CmdOrCtrl+N",
              registerAccelerator: false,
              click: withWindow((win) => win.webContents.send("find:command", "inline-notes")),
            },
          ],
        },
        // The page decides, to start a new session in its focused folder. Not
        // registerAccelerator: false, as for the notes modes: the key must work
        // from the terminal too, which isn't the page
        {
          label: "Toggle Agent Panel",
          accelerator: "CmdOrCtrl+J",
          click: () => mainWindow?.webContents.send("find:command", "agent-panel"),
        },
        {
          label: "Agent Panel Position",
          submenu: (
            [
              ["bottom", "Bottom"],
              ["right", "Right"],
            ] as const
          ).map(
            ([position, label]): MenuItemConstructorOptions => ({
              label,
              type: "radio",
              checked: (agentPanel?.preferredPosition ?? savedAgentPanelPosition()) === position,
              click: () => setAgentPanelPosition(position),
            }),
          ),
        },
        { type: "separator" },
        // The rest of Electron's default View menu
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Go",
      submenu: [
        {
          id: "go-back",
          label: "Back",
          accelerator: isMac ? "Cmd+[" : "Alt+Left",
          enabled: navigation?.canGoBack ?? false,
          click: withWindow(goBack),
        },
        {
          id: "go-forward",
          label: "Forward",
          accelerator: isMac ? "Cmd+]" : "Alt+Right",
          enabled: navigation?.canGoForward ?? false,
          click: withWindow(goForward),
        },
        { type: "separator" },
        {
          // The renderer opens its Recent menu, or goes down it while it's open
          label: "Recent Documents…",
          accelerator: "Ctrl+Tab",
          click: withWindow((win) => win.webContents.send("find:command", "recent")),
        },
        // The renderer opens its Bookmarks menu, or closes it (docs/design/marks-dropdown.md)
        {
          label: "Bookmarks…",
          accelerator: "Shift+CmdOrCtrl+B",
          registerAccelerator: false,
          click: withWindow((win) => win.webContents.send("find:command", "bookmarks")),
        },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        // macOS has Check for Updates… in the app menu
        ...(isMac
          ? []
          : [
              { label: "Check for Updates…", click: () => void checkForUpdatesNow() },
              { type: "separator" },
            ] satisfies MenuItemConstructorOptions[]),
        { label: "What's New in Folio", click: withWindow((win) => win.webContents.send("find:command", "whats-new")) },
        { label: "Folio Documentation", click: () => openExternal(DOCS_URL) },
        { label: "Try It on a Sample…", click: withWindow(chooseSample) },
        { type: "separator" },
        { label: "Third-Party Licenses", click: showThirdPartyLicenses },
      ],
    },
  ];
  return Menu.buildFromTemplate(template);
}

// ─── Agent panel ─────────────────────────────────────────────────────────────

let agentPanel: AgentPanel | null = null;

/**
 * The page makes room for the panel below it or beside it (App.module.css,
 * --agent-panel-height and --agent-panel-width). Inserted CSS goes with each
 * load, so it's put back on dom-ready; the chain keeps a quick drag's inserts
 * and removals in order. Once the room is there, the page is told, for what
 * it lays out by the width it has (drawer.ts).
 */
let agentPanelLayout: PanelLayout = { height: 0, width: 0, gap: 0 };
let agentPanelCss: Promise<string | null> = Promise.resolve(null);
// The view state keys of the panel's position and size (the page's keys share the file)
const AGENT_PANEL_POSITION_KEY = "folio.agentPanelPosition";
const AGENT_PANEL_SIZE_KEY = "folio.agentPanelSize";
const AGENT_PANEL_TAB_KEY = "folio.agentPanelTab";

function reserveAgentPanel(win: BrowserWindow, layout: PanelLayout, reloaded = false): void {
  agentPanelLayout = layout;
  agentPanelCss = agentPanelCss.then(async (previous) => {
    if (win.isDestroyed()) return null;
    // The new room goes in before the previous one comes out: in between, the
    // page would lay out a frame with no panel, wide enough for the notes
    // column, and flicker while the panel is resized
    let inserted: string | null = null;
    if (layout.height > 0 || layout.width > 0) {
      // In the page's CSS pixels, which zooming makes larger than the window's.
      // The inset (a panel at the bottom and the status bar) is where the
      // page's overlays end; on the right, they end at its width
      const zoom = win.webContents.getZoomFactor();
      const height = layout.height / zoom;
      const inset = layout.height > 0 ? height + layout.gap : 0;
      inserted = await win.webContents.insertCSS(
        `:root { --agent-panel-height: ${height}px; --agent-panel-width: ${layout.width / zoom}px; --agent-panel-inset: ${inset}px; }`,
      );
    }
    if (previous !== null && !reloaded) await win.webContents.removeInsertedCSS(previous);
    // Where it is, for the page to draw Messages in the right room
    win.webContents.send("agent-panel:layout", layout.width > 0 ? "right" : layout.height > 0 ? "bottom" : null);
    return inserted;
  }).catch(() => null);
}

function savedAgentPanelSize(): PanelSize | null {
  try {
    return panelSize(JSON.parse(viewStateSnapshot()[AGENT_PANEL_SIZE_KEY] ?? "null"));
  } catch {
    return null;
  }
}

function savedAgentPanelTab(): PanelTab {
  const saved = viewStateSnapshot()[AGENT_PANEL_TAB_KEY];
  return isPanelTab(saved) ? saved : "agent";
}

function savedAgentPanelPosition(): PanelPosition {
  const saved = viewStateSnapshot()[AGENT_PANEL_POSITION_KEY];
  return isPanelPosition(saved) ? saved : "bottom";
}

/** View → Agent Panel Position or the panel's own button: move it, remember it, update the menu. */
function setAgentPanelPosition(position: PanelPosition): void {
  if (agentPanel !== null) {
    agentPanel.setPosition(position);
    return;
  }
  // No window (macOS): for the next one's panel
  setViewState(AGENT_PANEL_POSITION_KEY, position);
  Menu.setApplicationMenu(buildMenu());
}

/**
 * Start Review Loop restarts Claude Code on the same conversation. Asked
 * each time there's something to lose: Folio can't tell from the terminal
 * whether Claude is working, so no Don't Ask Again.
 */
async function confirmLoopRestart(win: BrowserWindow, reason: RestartReason): Promise<boolean> {
  const lost = "A restart also ends what lives in the session: approvals you gave for it, its permission mode, and commands Claude started.";
  const text = {
    draft: {
      message: "You have a message in the agent panel you haven't sent",
      detail: `Restarting Claude Code into the review loop discards it. The conversation stays.\n\n${lost}`,
      button: "Restart Anyway",
    },
    conversation: {
      message: "Restart Claude Code into the review loop?",
      detail: `It goes on with this conversation and waits for the notes you send from Folio. If Claude is working, the restart stops it.\n\n${lost}`,
      button: "Restart",
    },
  }[reason];
  const { response } = await dialog.showMessageBox(win, {
    type: reason === "draft" ? "warning" : "question",
    message: text.message,
    detail: text.detail,
    buttons: [text.button, "Cancel"],
    defaultId: reason === "draft" ? 1 : 0,
    cancelId: 1,
  });
  return response === 0;
}

function createAgentPanel(win: BrowserWindow): AgentPanel {
  win.webContents.on("dom-ready", () => reserveAgentPanel(win, agentPanelLayout, true));
  return new AgentPanel(win, {
    url: agentPanelUrl(),
    preload: path.join(__dirname, "agentPreload.js"),
    command: process.env["FOLIO_AGENT_COMMAND"] ?? DEFAULT_AGENT_COMMAND,
    workspace: () => settings.workspace,
    position: savedAgentPanelPosition(),
    size: savedAgentPanelSize(),
    tab: savedAgentPanelTab(),
    onTabChange: (state) => {
      setViewState(AGENT_PANEL_TAB_KEY, state.tab);
      if (!win.isDestroyed()) win.webContents.send("agent-panel:tab", state);
    },
    onLayout: (layout) => reserveAgentPanel(win, layout),
    // From the panel's button too, so the menu follows
    onPositionChange: (position) => {
      setViewState(AGENT_PANEL_POSITION_KEY, position);
      Menu.setApplicationMenu(buildMenu());
    },
    // Each step of a drag: the view state saves once it stops
    onSizeChange: (size) => setViewState(AGENT_PANEL_SIZE_KEY, JSON.stringify(size)),
    onVisible: (visible) => {
      if (!win.isDestroyed()) win.webContents.send("agent-panel:visible", visible);
    },
    openExternal,
    backgroundColor: windowBackgroundColor,
    loops: () => agents.current(),
    endLoop: (pid) => void agents.endLoop(pid),
    confirmLoopRestart: (reason) => confirmLoopRestart(win, reason),
    startInLoop: () => settings.agentPanelReviewLoop,
    chooseFolder: (choices, at) => popupChoice(win, choices.map((c, i) => ({ label: c.label, choice: i, checked: c.current })), at),
    ask: async (message, detail, button) => {
      const { response } = await dialog.showMessageBox(win, {
        type: "warning",
        message,
        detail,
        buttons: [button, "Cancel"],
        defaultId: 1,
        cancelId: 1,
      });
      return response === 0;
    },
  });
}

/**
 * Before the window closes, the app quits or restarts to update: while the
 * agent panel's session works on notes, ask, and end it when the user
 * agrees, so what follows doesn't ask again.
 */
async function agentPanelMayEnd(action: SessionEnd): Promise<boolean> {
  const panel = agentPanel;
  if (panel === null || !panel.isWorking) return true;
  if (!(await panel.confirmEnd(action))) return false;
  panel.end();
  return true;
}

// ─── Third-party licenses ────────────────────────────────────────────────────

let licensesWindow: BrowserWindow | null = null;

/**
 * The notices of the open-source software Folio includes, in a window of
 * their own: third-party-licenses.txt, written by the frontend build and
 * desktop/scripts/copy-renderer.mjs.
 */
function showThirdPartyLicenses(): void {
  if (licensesWindow !== null) {
    licensesWindow.focus();
    return;
  }
  const win = new BrowserWindow({
    width: 760,
    height: 640,
    title: "Third-Party Licenses",
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true },
  });
  licensesWindow = win;
  win.on("closed", () => {
    licensesWindow = null;
  });
  win.on("page-title-updated", (event) => event.preventDefault());
  // Plain text: nothing to open or navigate to
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  void win.loadURL(`${APP_ORIGIN}/third-party-licenses.txt`);
}

function createWindow(): BrowserWindow {
  // Where the window was last time, if that's still on a display
  const saved = loadWindowState();
  const win = new BrowserWindow({
    ...(saved === null ? DEFAULT_SIZE : saved.bounds),
    minWidth: 640,
    minHeight: 400,
    title: APP_NAME,
    backgroundColor: windowBackgroundColor(),
    show: false,
    // macOS: hide the title bar and inset the window buttons into the app's
    // 35px header row (--header-height), as VS Code does
    ...(process.platform === "darwin"
      ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 13, y: 11 } }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  // Keep the workspace name in the title instead of index.html's <title>
  win.on("page-title-updated", (event) => event.preventDefault());
  win.once("ready-to-show", () => {
    if (saved?.maximized) win.maximize();
    win.show();
  });
  trackWindowState(win);

  // Links in documents open in the browser, never inside the app window
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (isRendererUrl(url)) return;
    event.preventDefault();
    openExternal(url);
  });

  // Router pushes (document switches, anchors) are in-page navigations
  win.webContents.on("did-navigate", () => updateNavigationState(win));
  win.webContents.on("did-navigate-in-page", () => updateNavigationState(win));
  win.on("focus", () => updateNavigationState(win));

  updateWindowTitle(win);
  void win.loadURL(rendererUrl());
  agentPanel = createAgentPanel(win);
  // Closing the window ends the panel's session (and quits, but on macOS)
  win.on("close", (event) => {
    if (mainWindow !== win || agentPanel?.isWorking !== true) return;
    event.preventDefault();
    void agentPanelMayEnd(process.platform === "darwin" ? "close" : "quit").then((close) => close && win.close());
  });

  // A file or folder asked for at launch opens; with none and no folder
  // open, the page shows its welcome (first-run.md §1)
  win.webContents.once("did-finish-load", () => {
    windowReady = true;
    const paths = takePendingPaths();
    if (paths.length > 0) requestOpen(paths);
  });

  win.on("closed", () => {
    if (mainWindow === win) {
      mainWindow = null;
      windowReady = false;
      agentPanel = null;
      agentPanelLayout = { ...agentPanelLayout, height: 0, width: 0 };
    }
  });
  return win;
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

app.setName(APP_NAME);

// macOS adds Start Dictation… and Emoji & Symbols to any menu titled "Edit";
// a document viewer has no use for them
if (process.platform === "darwin") {
  systemPreferences.setUserDefault("NSDisabledDictationMenuItem", "boolean", true);
  systemPreferences.setUserDefault("NSDisabledCharacterPaletteMenuItem", "boolean", true);
}

// One app instance: launching it again (e.g. `Folio.exe notes.md`) hands
// the paths to the running one instead of opening a second window
const isPrimaryInstance = app.requestSingleInstanceLock();
if (!isPrimaryInstance) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv, workingDirectory) => {
    const paths = pathsFromArgv(argv, workingDirectory, app.isPackaged);
    if (paths.length > 0) requestOpen(paths);
    else if (mainWindow !== null) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

// macOS: Finder (double-click, Open With, drop on the Dock icon) and
// `open -a Folio …`. Can arrive before `ready` when it launches the app.
app.on("open-file", (event, target) => {
  event.preventDefault();
  requestOpen([target]);
});

void app.whenReady().then(() => {
  if (!isPrimaryInstance) return;
  pendingPaths.push(...pathsFromArgv(process.argv, process.cwd(), app.isPackaged));
  settings = loadSettings();
  loadViewState();
  applyTheme();
  // The OS switching light/dark (or our own setting) repaints the windows' background
  nativeTheme.on("updated", () => {
    for (const win of BrowserWindow.getAllWindows()) win.setBackgroundColor(windowBackgroundColor());
  });
  recentWorkspaces = loadRecentWorkspaces();
  // Also records the workspace of installs that predate the recent list
  if (settings.workspace !== null && recentWorkspaces[0] !== settings.workspace) {
    recentWorkspaces = addRecentWorkspace(recentWorkspaces, settings.workspace);
  }
  protocol.handle(APP_SCHEME, handleAppRequest);
  // Pages need no camera, microphone, notifications, geolocation, … (reply
  // notifications come from the main process, replyAlerts.ts)
  // Only writing to the clipboard, for code blocks' copy buttons.
  const allowed = (permission: string) => permission === "clipboard-sanitized-write";
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => callback(allowed(permission)));
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => allowed(permission));
  registerIpcHandlers();
  registerAgentIpc((sender) => (agentPanel?.handles(sender) ? agentPanel : null));
  watchSettings(applySettings);
  watchCustomCss((css) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send("custom-css:changed", css);
  });
  agents.start();
  requests.start();
  restartWatcher();
  watchMarks(marks.folder, (id) => marks.changedOutside(id), notifyMarksChanged);
  void checkReplies().catch(() => {});
  // First what a removal cut short left: its records point at snapshots too
  void finishRemovals(stores.dataDir, moveToTrash)
    .then(() => collectSnapshots(stores))
    .catch(() => {});
  // Coming back to the window: a branch made or checked out elsewhere shows
  app.on("browser-window-focus", () => void refreshGit());
  Menu.setApplicationMenu(buildMenu());
  mainWindow = createWindow();
  initUpdater(() => agentPanelMayEnd("update"));

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
  });
});

// View preferences are saved with a short delay: write what's pending.
// Agents waiting for notes stop: none can come once the app is gone
app.on("before-quit", (event) => {
  // The agent panel's session working on notes: quit once the user agrees
  if (agentPanel?.isWorking === true) {
    event.preventDefault();
    void agentPanelMayEnd("quit").then((quit) => quit && app.quit());
    return;
  }
  if (hasPendingViewState()) saveViewState();
  agents.endAllOnQuit();
  agentPanel?.dispose();
});

// A termination signal (logout, a process manager) quits like ⌘Q, so the
// save above runs too. Nobody is there to ask about the agent's work
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    agentPanel?.end();
    app.quit();
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
