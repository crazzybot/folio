/**
 * agentPanel.ts — The agent panel: the user's coding agent (Claude Code) in
 * a terminal docked at the bottom or the right of the window, started in the
 * workspace.
 *
 * Markdown is untrusted, and the document view is sandboxed for that reason;
 * a page that can write to a shell would turn any sanitizer bypass into
 * running code. So the terminal is a view of its own (WebContentsView) with
 * its own preload (agentPreload.ts), the pty lives here in the main process,
 * and the agent:* channels answer only that view. The document view has no
 * way to the session.
 *
 * The session is the user's own: Folio starts it only when the panel is
 * opened, and never types into it. Start Review Loop starts it again on the
 * same conversation with the review loop as its first prompt, Claude Code's
 * own command line, on the user's click; with the user's setting, each new
 * session starts that way (start-review-loop.md). Hiding the panel keeps it
 * running; Restart, closing the window or quitting ends it. While its review
 * loop works on notes sent from Folio, each of those asks first
 * (confirmEnd): the work the agent started would be lost.
 *
 * The panel sits above the document page's status bar: at the bottom, the
 * page leaves a gap of the panel's height there (--agent-panel-height); on
 * the right, a column of its width beside the documents
 * (--agent-panel-width). The page says how far the gap's bottom is from the
 * window's (the status bar's height). A window too narrow for the panel
 * beside the documents gets it at the bottom, until it's wide enough again.
 * The page can show and hide the panel and pick a folder in the workspace to
 * start in; it can't type into the session or read it.
 *
 * The panel has two tabs (request-answers.md §3): the agent's terminal, and
 * Messages, the requests sent from Folio and their answers as a chat. Both
 * are a conversation with the agent, so they share the room rather than
 * each taking some from the documents. Messages is the document page's own
 * (MessagesPanel.tsx), drawn in the room the panel keeps: on that tab the
 * view is hidden, and the session runs on behind it. Messages alone never
 * starts a session; only the agent's tab does.
 *
 * The session starts in the workspace. A folder's Open Agent Here starts it
 * in that folder instead; the folder in the panel's header is then a menu
 * of the folders up to the workspace, to start it in one of them. Focusing
 * a folder only filters the documents: it doesn't move the agent.
 */

import { clipboard, ipcMain, WebContentsView } from "electron";
import type { BrowserWindow, IpcMainEvent, WebContents } from "electron";
import { spawn } from "node-pty";
import type { IPty } from "node-pty";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { agentEnv, agentLaunch, isClaudeCommand, missingAgent, REVIEW_LOOP_COMMAND, sessionCommand } from "./agentLaunch";
import { hasConversation, MARKETPLACE_COMMAND, PLUGIN_INSTALL_COMMAND, pluginInstalledNow, readClaudeFiles, WAIT_PERMISSION_RULE } from "./agentSetup";
import type { ClaudeFiles } from "./agentSetup";
import { isDescendant, readProcessTable } from "./processTree";

const DEFAULT_HEIGHT = 320;
const MIN_HEIGHT = 120;
// Room the documents keep above the panel
const MIN_DOCUMENTS_HEIGHT = 200;
// On the right: about 60 columns of Claude Code's output at the default font,
// leaving the documents most of a laptop's window
const DEFAULT_WIDTH = 480;
const MIN_WIDTH = 360;
// Room the documents keep beside the panel: a narrower window gets it at the bottom
const MIN_DOCUMENTS_WIDTH = 520;
// Output kept for the page to replay when it reloads
const REPLAY_LIMIT = 512 * 1024;
// After a session starts into the loop, look for the loop this often until it
// shows, for as long as Claude Code might take to start: a Presence change can be
// missed (the process table read while it changes)
const LOOP_POLL_MS = 2000;
const LOOP_POLL_FOR_MS = 60_000;
// While setup isn't done and the panel shows: read Claude Code's files this
// often, so a step is ticked soon after the user does it in the session
const SETUP_POLL_MS = 3000;

/** Where the panel docks. */
export type PanelPosition = "bottom" | "right";

export function isPanelPosition(value: unknown): value is PanelPosition {
  return value === "bottom" || value === "right";
}

/** The panel's tabs: the agent's terminal, or Messages (drawn by the document page). */
export type PanelTab = "agent" | "messages";

