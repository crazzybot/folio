/**
 * httpApi.ts — The desktop preload's API (desktop.d.ts), for a browser tab:
 * the same calls over the Folio server's HTTP API and event stream, so the
 * app runs as it does in the desktop window. `browser` is set, and the parts
 * only the desktop has (the agent panel, native menus and dialogs, the
 * editor, Stored data) do nothing here: the page leaves them out
 * (docs/design/folio-server.md, The browser UI).
 */

import type { DesktopSettings, FolioServerApi } from "../desktop";
import type {
  AgentSession,
  Bookmark,
  DocumentContent,
  DocumentMeta,
  DocumentNote,
  DocumentRead,
  FileContent,
  FileEntry,
  FileMatches,
  GitLastCommit,
  GitState,
  Highlight,
  MarksListing,
  MessageRequest,
  NoteImage,
  NavigationState,
  SearchResult,
  SentRound,
  WorkRound,
} from "../types";
import { ApiError, apiClient } from "./client";
import type { ApiClient } from "./client";
import { EventStream } from "./events";
import { MessagesPane } from "./messagesPane";
import type { TabWorkspace } from "./tab";

type DesktopApi = NonNullable<Window["markdownApi"]>;

/** The shared settings as the server shows them (packages/core/src/settings.ts sharedSettingsView). */
interface SharedSettings {
  skipDirs: string[];
  maxDepth: number | null;
  frameworks: boolean;
  reviewIntroOn: boolean;
  reviewIntro: string;
  theme: string;
  editor: string | null;
  defaultSkipDirs: string[];
}

const unsubscribed = () => () => {};
const nothing = async () => {};
const enc = encodeURIComponent;

/** The platform for shortcuts' labels: macOS's ⌘, else Ctrl. */
function platform(): string {
  const data = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform;
  return /mac/i.test(data) ? "darwin" : /win/i.test(data) ? "win32" : "linux";
}

/**
 * View preferences, kept by the server in ~/.folio (core/src/viewState.ts):
 * localStorage would be lost, its origin's port changing with each server.
 * Read at load, then each change is sent; one tab's changes reach another
 * on its next load.
 */
function viewState(client: ApiClient, initial: Record<string, string>): DesktopApi["viewState"] {
  const values = new Map(Object.entries(initial));
  return {
    get: (key) => values.get(key) ?? null,
    set(key, value) {
      if (values.get(key) === value) return;
      values.set(key, value);
      client.call("PATCH", "view-state", { [key]: value }).catch(() => {
        // Not remembered, but still applied
      });
    },
  };
}

/** Back and forward, as far as the page can tell (the Navigation API where there is one). */
function navigationState(): NavigationState {
  const navigation = (window as Window & { navigation?: { canGoBack: boolean; canGoForward: boolean } }).navigation;
  return navigation === undefined ? { canGoBack: window.history.length > 1, canGoForward: false } : { canGoBack: navigation.canGoBack, canGoForward: navigation.canGoForward };
}

/** The API's calls for a workspace's data, over the server's API and events: a tab's, and the desktop app page's (shell.ts). */
export type ServerData = Pick<DesktopApi, "listDocuments" | "getDocumentContent" | "searchDocuments" | "listAttachments" | "files" | "marks" | "images" | "reads" | "onWorkspaceChange"> & {
  folioServer: Pick<FolioServerApi, "newer" | "onNewer">;
  git: Pick<DesktopApi["git"], "state" | "lastCommit" | "onChange" | "round">;
  agents: Pick<DesktopApi["agents"], "list" | "onChange">;
  requests: Pick<DesktopApi["requests"], "list" | "send" | "seen" | "onChange">;
};

