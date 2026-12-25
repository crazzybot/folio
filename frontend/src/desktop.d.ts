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
  OutgoingMessage,
  SearchResult,
  SendDocument,
  SendMessage,
  SentRound,
  StoredData,
  StoredMove,
  StoredPart,
  StoredRemoval,
  WorkRound,
} from "./types";

/** The desktop settings the in-app panel shows (desktop/src/main.ts settingsView). */
export interface DesktopSettings {
  workspace: string | null;
  skipDirs: string[];
  maxDepth: number | null;
  /** Read spec-kit and OpenSpec layouts (framework-presets.md). */
  frameworks: boolean;
  editor: string | null;
  /** Whether review notes start with instructions for the agent. */
  reviewIntroOn: boolean;
  /** Their wording; "" for the default. */
  reviewIntro: string;
  /** The agent panel's Claude Code sessions start in the review loop. */
  agentPanelReviewLoop: boolean;
  defaultSkipDirs: string[];
  /** The editor used when `editor` is null, if one is installed (macOS). */
  detectedEditor: string | null;
}

/** Document API exposed by the Electron preload script (desktop/src/preload.ts). */
/** The agent panel's tabs (request-answers.md §3). */
export type AgentPanelTab = "agent" | "messages";

export interface AgentPanelTabState {
  tab: AgentPanelTab;
  /** The agent's name, for its tab: "Claude Code". */
  agent: string;
}

/** A workspace on the Folio server, as the desktop app gives it to its page. */
export interface ServerWorkspace {
  /** `http://127.0.0.1:<port>`; "" with live reload, whose page calls its own origin. */
  origin: string;
  id: string;
  token: string;
}

/** What the desktop app tells its page about the server (desktop/src/main.ts, server:workspace). */
export type PageServer = ({ kind: "server" } & ServerWorkspace) | { kind: "none" } | { kind: "unavailable"; message: string; tooOld: boolean };

/** The Folio server serving the page's data (docs/design/folio-server.md, Versions). */
export interface FolioServerApi {
  /** The newest Folio installed, when newer than the server running; null otherwise. */
  newer(): Promise<string | null>;
  /** A newer Folio has been seen since: its version. Returns an unsubscribe function. */
  onNewer(callback: (version: string) => void): () => void;
  /** Restart Folio Server: it exits, and the newest Folio starts it again. */
  restart(): Promise<void>;
}

