/** The agent panel's bridge to the main process (desktop/src/agentPreload.ts). */
export interface AgentApi {
  /** The terminal is ready at this size: starts the session, or replays it after a reload. */
  ready(cols: number, rows: number): void;
  /** Keys typed in the terminal. */
  input(data: string): void;
  resize(cols: number, rows: number): void;
  /** End the session and start a new one. */
  restart(): void;
  /** Put the review loop's command on the clipboard, for the user to paste into the session. */
  startReviewLoop(): void;
  /** End the session's review loop, as End Review Loop does. */
  endLoop(): void;
  /** Put the setup strip's text on the clipboard: the plugin's commands, or the permission rule. */
  copySetup(what: "marketplace" | "install" | "rule"): void;
  hide(): void;
  /** Show the header's folder menu at the page's point (x, y): the session can start in another folder. */
  folderMenu(x: number, y: number): void;
  /** The panel's new height while its top edge is dragged. */
  setHeight(height: number): void;
  /** The panel's new width while its left edge is dragged (on the right). */
  setWidth(width: number): void;
  /** Dock the panel at the bottom or on the right. */
  setPosition(position: PanelPosition): void;
  /** The header's Messages tab: the panel shows Messages (the document page draws it) in the terminal's place. */
  showMessages(): void;
  /** Messages has answers or questions not seen yet: a dot on its tab. */
  onMessagesNews(callback: (news: boolean) => void): () => void;
  onData(callback: (data: string) => void): () => void;
  /** The session ended; `missing` when the shell didn't find the agent's program (not installed). */
  onExit(callback: (exit: AgentExit) => void): () => void;
  /**
   * What runs where, for the panel's header; `narrowed` when the session is
   * in a folder of the workspace (the folder is a menu); `reviewLoop` is the
   * command that starts it (Claude Code), else null.
   */
  onInfo(callback: (info: { title: string; folder: string; narrowed: boolean; reviewLoop: string | null }) => void): () => void;
  /** The session's review loop: off, waiting for notes, or working on them. */
  onLoop(callback: (state: LoopState) => void): () => void;
  /** What's left to set up for a review loop in Claude Code (agentPanel.ts); never sent for other agents. */
  onSetup(callback: (setup: AgentSetup) => void): () => void;
  /** The panel was shown: take the keyboard. */
  onFocus(callback: () => void): () => void;
  /** The session restarts into the review loop: clear the terminal, as Restart does. */
  onClear(callback: () => void): () => void;
  /** Where the panel shows, and whether the window has room for it on the right. */
  onPlace(callback: (place: { position: PanelPosition; rightFits: boolean }) => void): () => void;
}

export type PanelPosition = "bottom" | "right";

export interface AgentExit {
  code: number;
  /** The program that wasn't found, and Claude Code's install guide when it's `claude`. */
  missing: { program: string; installUrl: string | null } | null;
}

export interface AgentSetup {
  claude: boolean;
  plugin: boolean;
  waitAllowed: boolean;
  /** The plugin was installed after the session started: it needs a new one. */
  restart: boolean;
}

export type LoopState = "off" | "waiting" | "working";

declare global {
  interface Window {
    agentApi?: AgentApi;
  }
}