export function isPanelTab(value: unknown): value is PanelTab {
  return value === "agent" || value === "messages";
}

/** The tab shown, and the agent's name for the document page's tab. */
export interface PanelTabState {
  tab: PanelTab;
  agent: string;
}

/**
 * The room the panel takes from the document page, in the window's units:
 * its height at the bottom or its width on the right (the other is 0, both
 * when hidden), and the page's status bar below it (the page's CSS pixels).
 */
export interface PanelLayout {
  height: number;
  width: number;
  gap: number;
}

/** The panel's size as the user left it: its height at the bottom, its width on the right. */
export interface PanelSize {
  width: number;
  height: number;
}

/** A size kept from an earlier run, or null if it isn't one. */
export function panelSize(value: unknown): PanelSize | null {
  if (typeof value !== "object" || value === null) return null;
  const { width, height } = value as Record<string, unknown>;
  return isSize(width) && isSize(height) ? { width, height } : null;
}

/** Where the panel is, for its header. */
export interface PanelPlace {
  /** Where it shows now: at the bottom in a window too narrow for the right. */
  position: PanelPosition;
  /** Whether it can show on the right in this window. */
  rightFits: boolean;
}

/** The review loop of the panel's session, from its Presence file. */
export type LoopState = "off" | "waiting" | "working";

/**
 * The setup strip's steps (background-wait.md, "First run"): Claude Code
 * runs, the Folio plugin is installed, the wait is allowed (optional).
 */
export interface AgentSetup extends ClaudeFiles {
  claude: boolean;
  /** The plugin was installed after the session started: it needs a new one. */
  restart: boolean;
}

/** Whether the strip can go: the required steps are done. */
export function setupDone(setup: AgentSetup): boolean {
  return setup.claude && setup.plugin && !setup.restart;
}

/**
 * Why Start Review Loop asks before restarting a running session: a message
 * half typed, or a conversation (Claude may be working in it: Folio can't
 * tell from the terminal, so it always asks).
 */
export type RestartReason = "draft" | "conversation";

/** What would end the session, for the question asked before it does (confirmEnd). */
export type SessionEnd = "restart" | "move" | "widen" | "workspace" | "close" | "quit" | "update";

// What each does, to start the question's detail, and its button
const SESSION_ENDS: Record<SessionEnd, [doing: string, button: string]> = {
  restart: ["Restarting", "Restart Session"],
  move: ["Starting the agent in another folder", "Open Agent Here"],
  widen: ["Starting the agent in the workspace", "Open Agent in Workspace"],
  workspace: ["Opening another folder", "Open Folder"],
  close: ["Closing the window", "Close Window"],
  quit: ["Quitting Folio", "Quit"],
  update: ["Restarting Folio to update", "Restart Now"],
};

/** What the strip's Copy buttons copy. */
export type SetupCopy = keyof typeof SETUP_COPIES;

const SETUP_COPIES = {
  marketplace: MARKETPLACE_COMMAND,
  install: PLUGIN_INSTALL_COMMAND,
  rule: WAIT_PERMISSION_RULE,
};

export function isSetupCopy(value: unknown): value is SetupCopy {
  return typeof value === "string" && Object.hasOwn(SETUP_COPIES, value);
}

/** A folder the session can start in, for the header's menu. */
export interface FolderChoice {
  /** The workspace's name, or a folder's path in it ("specs/api"). */
  label: string;
  /** Where the session is now. */
  current: boolean;
}

/** A review loop running now (AgentTracker's sessions). */
export interface RunningLoop {
  /** Its MCP server's process. */
  pid: number;
  state: "waiting" | "working";
  /** The panel session it runs in: written by MCP servers since FOLIO_AGENT_SESSION. */
  panelSession?: string;
}

