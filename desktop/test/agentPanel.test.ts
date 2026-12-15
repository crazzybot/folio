import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// What the panel drives: Electron's view and IPC, node-pty, and `ps`. The
// session logic under them is the real one.

interface FakePty {
  pid: number;
  file: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  written: string[];
  killed: boolean;
  data: (data: string) => void;
  exit: (exitCode: number) => void;
  write(data: string): void;
  resize(): void;
  kill(): void;
  onData(callback: (data: string) => void): void;
  onExit(callback: (event: { exitCode: number }) => void): void;
}

const ptys: FakePty[] = [];
const ipcHandlers = new Map<string, (event: { sender: unknown }, ...args: unknown[]) => void>();
const processTable = vi.fn<() => Promise<Map<number, number> | null>>();

vi.mock("electron", () => {
  class WebContentsView {
    bounds = { x: 0, y: 0, width: 0, height: 0 };
    visible = false;
    webContents = {
      sent: [] as [string, unknown][],
      isDestroyed: () => false,
      send(channel: string, value: unknown) {
        this.sent.push([channel, value]);
      },
      focus: () => undefined,
      close: () => undefined,
      on: () => undefined,
      setWindowOpenHandler: () => undefined,
      loadURL: () => Promise.resolve(),
    };
    setVisible(visible: boolean) {
      this.visible = visible;
    }
    setBounds(bounds: { x: number; y: number; width: number; height: number }) {
      this.bounds = bounds;
    }
    setBackgroundColor() {}
  }
  return {
    WebContentsView,
    clipboard: { writeText: vi.fn() },
    ipcMain: {
      on: (channel: string, handler: (event: { sender: unknown }, ...args: unknown[]) => void) => ipcHandlers.set(channel, handler),
    },
  };
});

vi.mock("node-pty", () => ({
  spawn: (file: string, args: string[], options: { cwd: string; env: Record<string, string> }): FakePty => {
    const pty: FakePty = {
      pid: 1000 + ptys.length,
      file,
      args,
      cwd: options.cwd,
      env: options.env,
      written: [],
      killed: false,
      data: () => undefined,
      exit: () => undefined,
      write(data) {
        this.written.push(data);
      },
      resize() {},
      kill() {
        this.killed = true;
      },
      onData(callback) {
        this.data = callback;
      },
      onExit(callback) {
        this.exit = (exitCode) => callback({ exitCode });
      },
    };
    ptys.push(pty);
    return pty;
  },
}));

vi.mock("../src/processTree", async (original) => ({
  ...(await original<typeof import("../src/processTree")>()),
  readProcessTable: () => processTable(),
}));

const { AgentPanel, panelSize, registerAgentIpc } = await import("../src/agentPanel");
type Panel = InstanceType<typeof AgentPanel>;

const workspace = path.join(path.sep, "work", "repo");

function fakeWindow(height = 900, width = 1200) {
  const size = { width, height };
  return {
    size,
    on: () => undefined,
    isDestroyed: () => false,
    getContentBounds: () => ({ x: 0, y: 0, ...size }),
    webContents: { getZoomFactor: () => 1, focus: () => undefined },
    contentView: { addChildView: () => undefined },
  };
}

