/**
 * messagesPane.ts — The agent panel's API in a browser tab
 * (docs/design/folio-server.md, The browser UI). There's no agent panel,
 * no terminal: only its Messages tab, drawn by the page as a pane of its
 * own, on the right or, in a narrow window, at the bottom. It keeps the
 * room the way the desktop's main process does (desktop/src/agentPanel.ts),
 * with the same CSS variables, so the page lays out as it does there.
 */

import type { AgentPanelTab, AgentPanelTabState } from "../desktop";

// As the desktop's panel (desktop/src/agentPanel.ts)
const DEFAULT_WIDTH = 480;
const MIN_WIDTH = 360;
const MIN_DOCUMENTS_WIDTH = 520;
const DEFAULT_HEIGHT = 320;
const MIN_HEIGHT = 120;
const MIN_DOCUMENTS_HEIGHT = 200;

/** The view state key of the pane's size, as the desktop keeps its panel's. */
export const PANE_SIZE_KEY = "folio.agentPanelSize";

type Place = "bottom" | "right" | null;

interface Store {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

const TAB: AgentPanelTabState = { tab: "messages", agent: "Claude Code" };

export class MessagesPane {
  private visible = false;
  private width = DEFAULT_WIDTH;
  private height = DEFAULT_HEIGHT;
  private gap = 0;
  private place: Place = null;
  private readonly visibleListeners = new Set<(visible: boolean) => void>();
  private readonly layoutListeners = new Set<(place: Place) => void>();

  constructor(
    private readonly store: Store,
    private readonly root: HTMLElement = document.documentElement,
    private readonly view: { innerWidth: number; innerHeight: number; addEventListener: Window["addEventListener"] } = window,
  ) {
    try {
      const saved = JSON.parse(store.get(PANE_SIZE_KEY) ?? "null") as { width?: unknown; height?: unknown } | null;
      if (typeof saved?.width === "number") this.width = Math.max(MIN_WIDTH, saved.width);
      if (typeof saved?.height === "number") this.height = Math.max(MIN_HEIGHT, saved.height);
    } catch {
      // Defaults
    }
    view.addEventListener("resize", () => this.layout());
  }

  /** The agent panel's API (desktop.d.ts), for Messages only. */
  api(): NonNullable<Window["markdownApi"]>["agentPanel"] {
    return {
      toggle: async () => this.setVisible(!this.visible),
      openInWorkspace: async () => {},
      isVisible: async () => this.visible,
      setup: async () => ({ claude: false, plugin: false, waitAllowed: false, restart: false }),
      onVisibleChange: (callback) => this.listen(this.visibleListeners, callback),
      toggleTab: async (tab: AgentPanelTab) => {
        if (tab === "messages") this.setVisible(!this.visible);
      },
      show: async (tab: AgentPanelTab) => {
        if (tab === "messages") this.setVisible(true);
      },
      hide: async () => this.setVisible(false),
      tab: async () => TAB,
      onTabChange: () => () => {},
      setMessagesNews: () => {},
      setSize: (side, size) => {
        if (!Number.isFinite(size) || size <= 0) return;
        if (side === "width") this.width = Math.max(MIN_WIDTH, Math.round(size));
        else this.height = Math.max(MIN_HEIGHT, Math.round(size));
        this.store.set(PANE_SIZE_KEY, JSON.stringify({ width: this.width, height: this.height }));
        this.layout();
      },
      setBottomGap: (gap) => {
        this.gap = gap;
        this.layout();
      },
      onLayoutChange: (callback) => this.listen(this.layoutListeners, callback),
    };
  }

  private listen<T>(set: Set<(value: T) => void>, callback: (value: T) => void): () => void {
    set.add(callback);
    return () => set.delete(callback);
  }

  private setVisible(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    this.layout();
    for (const listener of this.visibleListeners) listener(visible);
  }

  /** Keep the room: on the right when both fit, else at the bottom; nothing while hidden. */
  private layout(): void {
    const { innerWidth: width, innerHeight: height } = this.view;
    let place: Place = null;
    let right = 0;
    let bottom = 0;
    if (this.visible) {
      if (width >= MIN_WIDTH + MIN_DOCUMENTS_WIDTH) {
        place = "right";
        right = Math.min(this.width, width - MIN_DOCUMENTS_WIDTH);
      } else {
        place = "bottom";
        bottom = Math.max(0, Math.min(this.height, height - this.gap - MIN_DOCUMENTS_HEIGHT));
      }
    }
    const style = this.root.style;
    if (place === null) {
      style.removeProperty("--agent-panel-width");
      style.removeProperty("--agent-panel-height");
      style.removeProperty("--agent-panel-inset");
    } else {
      style.setProperty("--agent-panel-width", `${right}px`);
      style.setProperty("--agent-panel-height", `${bottom}px`);
      style.setProperty("--agent-panel-inset", `${bottom > 0 ? bottom + this.gap : 0}px`);
    }
    if (place !== this.place || place !== null) {
      this.place = place;
      for (const listener of this.layoutListeners) listener(place);
    }
  }
}