export interface AgentPanelOptions {
  /** The panel's page (frontend/agent.html). */
  url: string;
  /** agentPreload.js. */
  preload: string;
  /** The agent's command line. */
  command: string;
  /** The workspace: the session starts there unless a folder of it was asked for. */
  workspace: () => string | null;
  /** Where the user put the panel last (View → Agent Panel Position). */
  position: PanelPosition;
  /** The tab the user left it on. */
  tab?: PanelTab;
  /** The tab changed: for the document page, which draws Messages, and to remember. */
  onTabChange?: (state: PanelTabState) => void;
  /** The size the user left it at, or null for the defaults. */
  size: PanelSize | null;
  /** The room the panel takes from the document view, whenever it changes. */
  onLayout: (layout: PanelLayout) => void;
  /** The user moved the panel, to remember. */
  onPositionChange: (position: PanelPosition) => void;
  /** The user resized the panel, to remember. */
  onSizeChange: (size: PanelSize) => void;
  /** The panel was shown or hidden, for the status bar's button. */
  onVisible: (visible: boolean) => void;
  openExternal: (url: string) => void;
  backgroundColor: () => string;
  /** The review loops running now (AgentTracker). */
  loops: () => readonly RunningLoop[];
  /** End the review loop of session `pid`, as End Review Loop does. */
  endLoop: (pid: number) => void;
  /** Ask before Start Review Loop restarts a running session; true to go ahead. */
  confirmLoopRestart: (reason: RestartReason) => Promise<boolean>;
  /** Whether new Claude Code sessions start in the review loop (the user's setting). */
  startInLoop?: () => boolean;
  /** Ask the user a warning's question: true when they press `button`, false for Cancel. */
  ask: (message: string, detail: string, button: string) => Promise<boolean>;
  /**
   * Show the header's folder menu at `at` (the window's coordinates): the
   * index of the folder picked, or null.
   */
  chooseFolder: (choices: readonly FolderChoice[], at: { x: number; y: number }) => Promise<number | null>;
  /** Reads Claude Code's files for the setup strip; readClaudeFiles unless a test replaces it. */
  claudeFiles?: (folder: string) => Promise<ClaudeFiles>;
  /** Whether Claude Code saved a conversation; hasConversation unless a test replaces it. */
  hasConversation?: (id: string) => Promise<boolean>;
  /** Whether the plugin is installed for a folder now; pluginInstalledNow unless a test replaces it. */
  pluginNow?: (folder: string) => boolean;
}

export class AgentPanel {
  private view: WebContentsView | null = null;
  private pty: IPty | null = null;
  /** The running session's FOLIO_AGENT_SESSION, which its review loop's Presence file names. */
  private session: string | null = null;
  private sessionFolder: string | null = null;
  /** The conversation's id (Claude Code's --session-id): kept by Start Review Loop, new with Restart. */
  private conversation = randomUUID();
  /** Keys typed since the last Enter: a message not sent yet. */
  private draft = false;
  /** The folder asked for, or null for the workspace. */
  private requestedFolder: string | null = null;
  /** The page's status bar below the panel, in the window's units. */
  private bottomGap = 0;
  private replay = "";
  private size = { cols: 80, rows: 24 };
  private visible = false;
  private height = DEFAULT_HEIGHT;
  private width = DEFAULT_WIDTH;
  private position: PanelPosition;
  private tab: PanelTab;
  /** Messages has answers or questions the user hasn't seen: a dot on its tab. */
  private messagesNews = false;
  private reserved: PanelLayout = { height: 0, width: 0, gap: 0 };
  /** Where the view is in the window, for the header's menu. */
  private bounds = { x: 0, y: 0 };
  /** The place last sent to the page. */
  private place: PanelPlace | null = null;
  private loop: LoopState = "off";
  /** The MCP server whose review loop runs in the session, for the header's Stop. */
  private loopPid: number | null = null;
  private loopCheck = 0;
  /** A session has started, and the shell found Claude Code for the last one. */
  private started = false;
  private claudeMissing = false;
  /** Whether the plugin was installed when the session started; null until read. */
  private pluginAtStart: boolean | null = null;
  private setup: AgentSetup | null = null;
  private setupTimer: NodeJS.Timeout | null = null;
  /** A question before the session ends is showing (confirmEnd, Start Review Loop). */
  private asking = false;

  constructor(
    private readonly win: BrowserWindow,
    private readonly options: AgentPanelOptions,
  ) {
    this.position = options.position;
    this.tab = options.tab ?? "agent";
    this.width = Math.max(MIN_WIDTH, options.size?.width ?? DEFAULT_WIDTH);
    this.height = Math.max(MIN_HEIGHT, options.size?.height ?? DEFAULT_HEIGHT);
    win.on("resize", () => this.layout());
    win.on("closed", () => this.dispose());
  }