function setup(
  options: {
    command?: string;
    windowHeight?: number;
    windowWidth?: number;
    position?: "bottom" | "right";
    size?: { width: number; height: number };
    /** The user's answer to a question before the session ends. */
    answer?: boolean;
    /** The folder picked in the header's menu, by index. */
    pick?: number | null;
    tab?: "agent" | "messages";
    /** Whether Claude Code saved the conversation (Start Review Loop resumes it). */
    saved?: boolean;
    /** The user's answer to Start Review Loop's question. */
    restart?: boolean;
    /** The setting: new sessions start in the review loop. */
    startInLoop?: boolean;
    /** Whether the plugin is installed (for the setting). */
    plugin?: boolean;
  } = {},
) {
  let current: string | null = workspace;
  const layouts: [number, number, number][] = [];
  const positions: string[] = [];
  const sizes: { width: number; height: number }[] = [];
  const endedLoops: number[] = [];
  const asked: { message: string; detail: string; button: string }[] = [];
  const restarts: string[] = [];
  const menus: { choices: unknown[]; at: { x: number; y: number } }[] = [];
  const tabs: string[] = [];
  const shown: boolean[] = [];
  const win = fakeWindow(options.windowHeight, options.windowWidth);
  const panel: Panel = new AgentPanel(win as never, {
    url: "app://folio/agent.html",
    preload: "agentPreload.js",
    command: options.command ?? "claude",
    workspace: () => current,
    position: options.position ?? "bottom",
    ...(options.tab === undefined ? {} : { tab: options.tab }),
    onTabChange: ({ tab }) => tabs.push(tab),
    onLayout: ({ height, width, gap }) => layouts.push([height, width, gap]),
    size: options.size ?? null,
    onPositionChange: (position) => positions.push(position),
    onSizeChange: (size) => sizes.push(size),
    onVisible: (visible) => shown.push(visible),
    openExternal: () => undefined,
    backgroundColor: () => "#000",
    loops: () => [],
    endLoop: (pid) => endedLoops.push(pid),
    ask: (message, detail, button) => {
      asked.push({ message, detail, button });
      return Promise.resolve(options.answer ?? true);
    },
    chooseFolder: (choices, at) => {
      menus.push({ choices: [...choices], at });
      return Promise.resolve(options.pick ?? null);
    },
    confirmLoopRestart: (reason) => {
      restarts.push(reason);
      return Promise.resolve(options.restart ?? true);
    },
    hasConversation: () => Promise.resolve(options.saved ?? false),
    startInLoop: () => options.startInLoop ?? false,
    pluginNow: () => options.plugin ?? true,
  });
  /** The panel's page: what it was sent, and its view's place. */
  const page = () =>
    (panel as unknown as { view: { bounds: { x: number; y: number; width: number; height: number }; webContents: { sent: [string, unknown][] } } | null })
      .view;
  const sent = (channel: string) => page()?.webContents.sent.filter(([c]) => c === channel).map(([, value]) => value) ?? [];
  return {
    panel,
    win,
    layouts,
    positions,
    sizes,
    endedLoops,
    asked,
    restarts,
    menus,
    tabs,
    shown,
    page,
    sent,
    setWorkspace: (folder: string | null) => {
      current = folder;
      panel.workspaceChanged();
    },
  };
}

/** Show the panel and let its page start the session, as opening it does. */
function open(panel: Panel, folder: string | null = null): FakePty {
  panel.show(folder);
  panel.ready(80, 24);
  const pty = ptys.at(-1);
  if (pty === undefined) throw new Error("No session started");
  return pty;
}

beforeEach(() => {
  ptys.length = 0;
  processTable.mockReset();
});