export function serverData(client: ApiClient, events: EventStream): ServerData {
  const call = client.call;
  const on = <T>(name: string) => (callback: (data: T) => void) => events.on(name, (data) => callback(data as T));
  return {
    listDocuments: () => call<DocumentMeta[]>("GET", "documents"),
    getDocumentContent: (id) => call<DocumentContent>("GET", `documents/${enc(id)}`),
    searchDocuments: (query) => call<SearchResult[]>("GET", `search?q=${enc(query)}`),
    listAttachments: () => call<string[]>("GET", "attachments"),
    onWorkspaceChange: (callback) => events.on("workspace:changed", () => callback()),
    files: {
      list: (folder) =>
        call<FileEntry[]>("GET", `files?folder=${enc(folder)}`).catch((err: unknown) => {
          // A server from before the Files tab, still running after an update: it doesn't know the route
          if (err instanceof ApiError && err.status === 404 && err.message !== "Folder not found") throw new ApiError(404, "Restart the Folio server to see files: the one running is older");
          throw err;
        }),
      content: (location, showSecret) => call<FileContent>("GET", `files/content?path=${enc(location)}${showSecret ? "&show=1" : ""}`),
      find: (query, folder) => call<FileMatches>("GET", `files/find?q=${enc(query)}&folder=${enc(folder)}`),
      onChange: (callback) => events.on("files:changed", () => callback()),
    },
    folioServer: {
      newer: async () => (await call<{ newer: string | null }>("GET", "server")).newer,
      onNewer: (callback) => on<{ version: string }>("server:newer")((data) => callback(data.version)),
    },
    marks: {
      list: () => call<MarksListing>("GET", "marks"),
      addHighlight: (docId, body) => call<Highlight>("POST", `marks/${enc(docId)}/highlights`, body),
      updateHighlight: (docId, highlightId, body) => call<Highlight>("PATCH", `marks/${enc(docId)}/highlights/${enc(highlightId)}`, body),
      deleteHighlight: (docId, highlightId) => call<void>("DELETE", `marks/${enc(docId)}/highlights/${enc(highlightId)}`),
      addBookmark: (docId, body) => call<Bookmark>("POST", `marks/${enc(docId)}/bookmarks`, body),
      deleteBookmark: (docId, bookmarkId) => call<void>("DELETE", `marks/${enc(docId)}/bookmarks/${enc(bookmarkId)}`),
      setNote: async (docId, body) => (await call<{ note: DocumentNote | null }>("PUT", `marks/${enc(docId)}/note`, body)).note,
      deleteNote: (docId) => call<void>("DELETE", `marks/${enc(docId)}/note`),
      relink: (recordId, docId) => call<void>("POST", "marks/relink", { recordId, docId }),
      forget: (recordId) => call<void>("POST", "marks/forget", { recordId }),
      send: (docs, markSent, agent = null, message = null) => call<SentRound>("POST", "marks/send", { docs, markSent, agent, message }),
      unsend: (round) => call<void>("POST", "marks/unsend", { round }),
      reply: (docId, highlightId, text, choice, images) =>
        call<Highlight | DocumentNote>("POST", `marks/${enc(docId)}/replies`, { highlightId, text, choice, images }),
      editReply: (docId, highlightId, replyId, text, choice, images) =>
        call<Highlight | DocumentNote>("PATCH", `marks/${enc(docId)}/replies/${enc(replyId)}`, { highlightId, text, choice, images }),
      deleteReply: (docId, highlightId, replyId) =>
        call<Highlight | DocumentNote>("DELETE", `marks/${enc(docId)}/replies/${enc(replyId)}${highlightId === null ? "" : `?highlight=${enc(highlightId)}`}`),
      markSeen: (docId, highlightId, status = null) => call<void>("POST", `marks/${enc(docId)}/seen`, { highlightId, status }),
      onChange: (callback) => events.on("marks:changed", () => callback()),
    },

    images: {
      add: (image) =>
        client.upload<NoteImage>("images", image).catch((err: unknown) => {
          // A server from before there were screenshots, still running after an update
          if (err instanceof ApiError && err.status === 404) throw new ApiError(404, "Restart the Folio server to add screenshots: the one running is older");
          throw err;
        }),
      read: (sha1) => client.bytes(`images/${enc(sha1)}`),
    },

    reads: {
      list: () => call<DocumentRead[]>("GET", "reads"),
      mark: (docId, sha1) => call<void>("POST", `reads/${enc(docId)}`, { sha1 }),
      unmark: (docId) => call<void>("DELETE", `reads/${enc(docId)}`),
      snapshot: async (docId) => (await call<{ text: string | null }>("GET", `reads/${enc(docId)}/snapshot`)).text,
      markFolder: (folder) => call<void>("POST", "reads/folder", { folder }),
      onChange: (callback) => events.on("reads:changed", () => callback()),
    },

    git: {
      state: async () => (await call<{ state: GitState | null }>("GET", "git")).state,
      lastCommit: async (docId) => (await call<{ commit: GitLastCommit | null }>("GET", `git/last-commit/${enc(docId)}`)).commit,
      onChange: on<GitState | null>("git:changed"),
      round: async (location) => (await call<{ round: WorkRound | null }>("GET", `git/round?location=${enc(location)}`)).round,
    },

    agents: {
      list: () => call<AgentSession[]>("GET", "agents"),
      onChange: on<AgentSession[]>("agents:changed"),
    },

    requests: {
      list: () => call<MessageRequest[]>("GET", "requests"),
      send: async (message) => (await call<{ request: MessageRequest | null }>("POST", "requests", message)).request,
      seen: (ids) => call<void>("POST", "requests/seen", { ids }),
      onChange: on<MessageRequest[]>("requests:changed"),
    },
  };
}