  get isVisible(): boolean {
    return this.visible;
  }

  /** Where the user put the panel: it may show at the bottom while the window is too narrow. */
  get preferredPosition(): PanelPosition {
    return this.position;
  }

  /** Whether an IPC message comes from this panel's page. */
  handles(sender: WebContents): boolean {
    return this.view !== null && !this.view.webContents.isDestroyed() && sender === this.view.webContents;
  }

  /** The tab shown, or shown when the panel opens again. */
  get currentTab(): PanelTab {
    return this.tab;
  }

  get tabState(): PanelTabState {
    return { tab: this.tab, agent: this.agentName() };
  }

  toggle(): void {
    if (this.visible) this.hide();
    else this.show();
  }

  /** A tab's button: show the panel on `tab`, or hide it when that tab already shows. */
  toggleTab(tab: PanelTab): void {
    if (this.visible && this.tab === tab) this.hide();
    else this.show(null, tab);
  }

  /**
   * Show the panel, on `tab` (the last one shown unless given). `folder` is
   * where a new session starts; a running one stays where it is (Open Agent
   * Here moves it). Messages starts no session.
   */
  show(folder: string | null = null, tab: PanelTab = this.tab): void {
    if (this.pty === null) this.requestedFolder = folder;
    const wasVisible = this.visible;
    this.visible = true;
    this.setTab(tab);
    if (tab === "agent") {
      const view = this.ensureView();
      view.setVisible(true);
      this.layout();
      view.webContents.focus();
      view.webContents.send("agent:focus");
      void this.checkSetup();
    } else {
      this.view?.setVisible(false);
      this.pollSetup();
      this.layout();
      if (!this.win.isDestroyed()) this.win.webContents.focus();
    }
    if (!wasVisible) this.options.onVisible(true);
  }

  /** The document page's Messages has news, or none: the agent's tab shows a dot on Messages. */
  setMessagesNews(news: boolean): void {
    if (news === this.messagesNews) return;
    this.messagesNews = news;
    this.send("agent:messages-news", news);
  }

  private setTab(tab: PanelTab): void {
    if (tab === this.tab) return;
    this.tab = tab;
    this.options.onTabChange?.(this.tabState);
  }

  private agentName(): string {
    return isClaudeCommand(this.options.command) ? "Claude Code" : "Agent";
  }

  hide(): void {
    this.visible = false;
    this.view?.setVisible(false);
    this.pollSetup();
    this.layout();
    if (!this.win.isDestroyed()) this.win.webContents.focus();
    this.options.onVisible(false);
  }

  /** Whether the session's review loop is working on notes sent from Folio. */
  get isWorking(): boolean {
    return this.pty !== null && this.loop === "working";
  }

  /**
   * Before something ends the session: while it works on notes sent from
   * Folio, ask the user, since the work it started would be lost. True to
   * go ahead (the caller ends it); false when they cancel, or the question
   * is already showing for another action.
   */
  async confirmEnd(action: SessionEnd): Promise<boolean> {
    if (!this.isWorking) return true;
    if (this.asking) return false;
    this.asking = true;
    try {
      const [doing, button] = SESSION_ENDS[action];
      const agent = isClaudeCommand(this.options.command) ? "Claude Code" : "The agent";
      return await this.options.ask(
        `${agent} is working on your review notes`,
        `${doing} ends the session, and the work it has started on them will be lost.`,
        button,
      );
    } finally {
      this.asking = false;
    }
  }

  /** Whether opening `workspace` ends the session (see workspaceChanged). */
  endsWithWorkspace(workspace: string): boolean {
    const folder = this.requestedInside(workspace) ? this.requestedFolder : workspace;
    return this.pty !== null && this.sessionFolder !== folder;
  }

  /** Open Agent Here: show the panel with a session in `folder`, ending one elsewhere. */
  async openIn(folder: string, why: SessionEnd = "move"): Promise<void> {
    if (this.pty !== null && this.sessionFolder !== folder && !(await this.confirmEnd(why))) return;
    this.requestedFolder = folder;
    this.show(folder, "agent");
    if (this.pty !== null && this.sessionFolder !== folder) this.restart();
  }