interface MarkdownDesktopApi {
  /**
   * Set in a browser tab served by the Folio server (http/httpApi.ts): the
   * same API over HTTP, where the desktop's own parts (the agent panel,
   * native menus and dialogs, the editor, Stored data) do nothing.
   */
  browser?: true;
  /** The Folio server, with a folder open on it; absent in the live demo. */
  folioServer?: FolioServerApi;
  /** Node's process.platform of the host, e.g. "darwin". */
  platform: string;
  /** View preferences, kept in view-state.json by the main process (see storage.ts). */
  viewState: {
    get(key: string): string | null;
    set(key: string, value: string): void;
  };
  /** The workspace folder's absolute path when the page loaded (a new workspace reloads it). */
  workspacePath: string | null;
  /** Base URL that workspace images are served from; append the encoded location. */
  workspaceFileBaseUrl: string;
  listDocuments(): Promise<DocumentMeta[]>;
  getDocumentContent(id: string): Promise<DocumentContent>;
  searchDocuments(query: string): Promise<SearchResult[]>;
  /** The workspace's folders and files, for the Files tab. */
  files: {
    list(folder: string): Promise<FileEntry[]>;
    content(location: string, showSecret: boolean): Promise<FileContent>;
    find(query: string, folder: string): Promise<FileMatches>;
    onChange(callback: () => void): () => void;
  };
  /** Workspace-relative paths of the image files. */
  listAttachments(): Promise<string[]>;
  getNavigationState(): Promise<NavigationState>;
  /** Subscribe to back/forward availability; returns an unsubscribe function. */
  onNavigationStateChange(callback: (state: NavigationState) => void): () => void;
  /** The theme setting ("system", "light" or "dark"), shared with View → Appearance. */
  getTheme(): Promise<string>;
  setTheme(theme: string): Promise<void>;
  /** Subscribe to theme setting changes (menu, settings.json); returns an unsubscribe function. */
  onThemeChange(callback: (theme: string) => void): () => void;
  /** Settings for the in-app panel; changes are validated like settings.json. */
  settings: {
    get(): Promise<DesktopSettings>;
    set(
      patch: Partial<Pick<DesktopSettings, "skipDirs" | "maxDepth" | "frameworks" | "editor" | "reviewIntroOn" | "reviewIntro" | "agentPanelReviewLoop">>,
    ): Promise<DesktopSettings>;
    chooseWorkspace(): Promise<void>;
    /** Names a new project and makes its empty folder, then opens it with the agent panel shown. */
    newProject(): Promise<void>;
    /** Copies the sample project, with an agent's notes on it, to a new folder the user names, then opens it. */
    openSample(): Promise<void>;
    openFile(): Promise<void>;
    editCustomCss(): Promise<void>;
    onChange(callback: (settings: DesktopSettings) => void): () => void;
    onShow(callback: () => void): () => void;
  };
  /** Settings → Stored data: what Folio keeps in ~/.folio, by folder (packages/core/src/storedData.ts). */
  stored: {
    list(): Promise<StoredData>;
    /** Asks first; resolves once it's done, or the user cancelled. */
    remove(rowId: string, part: StoredPart): Promise<StoredRemoval>;
    /** Asks where a folder that isn't found is now, and moves its data there. */
    locate(rowId: string): Promise<StoredMove>;
    /** Shows the data folder in the file manager. */
    reveal(): Promise<void>;
  };
  /**
   * Subscribe to menu commands ("open", "next", "previous", "search-text",
   * "highlight", "bookmark", "open-in-editor", "whats-new"…); returns an unsubscribe function.
   */
  onFindCommand(callback: (command: string) => void): () => void;
  /** The user's custom.css (View → Edit Custom CSS…), or null. */
  getCustomCss(): Promise<string | null>;
  /** Subscribe to custom.css changes; returns an unsubscribe function. */
  onCustomCssChange(callback: (css: string | null) => void): () => void;
  /** The editor File → Open in Editor uses, by name; null for the default app. */
  getEditorName(): Promise<string | null>;
  /** Open the shown document in that editor, at a line of its source (1-based) when it can. */
  openInEditor(line?: number): Promise<void>;
  /** The absolute path of a file in the workspace a message or document names, or null when there's none. */
  findCode(location: string): Promise<string | null>;
  /** Open that file in the editor, at `line` when it can. */
  openCode(location: string, line?: number): Promise<void>;
  /** Subscribe to changes of the editor setting; returns an unsubscribe function. */
  onEditorChange(callback: (name: string | null) => void): () => void;
  /** The file-system path of a dropped File ("" if it has none). */
  getPathForFile(file: File): string;
  /** Open a file a document links to (workspace location) in its default app. */
  openLinkedFile(location: string): Promise<void>;
  /** Open a markdown file or a folder (absolute path), as Open With would. */
  openPath(target: string): Promise<void>;
  /** The status bar's workspace menu (Open Folder…, Reveal, Copy Path, recent folders) at (x, y). */
  showWorkspaceMenu(x: number, y: number): Promise<void>;
  /** Subscribe to markdown changes in the workspace; returns an unsubscribe function. */
  onWorkspaceChange(callback: () => void): () => void;
  /** Highlights and bookmarks, kept by the main process in ~/.folio/marks (packages/core/src/marks.ts). */
  marks: {
    list(): Promise<MarksListing>;
    addHighlight(docId: string, body: unknown): Promise<Highlight>;
    updateHighlight(docId: string, highlightId: string, body: unknown): Promise<Highlight>;
    deleteHighlight(docId: string, highlightId: string): Promise<void>;
    addBookmark(docId: string, body: unknown): Promise<Bookmark>;
    deleteBookmark(docId: string, bookmarkId: string): Promise<void>;
    setNote(docId: string, body: unknown): Promise<DocumentNote | null>;
    deleteNote(docId: string): Promise<void>;
    relink(recordId: string, docId: string): Promise<void>;
    forget(recordId: string): Promise<void>;
    /**
     * Record a round of sent notes; with `markSent`, open notes become sent.
     * With `agent` (its name), sent to the agents in a review loop on them;
     * else copied. `message`: the user's message, left for the sessions it names.
     */
    send(docs: readonly SendDocument[], markSent: boolean, agent?: string | null, message?: SendMessage | null): Promise<SentRound>;
    /** Undo a round `send` recorded. */
    unsend(round: SentRound): Promise<void>;
    /** The user's reply to a note (highlightId null: the document's note). */
    reply(docId: string, highlightId: string | null, text: string, choice?: number, images?: readonly NoteImage[]): Promise<Highlight | DocumentNote>;
    /** Change the user's latest reply to a note, while nobody has answered it. */
    editReply(docId: string, highlightId: string | null, replyId: string, text: string, choice?: number | null, images?: readonly NoteImage[]): Promise<Highlight | DocumentNote>;
    /** Delete the user's latest reply to a note, before it's sent. */
    deleteReply(docId: string, highlightId: string | null, replyId: string): Promise<Highlight | DocumentNote>;
    /** Record that the user saw a note's thread; for the document's note, with the document's status then. */
    markSeen(docId: string, highlightId: string | null, status?: string | null): Promise<void>;
    /** Subscribe to marks changes from any window; returns an unsubscribe function. */
    onChange(callback: () => void): () => void;
  };
  /** Screenshots on notes, kept in ~/.folio/images (packages/core/src/noteImages.ts). */
  images: {
    /** Keep one, for a note, reply or message to point at. */
    add(image: Blob): Promise<NoteImage>;
    read(sha1: string): Promise<Blob>;
  };
  /** Which version of each document was last read (packages/core/src/reads.ts). */
  reads: {
    list(): Promise<DocumentRead[]>;
    mark(docId: string, sha1: string): Promise<void>;
    unmark(docId: string): Promise<void>;
    snapshot(docId: string): Promise<string | null>;
    markFolder(folder: string): Promise<void>;
    /** Subscribe to changes from any window; returns an unsubscribe function. */
    onChange(callback: () => void): () => void;
  };
  /** The workspace's git repositories (packages/core/src/git.ts); null without git or a repository. */
  git: {
    state(): Promise<GitState | null>;
    /** The last commit that touched a document; null when none did. */
    lastCommit(docId: string): Promise<GitLastCommit | null>;
    /** The native branch menu of the repository at `location`, at the point (x, y) in the window. */
    showMenu(location: string, x: number, y: number): Promise<void>;
    onChange(callback: (state: GitState | null) => void): () => void;
    /** What's not committed in the repository at `location` (round-summary.md); null when it's gone. */
    round(location: string): Promise<WorkRound | null>;
    /** Open the repository at `location` in the editor, or the file manager without one. */
    openInEditor(location: string): Promise<void>;
    /** The branch menu's This Round… for the repository at `location`. */
    onShowRound(callback: (location: string) => void): () => void;
  };
  /** Agents waiting for review notes on the workspace (packages/core/src/agents.ts). */
  agents: {
    list(): Promise<AgentSession[]>;
    /** End Review Loop for the sessions `pids`, in a native menu at the point (x, y). */
    showMenu(pids: number[], x: number, y: number): Promise<void>;
    onChange(callback: (sessions: AgentSession[]) => void): () => void;
    /** The user clicked a notification of agents' replies (desktop/src/replyAlerts.ts). */
    onShowReplies(callback: () => void): () => void;
  };
  /** Messages sent to agents from Folio, and their answers (packages/core/src/requests.ts). */
  requests: {
    list(): Promise<MessageRequest[]>;
    /** A message from the Messages panel to sessions `to`; `inReplyTo`: the request it answers. Null when none is live. */
    send(message: OutgoingMessage): Promise<MessageRequest | null>;
    /** The user saw these requests' answers. */
    seen(ids: string[]): Promise<void>;
    /** Delete a conversation: its requests, after asking when there's an answer or a reply in it. */
    remove(ids: string[]): Promise<void>;
    onChange(callback: (requests: MessageRequest[]) => void): () => void;
    /** The user clicked a notification of an answer. */
    onShow(callback: () => void): () => void;
  };
  /** The agent panel below or beside the page (desktop/src/agentPanel.ts): showing and hiding it, and where it starts. */
  agentPanel: {
    /** Show or hide it; a new session starts in the workspace. */
    toggle(): Promise<void>;
    /** Show it with its session in the workspace, ending one in a folder of it (asks while it works on notes). */
    openInWorkspace(): Promise<void>;
    isVisible(): Promise<boolean>;
    /** What's left to set up for a review loop in Claude Code, as the panel's setup strip shows it. */
    setup(): Promise<{ claude: boolean; plugin: boolean; waitAllowed: boolean; restart: boolean }>;
    onVisibleChange(callback: (visible: boolean) => void): () => void;
    /** A tab's button: show the panel on it, or hide the panel when that tab already shows. */
    toggleTab(tab: AgentPanelTab): Promise<void>;
    /** Show the panel on a tab. Messages starts no session. */
    show(tab: AgentPanelTab): Promise<void>;
    hide(): Promise<void>;
    /** The tab shown (or shown next), and the agent's name for its tab; null without a panel. */
    tab(): Promise<AgentPanelTabState | null>;
    onTabChange(callback: (state: AgentPanelTabState) => void): () => void;
    /** Messages has answers or questions not seen yet: a dot on its tab in the agent's header. */
    setMessagesNews(news: boolean): void;
    /** Messages' edge dragged: the panel's width (on the right) or height (at the bottom), in CSS pixels. */
    setSize(side: "width" | "height", size: number): void;
    /** The status bar's height in CSS pixels: the panel sits above it. */
    setBottomGap(gap: number): void;
    /** The room the panel takes changed: --agent-panel-width and the others are set; where it is, or null when hidden. */
    onLayoutChange(callback: (position: "bottom" | "right" | null) => void): () => void;
  };
  /**
   * The context menu of a folder in the document list (workspace location).
   * Resolves "focus" for Focus on Folder (or, for the `focused` folder,
   * "unfocus" for Show All Documents), "mark-read" for Mark All as Read
   * (offered when `hasUnread`), else null; Open Folder as Workspace and
   * Reveal in Finder are handled by the main process, as is Compare With
   * when `repository` is the location of the nested repository whose root
   * the row shows, and End Review Loop for the agents `agentPids` on it.
   * At the pointer, or below the point `at`.
   */
  showFolderMenu(
    location: string,
    hasUnread: boolean,
    repository: string | null,
    agentPids: number[],
    focused?: boolean,
    at?: { x: number; y: number } | null,
  ): Promise<"focus" | "unfocus" | "mark-read" | null>;
  /**
   * The context menu of a document in the list: Mark as Read when `unread`,
   * else Mark as Unread; Open in Editor and Reveal in Finder are handled by
   * the main process.
   */
  showDocumentMenu(docId: string, unread: boolean): Promise<"read" | "unread" | null>;
}

