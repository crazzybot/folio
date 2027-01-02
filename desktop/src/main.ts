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
  utilityProcess,
} from "electron";
import type { IpcMainInvokeEvent, MenuItemConstructorOptions, UtilityProcess, WebContents } from "electron";
import { createWriteStream, existsSync, promises as fs, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  addRecentWorkspace,
  clearRecentWorkspaces,
  loadRecentWorkspaces,
  removeRecentWorkspace,
} from "./recent";
import { serveImage } from "../../packages/core/src/images";
import { canInstallCommand, installCommand } from "./cli";
import { ensureCustomCss, readCustomCss, watchCustomCss } from "./customCss";
import { AgentPanel, isPanelPosition, isPanelTab, panelSize, registerAgentIpc } from "./agentPanel";
import type { AgentSetup, RestartReason, SessionEnd } from "./agentPanel";
import { readClaudeFiles } from "./agentSetup";
import type { PanelLayout, PanelPosition, PanelSize, PanelTab, PanelTabState } from "./agentPanel";
import { DEFAULT_AGENT_COMMAND } from "./agentLaunch";
import type { AgentSession } from "../../packages/core/src/agents";
import { editorName, openInEditor } from "./editor";
import { openLinkedFile } from "./files";
import { branchesOf } from "../../packages/core/src/git";
import type { Repository } from "../../packages/core/src/git";
import { classifyPath, fileInWorkspace, folderInWorkspace, freeName, locationInWorkspace, pathsFromArgv } from "./openPaths";
import { sessionLabels } from "../../packages/core/src/sessionLabels";
import { defaultDataDir } from "../../packages/core/src/marks";
import type { DocumentMarks } from "../../packages/core/src/marks";
import type { StoredData, StoredMove, StoredPart, StoredRemoval } from "../../packages/core/src/storedDataTypes";
import { findDocument, stableId } from "../../packages/core/src/scanner";
import type { ScanOptions } from "../../packages/core/src/scanner";
import {
  DEFAULT_SETTINGS,
  DEFAULT_SKIP_DIRS,
  isTheme,
  loadSettings,
  normalizeSettings,
  saveSettings,
  sharedPath,
  watchSettings,
} from "./settings";
import type { Settings, Theme } from "./settings";
import { hasPendingViewState, loadViewState, saveViewState, setViewState, viewStateSnapshot } from "./viewState";
import { checkForUpdatesNow, initUpdater } from "./updater";
import { alertText, ReplyAlerts, unseenNotes } from "./replyAlerts";
import { newsText } from "../../packages/core/src/requests";
import type { RequestNews } from "../../packages/core/src/requests";
import type { MessageRequest } from "../../packages/core/src/requests";
import { contentSecurityPolicy, MIME_TYPES } from "../../packages/core/src/csp";
import { callSocket, ServerTooOld } from "../../packages/core/src/serverClient";
import type { FoundServer } from "../../packages/core/src/serverClient";
import { writeDesktopApp } from "../../packages/core/src/desktopApp";
import { bundledVersion, ServerClient, serverCommand, serverScript, trashable } from "./server";
import { AppWorkspace } from "./appWorkspace";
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
  // The page calls the Folio server for its data: its CSP names that server, and only it
  const server = path.extname(filePath) === ".html" ? await serverForPage() : null;
  return new Response(body, {
    headers: {
      "content-type": MIME_TYPES[path.extname(filePath)] ?? "application/octet-stream",
      "content-security-policy": contentSecurityPolicy(server === null ? [] : [serverOrigin(server)]),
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

/** The open folder on the Folio server (appWorkspace.ts); null with none open, or before the server is there. */
let workspace: AppWorkspace | null = null;

/** The open folder on the server, for an action that needs one. */
function openWorkspaceOnServer(): AppWorkspace {
  if (workspace === null) throw new Error("No folder is open");
  return workspace;
}

// Settings → Stored data: done by the server (packages/mcp/src/serve/stored.ts);
// the app asks the user in its dialogs, and moves folders to the Trash for it
const TRASH = process.platform === "win32" ? "Recycle Bin" : "Trash";
let changingStored = false;

/**
 * How long a server call may take. These routes do work, not a health check:
 * listing stored data reads every file in ~/.folio, and a move copies folders,
 * so the health check's two seconds run out on a large data folder.
 */
const SERVER_CALL_MS = 120_000;

/** A route on the server's socket (Stored data, the sample, Compare With); rejects without a server. */
async function serverCall<T>(method: string, route: string, body?: unknown): Promise<T> {
  const server = serverClient?.server ?? null;
  if (server === null) throw new Error("The Folio server isn't running");
  const { status, body: answer } = await callSocket<T & { error?: string }>(server.socket, method, route, body, SERVER_CALL_MS);
  if (status >= 400) throw new Error(answer.error ?? `The Folio server answered ${status}`);
  return answer;
}

type Asked<T> = { status: "failed"; message: string } | ({ status: "ask"; id: string } & T);

/** Remove `part` of row `rowId` once the user confirms; the server checks it again as it is then. */
async function removeStoredRow(win: BrowserWindow, rowId: string, part: StoredPart): Promise<StoredRemoval> {
  const open = settings.workspace;
  const asked = await serverCall<Asked<{ message: string; detail: string; forGood: { message: string; detail: string } }>>("POST", "/stored/confirm", { rowId, part, open });
  if (asked.status === "failed") return asked;
  const cancel = () => void serverCall("POST", "/stored/cancel", { id: asked.id }).catch(() => {});
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    message: asked.message,
    detail: asked.detail,
    buttons: [`Move to ${TRASH}`, "Cancel", "Delete for Good…"],
    defaultId: 1,
    cancelId: 1,
  });
  if (response === 1) {
    cancel();
    return { status: "cancelled" };
  }
  if (response === 2) {
    const again = await dialog.showMessageBox(win, {
      type: "warning",
      message: asked.forGood.message,
      detail: asked.forGood.detail,
      buttons: ["Delete for Good", "Cancel"],
      defaultId: 1,
      cancelId: 1,
    });
    if (again.response !== 0) {
      cancel();
      return { status: "cancelled" };
    }
  }
  return serverCall<StoredRemoval>("POST", "/stored/remove", { id: asked.id, how: response === 2 ? "for-good" : "trash" });
}

/** The server asks: move a folder it set aside to the Trash (Stored data), and say how it went. */
async function trashForServer(id: string, folder: string): Promise<void> {
  const error = await (trashable(defaultDataDir(), folder) ? shell.trashItem(folder) : Promise.reject(new Error("Not a folder Folio set aside"))).then(
    () => null,
    (err: unknown) => (err instanceof Error ? err.message : String(err)),
  );
  await serverCall("POST", "/desktop/trashed", { id, error }).catch(() => {});
}

const replyAlerts = new ReplyAlerts();

/**
 * Agents' replies the user hasn't seen: the Dock badge counts their notes,
 * and new ones get a system notification while Folio isn't the focused app,
 * so the user doesn't have to watch Folio for the agent to finish. Read
 * from the server when its marks change.
 */
async function checkReplies(): Promise<void> {
  const open = workspace;
  if (open === null) return;
  const listing = await open.call<{ documents: DocumentMarks[] }>("GET", "marks");
  const records = listing.documents.map((d) => ({ path: path.join(open.root, d.location), highlights: d.highlights, documentNote: d.note }));
  const { badge, fresh } = replyAlerts.check(unseenNotes(open.root, records));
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

/** **Locate…** on a folder that isn't found: the user picks where it is now, and the server moves its data there. */
async function locateStoredRow(win: BrowserWindow, rowId: string): Promise<StoredMove> {
  const open = settings.workspace;
  const row = (await serverCall<StoredData>("GET", `/stored${open === null ? "" : `?open=${encodeURIComponent(open)}`}`)).rows.find((r) => r.id === rowId);
  if (row === undefined) return { status: "failed", message: "Folio has no data for it any more." };
  // The closest folder above it that's still there
  const shown = row.folder === null ? os.homedir() : row.folder.startsWith("~") ? os.homedir() + row.folder.slice(1) : row.folder;
  let near = path.dirname(shown);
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
  const planned = await serverCall<Asked<{ warning: boolean; message: string; detail: string }>>("POST", "/stored/plan-move", { rowId, to: folder, open });
  if (planned.status === "failed") return planned;
  const { response } = await dialog.showMessageBox(win, {
    type: planned.warning ? "warning" : "question",
    message: planned.message,
    detail: planned.detail,
    buttons: ["Move Data", "Cancel"],
    // Merged data can't be told apart again: not by a hasty Return on the wrong folder
    defaultId: planned.warning ? 1 : 0,
    cancelId: 1,
  });
  if (response !== 0) {
    void serverCall("POST", "/stored/cancel", { id: planned.id }).catch(() => {});
    return { status: "cancelled" };
  }
  return serverCall<StoredMove>("POST", "/stored/move", { id: planned.id });
}

/** The repository at `location` (from the page) in the open folder's git state, as the server last told. */
function repositoryAtLocation(location: unknown): Repository | undefined {
  return workspace?.git?.repositories.find((repo) => repo.location === location);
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
  // Settings → Stored data. The page names a row, never a path or a file
  ipcMain.handle("stored:list", async (event): Promise<StoredData> => {
    assertTrustedSender(event);
    const open = settings.workspace;
    return serverCall<StoredData>("GET", `/stored${open === null ? "" : `?open=${encodeURIComponent(open)}`}`);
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
    await shell.openPath(defaultDataDir());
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

  // The page's workspace on the Folio server, its data's source
  // (docs/design/folio-server.md, The desktop app): null without a server or
  // a workspace. The dev server's page calls its own origin, which Vite
  // forwards to the server (frontend/scripts/serverProxy.ts)
  ipcMain.handle("server:workspace", async (event): Promise<PageServer> => {
    assertTrustedSender(event);
    const server = DEV_SERVER_URL === undefined ? (serverClient?.server ?? null) : await serverForPage();
    if (server === null || server.pid !== pageServer?.pid) {
      return { kind: "unavailable", message: lastServerError ?? "The Folio server didn't start.", tooOld: lastServerTooOld };
    }
    if (settings.workspace === null) return { kind: "none" };
    try {
      const opened = await callSocket<{ id: string; error?: string }>(server.socket, "POST", "/w", { root: settings.workspace });
      if (opened.status !== 200) return { kind: "unavailable", message: opened.body.error ?? `The Folio server answered ${opened.status}.`, tooOld: false };
      const token = await callSocket<{ token: string }>(server.socket, "GET", `/w/${opened.body.id}/token`);
      if (token.status !== 200) return { kind: "unavailable", message: `The Folio server answered ${token.status}.`, tooOld: false };
      return { kind: "server", origin: DEV_SERVER_URL === undefined ? serverOrigin(server) : "", id: opened.body.id, token: token.body.token };
    } catch (err) {
      return { kind: "unavailable", message: (err as Error).message, tooOld: false };
    }
  });

  // Restart Folio Server (docs/design/folio-server.md, Versions): from the
  // banner saying a newer Folio is installed, or the window refused by a
  // server too old for the app. A new server reloads the window (onConnected)
  ipcMain.handle("server:restart", async (event): Promise<void> => {
    assertTrustedSender(event);
    const refused = pageServer === null;
    const server = (await serverClient?.restart()) ?? null;
    if (server === null) throw new Error(lastServerError ?? "The Folio server didn't start.");
    // Refused at start, the app never opened its folder: the page loads again for it
    if (refused && settings.workspace !== null && workspace === null) void openOnServer(settings.workspace);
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
          ? repositoryAtLocation(repositoryAt)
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
  // workspace, and opening it, which checks again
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
    const file = await fileInWorkspace(settings.workspace, location);
    if (file !== null) await openCodeInEditor(win, file, lineNumber(line));
  });

  // Delete Conversation: its requests. There's no undo, so it asks first,
  // unless there's only a message nobody answered
  ipcMain.handle("requests:remove", async (event, value: unknown): Promise<void> => {
    assertTrustedSender(event);
    const open = openWorkspaceOnServer();
    const ids = Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
    const known = (await open.call<MessageRequest[]>("GET", "requests")).filter((r) => ids.includes(r.id));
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
    await open.call("POST", "requests/remove", { ids });
  });

  // The status bar's Live pill: End Review Loop for its sessions, below the point (x, y)
  ipcMain.handle("agents:menu", (event, pids: unknown, x: unknown, y: unknown): void => {
    assertTrustedSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const items = liveMenuItems(pids);
    if (win === null || items.length === 0 || typeof x !== "number" || typeof y !== "number") return;
    Menu.buildFromTemplate(items).popup({ window: win, x: Math.round(x), y: Math.round(y) });
  });
  // The status bar's branch menu, for the repository at `location`, below the point (x, y)
  ipcMain.handle("git:menu", async (event, location: unknown, x: unknown, y: unknown): Promise<void> => {
    assertTrustedSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const repository = repositoryAtLocation(location);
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
  // The round's hand-off: the repository's folder in the editor, or the file manager without one
  ipcMain.handle("git:open-in-editor", async (event, location: unknown): Promise<void> => {
    assertTrustedSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const repository = repositoryAtLocation(location);
    if (win === null || repository === undefined) return;
    if (editorName(settings.editor) === null) await shell.openPath(repository.root);
    else await openFileInEditor(win, repository.root);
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
// The open folder, on the Folio server (appWorkspace.ts)
// ---------------------------------------------------------------------------

/**
 * Open the settings' workspace on the Folio server. The one left ends its
 * review loops, unless a browser tab is still open on it (the server
 * checks): nothing else could send them notes.
 */
function restartWatcher(): void {
  const folder = settings.workspace;
  // The same folder with new scan options: the server reads them from the shared settings
  if (workspace !== null && workspace.root === folder) return;
  const previous = workspace;
  workspace = null;
  if (previous !== null) {
    void previous.leave("closed").finally(() => previous.close());
    void agentPanel?.updateLoop([]);
  }
  if (folder !== null) void openOnServer(folder);
}

/** Open `folder` on the server, once it's there, unless another was chosen meanwhile. */
async function openOnServer(folder: string): Promise<void> {
  const server = (await serverClient?.ready(SERVER_WAIT_MS)) ?? null;
  if (server === null || settings.workspace !== folder) return;
  const opened = new AppWorkspace({ socket: server.socket, root: folder, onEvent: onWorkspaceEvent });
  try {
    await opened.open();
  } catch (err) {
    console.error(`Folio server: ${(err as Error).message}`);
    return;
  }
  if (settings.workspace !== folder || workspace !== null) {
    opened.close();
    return;
  }
  workspace = opened;
  // The agent panel's own session among them: its header shows the loop
  void agentPanel?.updateLoop(opened.sessions);
  void checkReplies().catch(() => {});
}

/** What main does with the open folder's events; the page follows them itself. */
function onWorkspaceEvent(name: string, data: unknown): void {
  if (name === "agents:changed") void agentPanel?.updateLoop(workspace?.sessions ?? []);
  if (name === "marks:changed") void checkReplies().catch(() => {});
  if (name === "requests:news") showRequestNews(data as RequestNews);
}

/** A notification of agents' answers to messages: in the background only, since in front the status bar says it. */
function showRequestNews(news: RequestNews): void {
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
}

// ---------------------------------------------------------------------------
// Agents in a review loop (packages/core/src/agents.ts)
// ---------------------------------------------------------------------------

/**
 * End Review Loop, for each live session among `pids` (from the page, so
 * checked against the sessions we know): one item, or one per session.
 */
function endLoopItems(pids: unknown): MenuItemConstructorOptions[] {
  const sessions = liveSessions(pids);
  const labels = sessionLabels(sessions, loopFolder);
  return sessions.map((s) => ({
    label: sessions.length === 1 ? "End Review Loop" : `End Review Loop: ${labels.get(s.pid) ?? s.client}`,
    click: () => void workspace?.endLoops([s.pid]),
  }));
}

/** The live sessions among `pids` (from the page, so checked against the sessions we know). */
function liveSessions(pids: unknown): AgentSession[] {
  return workspace?.liveSessions(pids) ?? [];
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
      ? [{ label: "End All Review Loops", click: () => void workspace?.endLoops(sessions.map((s) => s.pid)) }]
      : []),
  ];
}

// ---------------------------------------------------------------------------
// Git: branches and worktrees (see git.ts)
// ---------------------------------------------------------------------------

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
    void serverCall("POST", "/git-base", { repository: mainCheckout, base: choice }).catch((err: unknown) => console.error(`Folio server: ${(err as Error).message}`));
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
    // The server's copy of the sample, with its notes, in the folder chosen
    await serverCall("POST", "/sample", { folder });
  } catch (error) {
    const exists = error instanceof Error && error.message === "exists";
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
  // Always write the current values so every option is visible to edit.
  // The shared file: the one the MCP server and browser tabs read too
  saveSettings(settings);
  const error = await shell.openPath(sharedPath());
  if (error) {
    await dialog.showMessageBox(win, {
      type: "warning",
      message: "Couldn't open the settings file",
      detail: `${error}\n\nEdit it manually at:\n${sharedPath()}`,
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
    // New scan options: the server tells the page, which refreshes its list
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

/** The file shown from the Files tab, at /file?path=… (frontend/src/files.ts), or null: a document is, or nothing. */
async function currentFilePath(win: BrowserWindow): Promise<string | null> {
  const { pathname, searchParams } = new URL(win.webContents.getURL());
  const location = pathname === "/file" ? searchParams.get("path") : null;
  return location === null || settings.workspace === null ? null : fileInWorkspace(settings.workspace, location);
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

/** Open the document or file shown in the editor; a document at the section being read. */
async function openCurrentInEditor(win: BrowserWindow, line: number | undefined): Promise<void> {
  const other = await currentFilePath(win);
  if (other !== null) {
    await openCodeInEditor(win, other);
    return;
  }
  const file = await currentDocPath(win);
  if (file !== null) await openFileInEditor(win, file, line);
}

/** Open a file that isn't a document. Never in the default app on Windows and Linux: it could run a script. */
async function openCodeInEditor(win: BrowserWindow, file: string, line?: number): Promise<void> {
  if (process.platform !== "darwin" && settings.editor === null) return;
  await openFileInEditor(win, file, line);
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
  const file = (await currentFilePath(win)) ?? (await currentDocPath(win));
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
            { label: "Show or Hide Resolved Notes", click: withWindow((win) => win.webContents.send("find:command", "notes-resolved")) },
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
    loops: () => workspace?.sessions ?? [],
    endLoop: (pid) => void workspace?.endLoops([pid]),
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

/**
 * ~/.folio/desktop.json: where this app is, so `/folio:open` opens a
 * workspace here rather than in a browser tab (packages/core/src/desktopApp.ts).
 * Packaged builds only: a dev build isn't the app the user installed.
 */
function recordDesktopApp(): void {
  if (!app.isPackaged) return;
  const executable = app.getPath("exe");
  // …/Folio.app/Contents/MacOS/Folio
  const bundle = process.platform === "darwin" ? path.resolve(executable, "..", "..", "..") : null;
  try {
    writeDesktopApp(defaultDataDir(), {
      executable,
      bundle: bundle !== null && bundle.endsWith(".app") ? bundle : null,
      appVersion: app.getVersion(),
      started: new Date().toISOString(),
    });
  } catch {
    // Not recorded: /folio:open opens a browser tab instead
  }
}

/** The app as a client of the Folio server (server.ts), from startup to quit. */
let serverClient: ServerClient | null = null;
/** Why the app last couldn't reach the server, for the window to say; null once it did. */
let lastServerError: string | null = null;
/** That reason was a server too old for the app: the window offers Restart Folio Server. */
let lastServerTooOld = false;

/** The page's source of data (frontend/src/main.tsx): its workspace on the server, no folder, or why there's no server. */
type PageServer = { kind: "server"; origin: string; id: string; token: string } | { kind: "none" } | { kind: "unavailable"; message: string; tooOld: boolean };
/** The server the window's page was served for (its CSP names its port), or null. */
let pageServer: FoundServer | null = null;

function serverOrigin(server: FoundServer): string {
  return `http://127.0.0.1:${server.port}`;
}

/**
 * Compare With was kept in the app's data folder before the server kept it
 * (~/.folio/git-bases.json): the choices go to the server once, and the
 * app's file goes.
 */
async function handOverGitBases(): Promise<void> {
  const older = path.join(app.getPath("userData"), "git-bases.json");
  let text: string;
  try {
    text = await fs.readFile(older, "utf8");
  } catch {
    return;
  }
  const bases: unknown = JSON.parse(text === "" ? "{}" : text);
  await serverCall("POST", "/git-base/adopt", { bases });
  await fs.rm(older, { force: true });
}

/** The server for a page about to load: the one connected, else the one starting, waited for a while. */
async function serverForPage(): Promise<FoundServer | null> {
  const server = (await serverClient?.ready(SERVER_WAIT_MS)) ?? null;
  pageServer = server;
  return server;
}

/** How long a page waits for the server to start before loading without it. */
const SERVER_WAIT_MS = 8_000;

/** The Folio server when the app started it: its child, stopped when the app quits. */
let hostedServer: UtilityProcess | null = null;

/**
 * Start the app's copy of the server in a utility process (server.ts): the
 * packaged executable can't run as Node, its `runAsNode` fuse being off.
 */
function forkServer(script: string, args: string[], log: string): void {
  const out = createWriteStream(log, { flags: "a" });
  out.on("error", () => {});
  const child = utilityProcess.fork(script, args, { stdio: "pipe", serviceName: "Folio Server" });
  child.stdout?.pipe(out, { end: false });
  child.stderr?.pipe(out, { end: false });
  child.once("exit", () => {
    out.end();
    if (hostedServer === child) hostedServer = null;
  });
  hostedServer = child;
}

/** Find or start the Folio server, and hold it while the app runs. Best effort: the app works without it for now. */
function connectServer(): void {
  const script = serverScript(app.isPackaged, process.resourcesPath, app.getAppPath());
  serverClient = new ServerClient({
    dataDir: defaultDataDir(),
    command: serverCommand(script, forkServer),
    clientVersion: bundledVersion(script),
    onError: (error) => {
      lastServerError = error.message;
      lastServerTooOld = error instanceof ServerTooOld;
      console.error(`Folio server: ${error.message}`);
    },
    // `/folio:open` in an agent, with the app running: as Open With does
    onEvent: (event) => {
      if (event.event === "open") requestOpen([event.root]);
      // Stored data: the server can't use the system's Trash
      else void trashForServer(event.id, event.folder);
    },
    // A new server (restarted): its port and tokens are new, so the page loads again
    onConnected: (server) => {
      lastServerError = null;
      lastServerTooOld = false;
      void handOverGitBases().catch((err: unknown) => console.error(`Folio server: ${(err as Error).message}`));
      if (pageServer === null || server.pid === pageServer.pid) return;
      // The open folder, on the new server
      const previous = workspace;
      workspace = null;
      previous?.close();
      if (settings.workspace !== null) void openOnServer(settings.workspace);
      if (mainWindow !== null) mainWindow.webContents.reload();
    },
  });
  void serverClient.connect();
}

void app.whenReady().then(() => {
  if (!isPrimaryInstance) return;
  pendingPaths.push(...pathsFromArgv(process.argv, process.cwd(), app.isPackaged));
  settings = loadSettings();
  loadViewState();
  recordDesktopApp();
  connectServer();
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
  restartWatcher();
  // Coming back to the window: a branch made or checked out elsewhere shows
  app.on("browser-window-focus", () => void workspace?.refreshGit().catch(() => {}));
  Menu.setApplicationMenu(buildMenu());
  mainWindow = createWindow();
  initUpdater(() => agentPanelMayEnd("update"));

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
  });
});

/** Whether quitting already asked the server to end the open folder's loops. */
let leftOnQuit = false;
/** How long quitting waits for the server to end them. */
const QUIT_WAIT_MS = 1_500;

// View preferences are saved with a short delay: write what's pending.
// Agents waiting for notes stop: none can come once the app is gone
app.on("before-quit", (event) => {
  // The agent panel's session working on notes: quit once the user agrees
  if (agentPanel?.isWorking === true) {
    event.preventDefault();
    void agentPanelMayEnd("quit").then((quit) => quit && app.quit());
    return;
  }
  // The open folder's review loops end, unless a browser tab can still send
  // them notes (the server checks): asked once, waiting a moment at most
  const leaving = workspace;
  if (leaving !== null && !leftOnQuit) {
    event.preventDefault();
    leftOnQuit = true;
    void Promise.race([leaving.leave("quit"), new Promise((resolve) => setTimeout(resolve, QUIT_WAIT_MS))]).finally(() => app.quit());
    return;
  }
  if (hasPendingViewState()) saveViewState();
  workspace?.close();
  serverClient?.close();
  // A server the app started goes with it, removing its files (SIGTERM);
  // agents on it start their own
  hostedServer?.kill();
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