  /** Open Agent in Workspace: a session in a folder of it starts again in the workspace. */
  async openInWorkspace(): Promise<void> {
    const workspace = this.options.workspace();
    if (workspace !== null) await this.openIn(workspace, "widen");
  }

  /**
   * The folders the session can move to from the header: the workspace and
   * each folder down to the session's, which is current. Empty when the
   * session is in the workspace, or outside it.
   */
  folderChoices(): { folder: string; choice: FolderChoice }[] {
    const workspace = this.options.workspace();
    const session = this.sessionFolder ?? this.folder();
    if (workspace === null || !session.startsWith(workspace + path.sep)) return [];
    const parts = path.relative(workspace, session).split(path.sep);
    return [
      { folder: workspace, choice: { label: `${path.basename(workspace)} (workspace)`, current: false } },
      ...parts.map((_, i) => ({
        folder: path.join(workspace, ...parts.slice(0, i + 1)),
        choice: { label: parts.slice(0, i + 1).join("/"), current: i === parts.length - 1 },
      })),
    ];
  }

  /** The header's folder menu, under the point `at` of the panel's page: start the session in the folder picked. */
  async folderMenu(at: { x: number; y: number }): Promise<void> {
    const folders = this.folderChoices();
    if (folders.length === 0) return;
    const picked = await this.options.chooseFolder(
      folders.map((f) => f.choice),
      { x: Math.round(this.bounds.x + at.x), y: Math.round(this.bounds.y + at.y) },
    );
    const target = picked === null ? undefined : folders[picked];
    if (target === undefined || target.choice.current) return;
    await this.openIn(target.folder, picked === 0 ? "widen" : "move");
  }

  /** A new workspace: a session outside it ends, and starts again in it if the panel is open. */
  workspaceChanged(): void {
    if (!this.requestedInside(this.options.workspace())) this.requestedFolder = null;
    if (this.pty === null || this.sessionFolder === this.folder()) return;
    if (this.visible) this.restart();
    else this.end();
  }

  /** The page's status bar height below the panel, in CSS pixels of the page. */
  setBottomGap(gap: number): void {
    this.bottomGap = gap;
    this.layout();
  }

  /** The page's terminal is ready: start the session, or replay it after a reload. */
  ready(cols: number, rows: number): void {
    this.size = { cols, rows };
    if (this.place !== null) this.send("agent:place", this.place);
    this.send("agent:messages-news", this.messagesNews);
    if (this.pty === null) {
      this.start();
      return;
    }
    this.pty.resize(cols, rows);
    this.send("agent:data", this.replay);
    this.sendInfo();
    this.send("agent:loop", this.loop);
    if (this.setup !== null) this.send("agent:setup", this.setup);
  }


  /** The user's keys: the only thing that goes into the session. */
  input(data: string): void {
    if (this.pty === null) return;
    this.pty.write(data);
    // Whether a message is half typed, for Start Review Loop's question.
    // Enter sends it; Ctrl+C and Ctrl+U clear the input
    if (data.includes("\r") || data === "\x03" || data === "\x15") {
      this.draft = false;
    } else if (data.startsWith("\x1b[200~") || (!data.startsWith("\x1b") && /[^\x00-\x1f\x7f]/.test(data))) {
      // Typed text, or a paste; not arrows, Esc or other keys' sequences
      this.draft = true;
    }
  }

  resize(cols: number, rows: number): void {
    this.size = { cols, rows };
    this.pty?.resize(cols, rows);
  }

  /** A new session, in a new conversation. */
  restart(): void {
    this.end();
    this.conversation = randomUUID();
    this.start();
  }

  /**
   * The page's Restart, which clears its terminal first: asks while the
   * agent works on notes. Kept, the page gets the running session back, as
   * after a reload.
   */
  async requestRestart(): Promise<void> {
    if (await this.confirmEnd("restart")) this.restart();
    else this.send("agent:data", this.replay);
  }