describe("AgentPanel sessions", () => {
  it("starts the agent in the workspace when its page is ready, naming the session", () => {
    const { panel, sent } = setup();
    panel.show();
    expect(ptys).toHaveLength(0); // not before the terminal is there
    const pty = open(panel);
    expect(pty.cwd).toBe(workspace);
    expect(pty.env["FOLIO_AGENT_SESSION"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(sent("agent:info")).toEqual([{ title: "Claude Code", folder: "repo", narrowed: false, reviewLoop: "/folio:review-loop" }]);
  });

  it("replays a running session to a reloaded page instead of starting another", () => {
    const { panel, sent } = setup();
    const pty = open(panel);
    pty.data("hello");
    panel.ready(100, 30);
    expect(ptys).toHaveLength(1);
    expect(sent("agent:data")).toEqual(["hello", "hello"]);
  });

  it("passes on the user's keys, and nothing else", () => {
    const { panel } = setup();
    const pty = open(panel);
    panel.input("ls\r");
    expect(pty.written).toEqual(["ls\r"]);
  });

  it("moves the session with Open Agent Here, and keeps it for the folder it's in", async () => {
    const { panel, asked } = setup();
    const first = open(panel);
    const api = path.join(workspace, "api");
    await panel.openIn(api);
    expect(first.killed).toBe(true);
    expect(ptys.at(-1)?.cwd).toBe(api);
    await panel.openIn(api);
    expect(asked).toEqual([]); // no loop at work
    expect(ptys).toHaveLength(2);
  });

  it("starts the session in the workspace again with Open Agent in Workspace", async () => {
    const { panel, sent } = setup();
    const api = path.join(workspace, "api");
    await panel.openIn(api);
    panel.ready(80, 24);
    expect(sent("agent:info").at(-1)).toMatchObject({ folder: "api", narrowed: true });
    await panel.openInWorkspace();
    expect(ptys.at(-2)?.killed).toBe(true);
    expect(ptys.at(-1)?.cwd).toBe(workspace);
    expect(sent("agent:info").at(-1)).toMatchObject({ folder: "repo", narrowed: false });
    await panel.openInWorkspace();
    expect(ptys).toHaveLength(2);
  });

  it("offers the folders up to the workspace in the header's menu, and moves to the one picked", async () => {
    const { panel, menus } = setup({ pick: 1 });
    expect(panel.folderChoices()).toEqual([]);
    open(panel);
    expect(panel.folderChoices()).toEqual([]); // in the workspace: nothing to pick
    await panel.openIn(path.join(workspace, "specs", "api"));
    expect(panel.folderChoices().map((f) => f.choice)).toEqual([
      { label: "repo (workspace)", current: false },
      { label: "specs", current: false },
      { label: "specs/api", current: true },
    ]);
    await panel.folderMenu({ x: 10, y: 20 });
    expect(menus[0]?.at).toEqual({ x: 10, y: 900 - 320 + 20 }); // the page's point, in the window
    expect(ptys.at(-1)?.cwd).toBe(path.join(workspace, "specs"));
  });

  it("does nothing when the menu closes without a pick, or the current folder is picked", async () => {
    const closed = setup();
    await closed.panel.openIn(path.join(workspace, "api"));
    closed.panel.ready(80, 24);
    await closed.panel.folderMenu({ x: 0, y: 0 });
    const current = setup({ pick: 1 });
    await current.panel.openIn(path.join(workspace, "api"));
    current.panel.ready(80, 24);
    await current.panel.folderMenu({ x: 0, y: 0 });
    expect(ptys.map((p) => p.killed)).toEqual([false, false]);
  });

  it("keeps a running session where it is when the panel is shown for another folder", () => {
    const { panel } = setup();
    const pty = open(panel);
    panel.hide();
    panel.show(path.join(workspace, "api"));
    expect(pty.killed).toBe(false);
    expect(ptys).toHaveLength(1);
  });

  it("ignores what an ended session still reports", () => {
    const { panel, sent } = setup();
    const old = open(panel);
    panel.restart();
    old.data("late");
    old.exit(0);
    expect(sent("agent:data")).toEqual([]);
    expect(sent("agent:exit")).toEqual([]);
  });

  it("says when the shell couldn't find the agent", () => {
    const { panel, sent } = setup();
    const pty = open(panel);
    const notFound = process.platform === "win32" ? 9009 : 127;
    pty.exit(notFound);
    expect(sent("agent:exit")).toEqual([{ code: notFound, missing: { program: "claude", installUrl: expect.stringContaining("https://") } }]);
  });
});

describe("AgentPanel tabs", () => {
  it("shows Messages in the panel's room without its view or a session", () => {
    const { panel, page, layouts, shown } = setup({ tab: "messages" });
    panel.show();
    expect(page()).toBeNull();
    expect(ptys).toHaveLength(0);
    expect(layouts.at(-1)).toEqual([320, 0, 0]);
    expect(shown).toEqual([true]);
  });

  it("hides the terminal on Messages and keeps the session running behind it", () => {
    const { panel, page, tabs, shown } = setup();
    const pty = open(panel);
    panel.show(null, "messages");
    expect(page()?.visible).toBe(false);
    expect(pty.killed).toBe(false);
    expect(tabs).toEqual(["messages"]);
    panel.show(null, "agent");
    expect(page()?.visible).toBe(true);
    expect(ptys).toHaveLength(1);
    // Switching tabs isn't showing the panel again
    expect(shown).toEqual([true]);
  });

  it("hides the panel from a tab's button only when that tab shows", () => {
    const { panel } = setup();
    panel.toggleTab("messages");
    expect(panel.isVisible).toBe(true);
    panel.toggleTab("agent");
    expect(panel.isVisible).toBe(true);
    expect(panel.currentTab).toBe("agent");
    panel.toggleTab("agent");
    expect(panel.isVisible).toBe(false);
  });

  it("opens again on the tab it was left on, and on the agent for Open Agent Here", async () => {
    const { panel } = setup();
    panel.show(null, "messages");
    panel.hide();
    panel.toggle();
    expect(panel.currentTab).toBe("messages");
    await panel.openIn(path.join(workspace, "specs"));
    expect(panel.currentTab).toBe("agent");
  });

  it("tells the agent's page when Messages has news, and again when it reloads", () => {
    const { panel, sent } = setup();
    open(panel);
    panel.setMessagesNews(true);
    panel.ready(80, 24);
    expect(sent("agent:messages-news")).toEqual([false, true, true]);
  });
});

describe("AgentPanel and the workspace", () => {
  it("restarts an open panel's session in a new workspace", () => {
    const { panel, setWorkspace } = setup();
    const old = open(panel);
    setWorkspace(path.join(path.sep, "work", "other"));
    expect(old.killed).toBe(true);
    expect(ptys.at(-1)?.cwd).toBe(path.join(path.sep, "work", "other"));
  });

  it("ends a hidden panel's session, for the next one to start in the new workspace", () => {
    const { panel, setWorkspace } = setup();
    const old = open(panel);
    panel.hide();
    setWorkspace(path.join(path.sep, "work", "other"));
    expect(old.killed).toBe(true);
    expect(ptys).toHaveLength(1);
  });

  it("keeps a session in a folder of the workspace when the workspace is set again", () => {
    const { panel, setWorkspace } = setup();
    const pty = open(panel, path.join(workspace, "api"));
    setWorkspace(workspace);
    expect(pty.killed).toBe(false);
  });
});

describe("AgentPanel review loop", () => {
  it("finds its loop by the session the MCP server names, without reading processes", async () => {
    const { panel, sent } = setup();
    const pty = open(panel);
    const session = pty.env["FOLIO_AGENT_SESSION"];
    await panel.updateLoop([
      { pid: 1, state: "working", panelSession: "another panel" },
      { pid: 2, state: "waiting", panelSession: session },
    ]);
    expect(sent("agent:loop")).toEqual(["waiting"]);
    expect(processTable).not.toHaveBeenCalled();
  });

  it("finds an older MCP server's loop by its process descending from the session", async () => {
    const { panel, sent } = setup();
    const pty = open(panel);
    // The MCP server (502) under npx (501) under the session's agent
    processTable.mockResolvedValue(
      new Map([
        [502, 501],
        [501, pty.pid],
        [503, 99],
      ]),
    );
    await panel.updateLoop([
      { pid: 503, state: "working" },
      { pid: 502, state: "waiting" },
    ]);
    expect(sent("agent:loop")).toEqual(["waiting"]);
  });

  it("is off for loops elsewhere, and where processes can't be read (Windows)", async () => {
    const { panel, sent } = setup();
    open(panel);
    await panel.updateLoop([{ pid: 1, state: "waiting", panelSession: "another panel" }]);
    processTable.mockResolvedValue(null);
    await panel.updateLoop([{ pid: 2, state: "waiting" }]);
    expect(sent("agent:loop")).toEqual([]);
  });

  it("goes off when the session ends", async () => {
    const { panel, sent } = setup();
    const pty = open(panel);
    await panel.updateLoop([{ pid: 2, state: "waiting", panelSession: pty.env["FOLIO_AGENT_SESSION"] }]);
    panel.restart();
    expect(sent("agent:loop")).toEqual(["waiting", "off"]);
  });

  it("ends its own loop from the header's Stop, and none once it's off", async () => {
    const { panel, endedLoops } = setup();
    const pty = open(panel);
    await panel.updateLoop([
      { pid: 1, state: "waiting", panelSession: "another panel" },
      { pid: 2, state: "waiting", panelSession: pty.env["FOLIO_AGENT_SESSION"] },
    ]);
    panel.endLoop();
    await panel.updateLoop([{ pid: 1, state: "waiting", panelSession: "another panel" }]);
    panel.endLoop();
    expect(endedLoops).toEqual([2]);
  });
});

describe("AgentPanel Start Review Loop", () => {
  /** The command line the session's shell runs. */
  const commandOf = (pty: FakePty) => pty.args.at(-1) ?? "";

  it("starts Claude Code with Folio's conversation id", () => {
    const { panel } = setup();
    const pty = open(panel);
    expect(commandOf(pty)).toMatch(/claude --session-id [0-9a-f-]{36}$/);
  });

  it("resumes the same conversation into the loop, never typing into the session", async () => {
    const { panel, restarts, sent } = setup({ saved: true });
    const first = open(panel);
    const id = /--session-id (\S+)/.exec(commandOf(first))?.[1];
    await panel.startReviewLoop();
    expect(restarts).toEqual(["conversation"]);
    expect(first.killed).toBe(true);
    expect(first.written).toEqual([]);
    expect(sent("agent:clear")).toHaveLength(1);
    expect(commandOf(ptys.at(-1) as FakePty)).toBe(`exec claude --resume ${id} "/folio:review-loop"`);
  });

  it("starts the loop in the conversation when nothing was sent or typed yet, without asking", async () => {
    const { panel, restarts } = setup({ saved: false });
    const first = open(panel);
    const id = /--session-id (\S+)/.exec(commandOf(first))?.[1];
    first.data("Claude Code's welcome");
    await panel.startReviewLoop();
    expect(restarts).toEqual([]);
    expect(commandOf(ptys.at(-1) as FakePty)).toBe(`exec claude --session-id ${id} "/folio:review-loop"`);
  });

  it("asks when a message is half typed, and keeps the session and its screen on Cancel", async () => {
    const { panel, restarts, sent } = setup({ restart: false });
    const pty = open(panel);
    panel.input("half a messa");
    await panel.startReviewLoop();
    panel.input("ge\r");
    await panel.startReviewLoop();
    expect(restarts).toEqual(["draft"]);
    expect(ptys).toHaveLength(2);
    expect(pty.killed).toBe(true);
    expect(sent("agent:clear")).toHaveLength(1);
  });

  it("starts each new session in the loop with the setting, once the plugin is installed", () => {
    const on = setup({ startInLoop: true });
    const first = open(on.panel);
    expect(commandOf(first)).toMatch(/claude --session-id [0-9a-f-]{36} "\/folio:review-loop"$/);
    on.panel.restart();
    expect(commandOf(ptys.at(-1) as FakePty)).toMatch(/"\/folio:review-loop"$/);

    const noPlugin = setup({ startInLoop: true, plugin: false });
    expect(commandOf(open(noPlugin.panel))).toMatch(/--session-id [0-9a-f-]{36}$/);
    const other = setup({ startInLoop: true, command: "codex" });
    expect(commandOf(open(other.panel))).toBe("exec codex");
  });

  it("starts a new conversation with Restart", async () => {
    const { panel } = setup();
    const first = open(panel);
    panel.restart();
    const id = (pty: FakePty) => /--session-id (\S+)/.exec(commandOf(pty))?.[1];
    expect(id(ptys.at(-1) as FakePty)).not.toBe(id(first));
  });

  it("is only for Claude Code, and not while a loop runs", async () => {
    const other = setup({ command: "codex" });
    const pty = open(other.panel);
    expect(commandOf(pty)).toBe("exec codex");
    await other.panel.startReviewLoop();
    expect(ptys).toHaveLength(1);

    const { panel } = setup();
    const session = open(panel);
    await panel.updateLoop([{ pid: 2, state: "waiting", panelSession: session.env["FOLIO_AGENT_SESSION"] }]);
    await panel.startReviewLoop();
    expect(session.killed).toBe(false);
  });
});

describe("AgentPanel ending a session at work", () => {
  /** A session whose review loop works on notes sent from Folio. */
  async function working(options: { answer?: boolean } = {}) {
    const harness = setup(options);
    const pty = open(harness.panel);
    await harness.panel.updateLoop([{ pid: 2, state: "working", panelSession: pty.env["FOLIO_AGENT_SESSION"] }]);
    return { ...harness, pty };
  }

  it("asks only while the loop works on notes", async () => {
    const { panel, asked } = setup();
    const pty = open(panel);
    await panel.updateLoop([{ pid: 2, state: "waiting", panelSession: pty.env["FOLIO_AGENT_SESSION"] }]);
    expect(panel.isWorking).toBe(false);
    expect(await panel.confirmEnd("quit")).toBe(true);
    expect(asked).toEqual([]);
  });

  it("says what would be lost, and what ends it", async () => {
    const { panel, asked } = await working({ answer: false });
    expect(await panel.confirmEnd("quit")).toBe(false);
    expect(asked).toEqual([
      {
        message: "Claude Code is working on your review notes",
        detail: "Quitting Folio ends the session, and the work it has started on them will be lost.",
        button: "Quit",
      },
    ]);
  });

  it("restarts once the user agrees, and gives a kept session back to the page", async () => {
    const kept = await working({ answer: false });
    kept.pty.data("working…");
    await kept.panel.requestRestart();
    expect(kept.pty.killed).toBe(false);
    expect(kept.sent("agent:data")).toEqual(["working…", "working…"]);

    const ended = await working({ answer: true });
    await ended.panel.requestRestart();
    expect(ended.pty.killed).toBe(true);
    expect(ended.asked.map((q) => q.button)).toEqual(["Restart Session"]);
  });

  it("keeps the session where it is when the user cancels Open Agent Here", async () => {
    const { panel, pty, asked } = await working({ answer: false });
    await panel.openIn(path.join(workspace, "api"));
    expect(pty.killed).toBe(false);
    expect(asked.map((q) => q.button)).toEqual(["Open Agent Here"]);
  });

  it("names Open Agent in Workspace when it would end the session", async () => {
    const narrowed = await working({ answer: true, pick: 0 });
    // The working session is in the workspace: move it to a folder first, then back
    await narrowed.panel.openIn(path.join(workspace, "api"));
    narrowed.panel.ready(80, 24);
    const inFolder = ptys.at(-1);
    await narrowed.panel.updateLoop([{ pid: 3, state: "working", panelSession: inFolder?.env["FOLIO_AGENT_SESSION"] }]);
    await narrowed.panel.folderMenu({ x: 0, y: 0 });
    expect(narrowed.asked.map((q) => q.button)).toEqual(["Open Agent Here", "Open Agent in Workspace"]);
    expect(ptys.at(-1)?.cwd).toBe(workspace);
  });

  it("asks one question at a time", async () => {
    const { panel } = await working();
    const first = panel.confirmEnd("close");
    expect(await panel.confirmEnd("quit")).toBe(false);
    expect(await first).toBe(true);
  });

  it("knows which workspaces end the session", () => {
    const { panel } = setup();
    open(panel, path.join(workspace, "api"));
    expect(panel.endsWithWorkspace(workspace)).toBe(false);
    expect(panel.endsWithWorkspace(path.join(workspace, "api"))).toBe(false);
    expect(panel.endsWithWorkspace(path.join(path.sep, "work", "other"))).toBe(true);
  });
});

describe("AgentPanel layout", () => {
  it("takes its height from the documents, leaving them room", () => {
    const { panel, layouts, page } = setup({ windowHeight: 600 });
    panel.setBottomGap(24);
    panel.show();
    expect(layouts.at(-1)).toEqual([320, 0, 24]);
    expect(page()?.bounds).toMatchObject({ y: 600 - 24 - 320, height: 320 });
    panel.setHeight(5000);
    // 600 - 24 for the status bar - 200 the documents keep
    expect(layouts.at(-1)).toEqual([376, 0, 24]);
    panel.hide();
    expect(layouts.at(-1)).toEqual([0, 0, 24]);
  });

  it("on the right, takes its width beside the documents, above the status bar", () => {
    const { panel, layouts, page, sent } = setup({ windowHeight: 800, windowWidth: 1600, position: "right" });
    panel.setBottomGap(24);
    panel.show();
    expect(layouts.at(-1)).toEqual([0, 480, 24]);
    expect(page()?.bounds).toEqual({ x: 1600 - 480, y: 0, width: 480, height: 800 - 24 });
    expect(sent("agent:place").at(-1)).toEqual({ position: "right", rightFits: true });
    panel.setWidth(5000);
    // 1600 - 520 the documents keep
    expect(layouts.at(-1)).toEqual([0, 1080, 24]);
    panel.setWidth(10);
    expect(layouts.at(-1)).toEqual([0, 360, 24]);
  });

  it("moves to the right and back, remembering it", () => {
    const { panel, layouts, positions, sent } = setup({ windowWidth: 1600 });
    panel.show();
    panel.setPosition("right");
    expect(layouts.at(-1)).toEqual([0, 480, 0]);
    expect(panel.preferredPosition).toBe("right");
    panel.setPosition("bottom");
    expect(layouts.at(-1)).toEqual([320, 0, 0]);
    expect(positions).toEqual(["right", "bottom"]);
    expect(sent("agent:place")).toEqual([
      { position: "bottom", rightFits: true },
      { position: "right", rightFits: true },
      { position: "bottom", rightFits: true },
    ]);
  });

  it("goes to the bottom in a window too narrow for it on the right, and back once it's wide enough", () => {
    const { panel, win, layouts, sent } = setup({ windowWidth: 800, position: "right" });
    panel.show();
    expect(layouts.at(-1)).toEqual([320, 0, 0]);
    expect(sent("agent:place").at(-1)).toEqual({ position: "bottom", rightFits: false });
    expect(panel.preferredPosition).toBe("right");
    win.size.width = 1200;
    panel.setBottomGap(0); // a layout, as the window's resize event gives
    expect(layouts.at(-1)).toEqual([0, 480, 0]);
    expect(sent("agent:place").at(-1)).toEqual({ position: "right", rightFits: true });
  });

  it("starts at the size it was left at, and reports each resize to remember", () => {
    const { panel, layouts, sizes } = setup({ windowWidth: 1600, size: { width: 560, height: 250 } });
    panel.show();
    expect(layouts.at(-1)).toEqual([250, 0, 0]);
    panel.setPosition("right");
    expect(layouts.at(-1)).toEqual([0, 560, 0]);
    panel.setWidth(600);
    panel.setPosition("bottom");
    panel.setHeight(300);
    expect(sizes).toEqual([
      { width: 600, height: 250 },
      { width: 600, height: 300 },
    ]);
  });

  it("keeps a saved size only when it's one", () => {
    expect(panelSize({ width: 560, height: 250 })).toEqual({ width: 560, height: 250 });
    expect(panelSize({ width: "560", height: 250 })).toBeNull();
    expect(panelSize({ width: 1e9, height: 250 })).toBeNull();
    expect(panelSize(null)).toBeNull();
  });

  it("tells a reloaded page where it is", () => {
    const { panel, sent } = setup({ windowWidth: 1600, position: "right" });
    open(panel);
    const before = sent("agent:place").length;
    panel.ready(80, 24);
    expect(sent("agent:place")).toHaveLength(before + 1);
    expect(sent("agent:place").at(-1)).toEqual({ position: "right", rightFits: true });
  });
});

describe("registerAgentIpc", () => {
  it("answers only the panel's own page, and only well-formed messages", () => {
    const { panel, page } = setup();
    const pty = open(panel);
    registerAgentIpc((sender) => (sender === page()?.webContents ? panel : null));
    const input = ipcHandlers.get("agent:input");
    const height = ipcHandlers.get("agent:height");
    const position = ipcHandlers.get("agent:position");
    expect(ipcHandlers.has("agent:start-review-loop")).toBe(true);
    expect(ipcHandlers.has("agent:copy-review-loop")).toBe(false);
    if (input === undefined || height === undefined || position === undefined) throw new Error("Not registered");
    input({ sender: page()?.webContents }, "y");
    input({ sender: {} }, "rm -rf ~\r"); // the document view, say
    input({ sender: page()?.webContents }, 42);
    expect(pty.written).toEqual(["y"]);
    const spy = vi.spyOn(panel, "setHeight");
    height({ sender: page()?.webContents }, -5);
    height({ sender: page()?.webContents }, 1.5);
    expect(spy).not.toHaveBeenCalled();
    const move = vi.spyOn(panel, "setPosition");
    position({ sender: page()?.webContents }, "left");
    position({ sender: {} }, "right");
    expect(move).not.toHaveBeenCalled();
  });
});