/**
 * The desktop app's preload API (desktop/src/preload.ts): what only the
 * app does. The data comes from the Folio server (http/shell.ts).
 */
export type ShellApi = Omit<
  MarkdownDesktopApi,
  "listDocuments" | "getDocumentContent" | "searchDocuments" | "listAttachments" | "files" | "marks" | "images" | "reads" | "onWorkspaceChange" | "git" | "agents" | "requests"
> & {
  git: Omit<MarkdownDesktopApi["git"], "state" | "lastCommit" | "round" | "onChange">;
  agents: Omit<MarkdownDesktopApi["agents"], "list" | "onChange">;
  requests: Omit<MarkdownDesktopApi["requests"], "list" | "send" | "seen" | "onChange">;
  /** The page's source of data: its workspace on the Folio server, no folder open, or why there's no server. */
  server(): Promise<PageServer>;
  /** Restart Folio Server: the app starts its own copy, and its window loads again. */
  restartServer(): Promise<void>;
};

declare global {
  interface Window {
    /** The app's API: the desktop's (built from folioShell in main.tsx), or a tab's over HTTP. */
    markdownApi?: MarkdownDesktopApi;
    /** The desktop app's preload API, from which main.tsx builds markdownApi. */
    folioShell?: ShellApi;
  }
}

export {};