  /**
   * Start Review Loop: Claude Code again on this conversation, with the
   * review loop as its first prompt, or a new conversation in the loop when
   * nothing was sent in this one yet. A running session is ended first,
   * which stops a turn in progress and drops what lives in the process
   * (session approvals, the permission mode, shells Claude started): the
   * user is asked before that, unless nothing was sent or typed. Then watch for the loop, so the header shows
   * it once it's waiting.
   */
  async startReviewLoop(): Promise<void> {
    if (!isClaudeCommand(this.options.command) || this.loop !== "off" || this.asking) return;
    const pty = this.pty;
    const conversation = this.conversation;
    const saved = await (this.options.hasConversation ?? ((id: string) => hasConversation(id)))(conversation);
    // A session where nothing was sent or typed loses nothing: no question
    const reason: RestartReason | null = this.draft ? "draft" : saved ? "conversation" : null;
    if (pty !== null && reason !== null) {
      this.asking = true;
      try {
        if (!(await this.options.confirmLoopRestart(reason))) return;
      } finally {
        this.asking = false;
      }
    }
    // Restarted or moved meanwhile: that session stays
    if (conversation !== this.conversation || (this.pty !== pty && this.pty !== null)) return;
    this.end();
    // The page clears its terminal, as for Restart: a resumed conversation is printed again
    this.send("agent:clear", null);
    this.start(saved ? "resume-loop" : "loop");
    this.view?.webContents.focus();
  }

  /** A session started into the loop: watch for it, so the header shows it once it's waiting. */
  private watchForLoop(): void {
    const started = this.pty;
    const until = Date.now() + LOOP_POLL_FOR_MS;
    const poll = async () => {
      if (this.pty !== started || started === null || this.loop !== "off" || Date.now() > until) return;
      await this.updateLoop(this.options.loops());
      setTimeout(() => void poll(), LOOP_POLL_MS);
    };
    setTimeout(() => void poll(), LOOP_POLL_MS);
  }

  /**
   * The review loops running now: the panel's session is in the one that
   * names it. An MCP server too old to name it is the session's when it
   * descends from the panel's process (not on Windows, without `ps`).
   */
  async updateLoop(sessions: readonly RunningLoop[]): Promise<void> {
    const check = ++this.loopCheck;
    const pty = this.pty;
    const session = this.session;
    let ours = sessions.find((s) => session !== null && s.panelSession === session);
    const unnamed = sessions.filter((s) => s.panelSession === undefined);
    if (ours === undefined && pty !== null && unnamed.length > 0) {
      const table = await readProcessTable();
      ours = table === null ? undefined : unnamed.find((s) => isDescendant(table, s.pid, pty.pid));
    }
    const state: LoopState = pty === null || ours === undefined ? "off" : ours.state;
    // A later check, or another session since, has the say
    if (check !== this.loopCheck || pty !== this.pty) return;
    this.loopPid = state === "off" ? null : (ours?.pid ?? null);
    this.setLoop(state);
  }

  /** Whether Claude Code ran in the panel's last session, for Settings → Coding agents. */
  get claudeFound(): boolean {
    return isClaudeCommand(this.options.command) && this.started && !this.claudeMissing;
  }

  /**
   * The setup strip's Copy: one of the plugin's commands or the permission
   * rule, to paste in the session. Folio never types them in.
   */
  copySetup(what: SetupCopy): void {
    clipboard.writeText(SETUP_COPIES[what]);
  }

  /**
   * Read Claude Code's files again and tell the page the steps. Only for
   * Claude Code: the plugin is its own.
   */
  async checkSetup(): Promise<void> {
    if (!isClaudeCommand(this.options.command)) return;
    const pty = this.pty;
    const read = this.options.claudeFiles ?? ((folder: string) => readClaudeFiles(folder));
    const files = await read(this.sessionFolder ?? this.folder());
    // Another session since: its own check has the say
    if (pty !== this.pty) return;
    if (pty !== null && this.pluginAtStart === null) this.pluginAtStart = files.plugin;
    this.setup = { ...files, claude: this.claudeFound, restart: files.plugin && this.pluginAtStart === false };
    this.send("agent:setup", this.setup);
    this.pollSetup();
  }

  /** Check again every few seconds while the strip shows. */
  private pollSetup(): void {
    const poll = this.visible && this.tab === "agent" && this.pty !== null && this.setup !== null && !setupDone(this.setup);
    if (poll && this.setupTimer === null) {
      this.setupTimer = setInterval(() => void this.checkSetup(), SETUP_POLL_MS);
      this.setupTimer.unref();
    } else if (!poll && this.setupTimer !== null) {
      clearInterval(this.setupTimer);
      this.setupTimer = null;
    }
  }

