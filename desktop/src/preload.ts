/**
 * preload.ts — Exposes the document API to the renderer as `window.markdownApi`.
 *
 * Runs sandboxed, so it may only import `electron`. See frontend/src/api.ts
 * for the consumer.
 */

import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { IpcRendererEvent } from "electron";

interface NavigationState {
  canGoBack: boolean;
  canGoForward: boolean;
}

// View preferences, loaded once so the page can read them synchronously
// (see frontend/src/storage.ts and viewState.ts)
const viewState = new Map<string, string>(Object.entries(ipcRenderer.sendSync("view-state:load") as Record<string, string>));

// Exposed as folioShell: the page's entry (frontend/src/main.tsx) builds
// window.markdownApi from it, with the data over the Folio server's API
// when there is one (an exposed object can't be replaced)
contextBridge.exposeInMainWorld("folioShell", {
  platform: process.platform,
  /** The workspace on the Folio server, for the page's data: its origin, id and token; null without one. */
  server: () => ipcRenderer.invoke("server:workspace"),
  viewState: {
    get: (key: string): string | null => viewState.get(key) ?? null,
    set: (key: string, value: string): void => {
      viewState.set(key, value);
      ipcRenderer.send("view-state:set", key, value);
    },
  },
  // Fixed for the page's life: opening another workspace reloads the page
  workspacePath: ipcRenderer.sendSync("workspace:path") as string | null,
  // Workspace images are served by the main process (images.ts) from the app's origin
  workspaceFileBaseUrl: "app://bundle/@workspace/",
  listDocuments: () => ipcRenderer.invoke("documents:list"),
  getDocumentContent: (id: string) => ipcRenderer.invoke("documents:content", id),
  searchDocuments: (query: string) => ipcRenderer.invoke("documents:search", query),
  listAttachments: () => ipcRenderer.invoke("attachments:list"),
  getNavigationState: () => ipcRenderer.invoke("navigation:state"),
  /** Subscribe to back/forward availability; returns an unsubscribe function. */
  onNavigationStateChange: (callback: (state: NavigationState) => void) => {
    const listener = (_event: IpcRendererEvent, state: NavigationState) => callback(state);
    ipcRenderer.on("navigation:state", listener);
    return () => {
      ipcRenderer.removeListener("navigation:state", listener);
    };
  },
  getTheme: () => ipcRenderer.invoke("theme:get"),
  setTheme: (theme: string) => ipcRenderer.invoke("theme:set", theme),
  /** Subscribe to theme setting changes (menu, settings.json); returns an unsubscribe function. */
  onThemeChange: (callback: (theme: string) => void) => {
    const listener = (_event: IpcRendererEvent, theme: string) => callback(theme);
    ipcRenderer.on("theme:changed", listener);
    return () => {
      ipcRenderer.removeListener("theme:changed", listener);
    };
  },
  /** Settings the in-app panel shows and edits (see SettingsView in main.ts). */
  settings: {
    get: () => ipcRenderer.invoke("settings:get"),
    set: (patch: Record<string, unknown>) => ipcRenderer.invoke("settings:set", patch),
    chooseWorkspace: () => ipcRenderer.invoke("settings:choose-workspace"),
    newProject: () => ipcRenderer.invoke("settings:new-project"),
    openSample: () => ipcRenderer.invoke("settings:open-sample"),
    openFile: () => ipcRenderer.invoke("settings:open-file"),
    editCustomCss: () => ipcRenderer.invoke("settings:edit-custom-css"),
    /** Subscribe to settings changes from any source; returns an unsubscribe function. */
    onChange: (callback: (settings: unknown) => void) => {
      const listener = (_event: IpcRendererEvent, settings: unknown) => callback(settings);
      ipcRenderer.on("settings:changed", listener);
      return () => {
        ipcRenderer.removeListener("settings:changed", listener);
      };
    },
    /** Subscribe to the Settings… menu item; returns an unsubscribe function. */
    onShow: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on("settings:show", listener);
      return () => {
        ipcRenderer.removeListener("settings:show", listener);
      };
    },
  },
  /** Settings → Stored data: what Folio keeps in ~/.folio, by folder (storedData.ts). */
  stored: {
    list: () => ipcRenderer.invoke("stored:list"),
    remove: (rowId: string, part: string) => ipcRenderer.invoke("stored:remove", rowId, part),
    locate: (rowId: string) => ipcRenderer.invoke("stored:locate", rowId),
    reveal: () => ipcRenderer.invoke("stored:reveal"),
  },
  /** Subscribe to Edit menu commands for the find bar and search; returns an unsubscribe function. */
  onFindCommand: (callback: (command: string) => void) => {
    const listener = (_event: IpcRendererEvent, command: string) => callback(command);
    ipcRenderer.on("find:command", listener);
    return () => {
      ipcRenderer.removeListener("find:command", listener);
    };
  },
  /** The user's custom.css, or null. */
  getCustomCss: () => ipcRenderer.invoke("custom-css:get"),
  /** Subscribe to custom.css changes; returns an unsubscribe function. */
  onCustomCssChange: (callback: (css: string | null) => void) => {
    const listener = (_event: IpcRendererEvent, css: string | null) => callback(css);
    ipcRenderer.on("custom-css:changed", listener);
    return () => {
      ipcRenderer.removeListener("custom-css:changed", listener);
    };
  },
  /** The editor File → Open in Editor uses, by name; null for the default app. */
  getEditorName: () => ipcRenderer.invoke("editor:name"),
  /** Open the shown document in that editor, at a line of its source (1-based) when it can. */
  openInEditor: (line?: number) => ipcRenderer.invoke("editor:open", line),
  /** The absolute path of a file in the workspace a message or document names, or null when there's none. */
  findCode: (location: string) => ipcRenderer.invoke("editor:find-code", location),
  /** Open that file in the editor, at `line` when it can. */
  openCode: (location: string, line?: number) => ipcRenderer.invoke("editor:open-code", location, line),
  /** Subscribe to changes of the editor setting; returns an unsubscribe function. */
  onEditorChange: (callback: (name: string | null) => void) => {
    const listener = (_event: IpcRendererEvent, name: string | null) => callback(name);
    ipcRenderer.on("editor:changed", listener);
    return () => {
      ipcRenderer.removeListener("editor:changed", listener);
    };
  },
  /** The file-system path of a dropped File ("" if it has none), for openPath. */
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  /** Open a file a document links to, in its default app (only safe types; see files.ts). */
  openLinkedFile: (location: string) => ipcRenderer.invoke("workspace:open-file", location),
  /** Open a markdown file or a folder, as File → Open Folder… or Open With would. */
  openPath: (target: string) => ipcRenderer.invoke("workspace:open-path", target),
  /** The status bar's workspace menu (Open Folder…, Reveal, Copy Path, recent folders) at (x, y). */
  showWorkspaceMenu: (x: number, y: number) => ipcRenderer.invoke("workspace:menu", x, y),
  /** Subscribe to markdown changes in the workspace; returns an unsubscribe function. */
  onWorkspaceChange: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on("workspace:changed", listener);
    return () => {
      ipcRenderer.removeListener("workspace:changed", listener);
    };
  },
  /** Highlights, bookmarks and document notes (see marks.ts); the same shapes as the REST API. */
  marks: {
    list: () => ipcRenderer.invoke("marks:list"),
    addHighlight: (docId: string, body: unknown) => ipcRenderer.invoke("marks:highlight-add", docId, body),
    updateHighlight: (docId: string, highlightId: string, body: unknown) =>
      ipcRenderer.invoke("marks:highlight-update", docId, highlightId, body),
    deleteHighlight: (docId: string, highlightId: string) =>
      ipcRenderer.invoke("marks:highlight-delete", docId, highlightId),
    addBookmark: (docId: string, body: unknown) => ipcRenderer.invoke("marks:bookmark-add", docId, body),
    deleteBookmark: (docId: string, bookmarkId: string) => ipcRenderer.invoke("marks:bookmark-delete", docId, bookmarkId),
    setNote: (docId: string, body: unknown) => ipcRenderer.invoke("marks:note-set", docId, body),
    deleteNote: (docId: string) => ipcRenderer.invoke("marks:note-delete", docId),
    relink: (recordId: string, docId: string) => ipcRenderer.invoke("marks:relink", recordId, docId),
    forget: (recordId: string) => ipcRenderer.invoke("marks:forget", recordId),
    send: (docs: unknown, markSent: boolean, agent: string | null = null, message: unknown = null) =>
      ipcRenderer.invoke("marks:send", docs, markSent, agent, message),
    unsend: (round: unknown) => ipcRenderer.invoke("marks:unsend", round),
    reply: (docId: string, highlightId: string | null, text: string, choice?: number) =>
      ipcRenderer.invoke("marks:reply", docId, highlightId, text, choice),
    editReply: (docId: string, highlightId: string | null, replyId: string, text: string, choice?: number | null) =>
      ipcRenderer.invoke("marks:editReply", docId, highlightId, replyId, text, choice),
    deleteReply: (docId: string, highlightId: string | null, replyId: string) =>
      ipcRenderer.invoke("marks:deleteReply", docId, highlightId, replyId),
    markSeen: (docId: string, highlightId: string | null, status: string | null = null) =>
      ipcRenderer.invoke("marks:seen", docId, highlightId, status),
    /** Subscribe to marks changes from any window; returns an unsubscribe function. */
    onChange: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on("marks:changed", listener);
      return () => {
        ipcRenderer.removeListener("marks:changed", listener);
      };
    },
  },
  /** The workspace's git repositories: branches, worktrees and changed documents (see git.ts). */
  git: {
    state: () => ipcRenderer.invoke("git:state"),
    /** The last commit that touched a document, for its hover card. */
    lastCommit: (docId: string) => ipcRenderer.invoke("git:last-commit", docId),
    /** The branch menu of the repository at `location`, at the point (x, y). */
    showMenu: (location: string, x: number, y: number) => ipcRenderer.invoke("git:menu", location, x, y),
    /** What's not committed in the repository at `location`: the round (round-summary.md). */
    round: (location: string) => ipcRenderer.invoke("git:round", location),
    /** Open the repository at `location` in the editor, or the file manager without one. */
    openInEditor: (location: string) => ipcRenderer.invoke("git:open-in-editor", location),
    /** The branch menu's This Round… for the repository at `location`; returns an unsubscribe function. */
    onShowRound: (callback: (location: string) => void) => {
      const listener = (_event: IpcRendererEvent, location: unknown) => {
        if (typeof location === "string") callback(location);
      };
      ipcRenderer.on("round:show", listener);
      return () => {
        ipcRenderer.removeListener("round:show", listener);
      };
    },
    /** Subscribe to changes (a checkout, a new worktree); returns an unsubscribe function. */
    onChange: (callback: (state: unknown) => void) => {
      const listener = (_event: IpcRendererEvent, state: unknown) => callback(state);
      ipcRenderer.on("git:changed", listener);
      return () => {
        ipcRenderer.removeListener("git:changed", listener);
      };
    },
  },
  /** Agents waiting for review notes on the workspace (see agents.ts). */
  agents: {
    list: () => ipcRenderer.invoke("agents:list"),
    /** End Review Loop for these sessions, in a menu at the point (x, y). */
    showMenu: (pids: number[], x: number, y: number) => ipcRenderer.invoke("agents:menu", pids, x, y),
    /** Subscribe to agents starting, working and stopping; returns an unsubscribe function. */
    onChange: (callback: (sessions: unknown) => void) => {
      const listener = (_event: IpcRendererEvent, sessions: unknown) => callback(sessions);
      ipcRenderer.on("agents:changed", listener);
      return () => {
        ipcRenderer.removeListener("agents:changed", listener);
      };
    },
    /** Subscribe to clicks on a reply notification; returns an unsubscribe function. */
    onShowReplies: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on("replies:show", listener);
      return () => {
        ipcRenderer.removeListener("replies:show", listener);
      };
    },
  },
  /** Messages sent to agents from Folio, and their answers (see requests.ts). */
  requests: {
    list: () => ipcRenderer.invoke("requests:list"),
    /** A message from the Messages panel; `inReplyTo`: the request it answers. */
    send: (message: { text: string; to: number[]; inReplyTo?: string; choice?: number; about?: { kind: "document" | "folder"; path: string } }) => ipcRenderer.invoke("requests:send", message),
    seen: (ids: string[]) => ipcRenderer.invoke("requests:seen", ids),
    /** Delete a conversation: its requests. */
    remove: (ids: string[]) => ipcRenderer.invoke("requests:remove", ids),
    /** Subscribe to requests sent, taken and answered; returns an unsubscribe function. */
    onChange: (callback: (requests: unknown) => void) => {
      const listener = (_event: IpcRendererEvent, requests: unknown) => callback(requests);
      ipcRenderer.on("requests:changed", listener);
      return () => {
        ipcRenderer.removeListener("requests:changed", listener);
      };
    },
    /** Subscribe to clicks on an answer's notification; returns an unsubscribe function. */
    onShow: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on("requests:show", listener);
      return () => {
        ipcRenderer.removeListener("requests:show", listener);
      };
    },
  },
  /** Which version of each document was last read (see reads.ts). */
  reads: {
    list: () => ipcRenderer.invoke("reads:list"),
    mark: (docId: string, sha1: string) => ipcRenderer.invoke("reads:mark", docId, sha1),
    unmark: (docId: string) => ipcRenderer.invoke("reads:unmark", docId),
    /** The text of the version last read; null without one. */
    snapshot: (docId: string) => ipcRenderer.invoke("reads:snapshot", docId),
    markFolder: (folder: string) => ipcRenderer.invoke("reads:mark-folder", folder),
    /** Subscribe to changes from any window; returns an unsubscribe function. */
    onChange: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on("reads:changed", listener);
      return () => {
        ipcRenderer.removeListener("reads:changed", listener);
      };
    },
  },
  /** A folder's context menu in the document list; resolves "focus", "unfocus", "mark-read" or null. */
  showFolderMenu: (
    location: string,
    hasUnread: boolean,
    repository: string | null,
    agentPids: number[],
    focused = false,
    at: { x: number; y: number } | null = null,
  ) => ipcRenderer.invoke("folder:context-menu", location, hasUnread, repository, agentPids, focused, at),
  /** The agent panel (agentPanel.ts): showing and hiding it and where it starts, never the session. */
  agentPanel: {
    toggle: () => ipcRenderer.invoke("agent-panel:toggle"),
    /** Start its session in the workspace, ending one in a folder of it. */
    openInWorkspace: () => ipcRenderer.invoke("agent-panel:open-workspace"),
    isVisible: () => ipcRenderer.invoke("agent-panel:visible"),
    /** What's left to set up for a review loop in Claude Code (Settings → Coding agents). */
    setup: () => ipcRenderer.invoke("agent-panel:setup"),
    onVisibleChange: (callback: (visible: boolean) => void) => {
      const listener = (_event: IpcRendererEvent, visible: boolean) => callback(visible);
      ipcRenderer.on("agent-panel:visible", listener);
      return () => {
        ipcRenderer.removeListener("agent-panel:visible", listener);
      };
    },
    /** Its tabs: the agent's terminal or Messages, which this page draws in the panel's room. */
    toggleTab: (tab: "agent" | "messages") => ipcRenderer.invoke("agent-panel:toggle-tab", tab),
    show: (tab: "agent" | "messages") => ipcRenderer.invoke("agent-panel:show", tab),
    hide: () => ipcRenderer.invoke("agent-panel:hide"),
    tab: () => ipcRenderer.invoke("agent-panel:tab"),
    onTabChange: (callback: (state: { tab: "agent" | "messages"; agent: string }) => void) => {
      const listener = (_event: IpcRendererEvent, state: { tab: "agent" | "messages"; agent: string }) => callback(state);
      ipcRenderer.on("agent-panel:tab", listener);
      return () => {
        ipcRenderer.removeListener("agent-panel:tab", listener);
      };
    },
    /** Messages has answers or questions not seen yet: a dot on its tab in the agent's header. */
    setMessagesNews: (news: boolean) => ipcRenderer.send("agent-panel:news", news),
    /** Messages' edge dragged: the panel's width or height in CSS pixels. */
    setSize: (side: "width" | "height", size: number) => ipcRenderer.send("agent-panel:size", side, size),
    /** The status bar's height, which the panel sits above. */
    setBottomGap: (gap: number) => ipcRenderer.send("agent-panel:gap", gap),
    /** The room the panel takes changed (--agent-panel-width and the others are set), and where it is. */
    onLayoutChange: (callback: (position: "bottom" | "right" | null) => void) => {
      const listener = (_event: IpcRendererEvent, position: "bottom" | "right" | null) => callback(position ?? null);
      ipcRenderer.on("agent-panel:layout", listener);
      return () => {
        ipcRenderer.removeListener("agent-panel:layout", listener);
      };
    },
  },
  /** A document's context menu in the document list; resolves "read", "unread" or null. */
  showDocumentMenu: (docId: string, unread: boolean) => ipcRenderer.invoke("document:context-menu", docId, unread),
});