export function createHttpApi(
  tab: TabWorkspace,
  workspace: { name: string; path: string; platform?: string } | null,
  client: ApiClient = apiClient(tab),
  events: EventStream = new EventStream(client),
  initialViews: Record<string, string> = {},
): DesktopApi {
  const call = client.call;
  const views = viewState(client, initialViews);
  const on = <T>(name: string) => (callback: (data: T) => void) => events.on(name, (data) => callback(data as T));

  let settings: SharedSettings | null = null;
  const desktopSettings = (shared: SharedSettings): DesktopSettings => ({
    workspace: workspace?.path ?? null,
    skipDirs: shared.skipDirs,
    maxDepth: shared.maxDepth,
    frameworks: shared.frameworks,
    editor: shared.editor,
    reviewIntroOn: shared.reviewIntroOn,
    reviewIntro: shared.reviewIntro,
    agentPanelReviewLoop: false,
    defaultSkipDirs: shared.defaultSkipDirs,
    detectedEditor: null,
  });
  const loadSettings = async () => (settings = await call<SharedSettings>("GET", "settings"));
  events.on("settings:changed", (data) => {
    settings = data as SharedSettings;
  });

  const data = serverData(client, events);
  return {
    ...data,
    git: { ...data.git, showMenu: nothing, openInEditor: nothing, onShowRound: unsubscribed },
    agents: { ...data.agents, showMenu: nothing, onShowReplies: unsubscribed },
    browser: true,
    // The tab ends with the server: its tokens are new after (refused.ts)
    folioServer: { ...data.folioServer, restart: () => call<void>("POST", "server/restart") },
    // The server's, for the folder's paths; the browser's without one
    platform: workspace?.platform ?? platform(),
    viewState: views,
    workspacePath: workspace?.path ?? null,
    workspaceFileBaseUrl: `/w/${tab.id}/@workspace/`,

    getNavigationState: async () => navigationState(),
    onNavigationStateChange(callback) {
      const tell = () => callback(navigationState());
      window.addEventListener("popstate", tell);
      const navigation = (window as Window & { navigation?: EventTarget }).navigation;
      navigation?.addEventListener("currententrychange", tell);
      return () => {
        window.removeEventListener("popstate", tell);
        navigation?.removeEventListener("currententrychange", tell);
      };
    },

    getTheme: async () => (settings ?? (await loadSettings())).theme,
    setTheme: async (theme) => {
      settings = await call<SharedSettings>("PATCH", "settings", { theme });
    },
    onThemeChange: (callback) => on<SharedSettings>("settings:changed")((s) => callback(s.theme)),

    settings: {
      get: async () => desktopSettings(await loadSettings()),
      set: async (patch) => {
        // The agent panel's review loop is the desktop's own setting
        const { agentPanelReviewLoop: _desktopOnly, ...shared } = patch;
        settings = await call<SharedSettings>("PATCH", "settings", shared);
        return desktopSettings(settings);
      },
      chooseWorkspace: nothing,
      newProject: nothing,
      openSample: nothing,
      openFile: nothing,
      editCustomCss: nothing,
      onChange: (callback) => on<SharedSettings>("settings:changed")((s) => callback(desktopSettings(s))),
      onShow: unsubscribed,
    },

    stored: {
      list: () => Promise.reject(new Error("Stored data is in the desktop app")),
      remove: async () => ({ status: "cancelled" }),
      locate: async () => ({ status: "cancelled" }),
      reveal: nothing,
    },

    onFindCommand: unsubscribed,
    getCustomCss: async () => null,
    onCustomCssChange: unsubscribed,
    getEditorName: async () => null,
    openInEditor: nothing,
    findCode: async () => null,
    openCode: nothing,
    onEditorChange: unsubscribed,
    getPathForFile: () => "",
    openLinkedFile: nothing,
    openPath: nothing,
    showWorkspaceMenu: nothing,

    requests: {
      ...data.requests,
      async remove(ids) {
        // As the desktop asks: unless it's only a message nobody answered
        const known = (await call<MessageRequest[]>("GET", "requests")).filter((r) => ids.includes(r.id));
        if (known.length > 1 || known.some((r) => r.answers.length > 0)) {
          const sure = window.confirm("Delete this conversation?\n\nYour messages and the agent's answers in it are removed from Folio. This can't be undone.");
          if (!sure) return;
        }
        await call<void>("POST", "requests/remove", { ids });
      },
      onShow: unsubscribed,
    },

    agentPanel: new MessagesPane(views).api(),

    showFolderMenu: async () => null,
    showDocumentMenu: async () => null,
  };
}

/**
 * The tab's API, with its event stream: the workspace's name and path are
 * asked first, as the desktop's preload has them at load. Null when the
 * server refuses the token: the workspace closed, or the server restarted.
 */
export async function loadHttpApi(tab: TabWorkspace): Promise<{ api: DesktopApi; events: EventStream } | null> {
  const client = apiClient(tab);
  const [workspace, views] = await Promise.all([
    client.call<{ name: string; path: string; platform?: string }>("GET", "workspace").catch(() => null),
    client.call<Record<string, string>>("GET", "view-state").catch(() => ({})),
  ]);
  if (workspace === null) return null;
  const events = new EventStream(client);
  return { api: createHttpApi(tab, workspace, client, events, views), events };
}