  /** The header's Stop: end the session's review loop. */
  endLoop(): void {
    if (this.loopPid !== null) this.options.endLoop(this.loopPid);
  }

  setHeight(height: number): void {
    this.height = Math.max(MIN_HEIGHT, height);
    this.layout();
    this.options.onSizeChange({ width: this.width, height: this.height });
  }

  setWidth(width: number): void {
    this.width = Math.max(MIN_WIDTH, width);
    this.layout();
    this.options.onSizeChange({ width: this.width, height: this.height });
  }

  /** Dock the panel at the bottom or on the right, and remember it. */
  setPosition(position: PanelPosition): void {
    if (position === this.position) return;
    this.position = position;
    this.layout();
    this.options.onPositionChange(position);
    if (this.visible && this.tab === "agent") this.view?.webContents.focus();
  }

  /** End the session (SIGHUP, as closing a terminal does). */
  end(): void {
    const pty = this.pty;
    this.pty = null;
    this.session = null;
    this.replay = "";
    this.draft = false;
    this.loopPid = null;
    this.pluginAtStart = null;
    this.setLoop("off");
    this.pollSetup();
    if (pty === null) return;
    try {
      pty.kill();
    } catch {
      // Already gone
    }
  }

  dispose(): void {
    this.end();
    const view = this.view;
    this.view = null;
    if (view !== null && !view.webContents.isDestroyed()) view.webContents.close();
  }

  private folder(): string {
    return this.requestedFolder ?? this.options.workspace() ?? os.homedir();
  }

  /** Whether the folder asked for is `workspace` or inside it. */
  private requestedInside(workspace: string | null): boolean {
    const requested = this.requestedFolder;
    return workspace !== null && requested !== null && (requested === workspace || requested.startsWith(workspace + path.sep));
  }

  private start(mode: "new" | "loop" | "resume-loop" = "new"): void {
    const folder = this.folder();
    // The user's setting: a new conversation starts in the loop, once the plugin has the command
    if (mode === "new" && isClaudeCommand(this.options.command) && this.options.startInLoop?.() === true) {
      if ((this.options.pluginNow ?? ((f: string) => pluginInstalledNow(f)))(folder)) mode = "loop";
    }
    const command = sessionCommand(this.options.command, this.conversation, mode);
    const launch = agentLaunch(command, process.platform, process.env);
    const session = randomUUID();
    const pty = spawn(launch.file, launch.args, {
      name: "xterm-256color",
      cols: this.size.cols,
      rows: this.size.rows,
      cwd: folder,
      env: agentEnv(process.env, session),
    });
    this.pty = pty;
    this.session = session;
    this.sessionFolder = folder;
    this.started = true;
    this.claudeMissing = false;
    this.pluginAtStart = null;
    // A session that was ended or replaced may still report; only the current one counts
    pty.onData((data) => {
      if (this.pty !== pty) return;
      this.replay = (this.replay + data).slice(-REPLAY_LIMIT);
      this.send("agent:data", data);
    });
    pty.onExit(({ exitCode }) => {
      if (this.pty !== pty) return;
      this.pty = null;
      this.setLoop("off");
      const missing = missingAgent(this.options.command, exitCode, process.platform);
      if (missing !== null) this.claudeMissing = true;
      this.send("agent:exit", { code: exitCode, missing });
      void this.checkSetup();
    });
    this.sendInfo();
    void this.checkSetup();
    if (mode !== "new") this.watchForLoop();
  }

  private sendInfo(): void {
    const claude = isClaudeCommand(this.options.command);
    this.send("agent:info", {
      title: claude ? "Claude Code" : this.options.command,
      folder: path.basename(this.sessionFolder ?? this.folder()),
      // In a folder of the workspace: the folder is a menu to move it (folderMenu)
      narrowed: this.folderChoices().length > 0,
      // The command Start Review Loop sends as the first prompt; none for other agents
      reviewLoop: claude ? REVIEW_LOOP_COMMAND : null,
    });
  }

  private setLoop(state: LoopState): void {
    if (state === this.loop) return;
    this.loop = state;
    this.send("agent:loop", state);
  }

  private send(channel: string, value: unknown): void {
    const contents = this.view?.webContents;
    if (contents !== undefined && !contents.isDestroyed()) contents.send(channel, value);
  }

  private ensureView(): WebContentsView {
    if (this.view !== null) return this.view;
    const view = new WebContentsView({
      webPreferences: {
        preload: this.options.preload,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    view.setBackgroundColor(this.options.backgroundColor());
    // Links the agent prints open in the browser; the page never navigates
    view.webContents.setWindowOpenHandler(({ url }) => {
      this.options.openExternal(url);
      return { action: "deny" };
    });
    view.webContents.on("will-navigate", (event, url) => {
      event.preventDefault();
      this.options.openExternal(url);
    });
    this.win.contentView.addChildView(view);
    void view.webContents.loadURL(this.options.url);
    this.view = view;
    return view;
  }

  private layout(): void {
    if (this.win.isDestroyed()) return;
    const { width, height } = this.win.getContentBounds();
    // The page's CSS pixels are larger than the window's when it's zoomed
    const gap = Math.round(this.bottomGap * this.win.webContents.getZoomFactor());
    const rightFits = width >= MIN_WIDTH + MIN_DOCUMENTS_WIDTH;
    const position = this.position === "right" && rightFits ? "right" : "bottom";
    let reserved: PanelLayout;
    if (position === "right") {
      const panel = this.visible ? Math.min(this.width, width - MIN_DOCUMENTS_WIDTH) : 0;
      this.bounds = { x: width - panel, y: 0 };
      this.view?.setBounds({ ...this.bounds, width: panel, height: Math.max(0, height - gap) });
      reserved = { height: 0, width: panel, gap: this.bottomGap };
    } else {
      const panel = this.visible ? Math.max(0, Math.min(this.height, height - gap - MIN_DOCUMENTS_HEIGHT)) : 0;
      this.bounds = { x: 0, y: height - gap - panel };
      this.view?.setBounds({ ...this.bounds, width, height: panel });
      reserved = { height: panel, width: 0, gap: this.bottomGap };
    }
    const was = this.reserved;
    if (reserved.height !== was.height || reserved.width !== was.width || reserved.gap !== was.gap) {
      this.reserved = reserved;
      this.options.onLayout(reserved);
    }
    // Recorded only once there's a page to tell (it's told again when it's ready)
    if (this.view !== null && (this.place?.position !== position || this.place.rightFits !== rightFits)) {
      this.place = { position, rightFits };
      this.send("agent:place", this.place);
    }
  }
}

function isSize(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value < 10_000;
}

/**
 * The panel page's channels. `find` gives the panel whose page sent the
 * message; messages from any other page are dropped.
 */
export function registerAgentIpc(find: (sender: WebContents) => AgentPanel | null): void {
  const on = (channel: string, handler: (panel: AgentPanel, ...args: unknown[]) => void) => {
    ipcMain.on(channel, (event: IpcMainEvent, ...args: unknown[]) => {
      const panel = find(event.sender);
      if (panel !== null) handler(panel, ...args);
    });
  };
  on("agent:ready", (panel, cols, rows) => {
    if (isSize(cols) && isSize(rows)) panel.ready(cols, rows);
  });
  on("agent:input", (panel, data) => {
    if (typeof data === "string") panel.input(data);
  });
  on("agent:resize", (panel, cols, rows) => {
    if (isSize(cols) && isSize(rows)) panel.resize(cols, rows);
  });
  on("agent:restart", (panel) => void panel.requestRestart());
  on("agent:start-review-loop", (panel) => void panel.startReviewLoop());
  on("agent:end-loop", (panel) => panel.endLoop());
  on("agent:copy-setup", (panel, what) => {
    if (isSetupCopy(what)) panel.copySetup(what);
  });
  on("agent:hide", (panel) => panel.hide());
  on("agent:folder-menu", (panel, x, y) => {
    if (typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y)) void panel.folderMenu({ x, y });
  });
  on("agent:height", (panel, height) => {
    if (isSize(height)) panel.setHeight(height);
  });
  on("agent:width", (panel, width) => {
    if (isSize(width)) panel.setWidth(width);
  });
  on("agent:position", (panel, position) => {
    if (isPanelPosition(position)) panel.setPosition(position);
  });
  on("agent:show-messages", (panel) => panel.show(null, "messages"));
}
