/**
 * The agent panel: a terminal running the user's coding agent (Claude Code)
 * in the workspace. Its own page and view, apart from the document UI: only
 * this page can reach the session (desktop/src/agentPanel.ts).
 */

import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import "../index.css";
import "./agent.css";
import type { AgentApi, AgentExit, AgentSetup, LoopState, PanelPosition } from "./agentApi";

const lightQuery = window.matchMedia("(prefers-color-scheme: light)");

/** The terminal's colours, from the app's palette (index.css). */
function terminalTheme(): Record<string, string> {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  return {
    background: token("--color-bg"),
    foreground: token("--color-text"),
    cursor: token("--color-text-strong"),
    selectionBackground: token("--color-selected-focus-bg"),
  };
}

function applyTheme(terminal: Terminal | null): void {
  document.documentElement.dataset["theme"] = lightQuery.matches ? "light" : "dark";
  if (terminal !== null) terminal.options.theme = terminalTheme();
}

interface Header {
  root: HTMLElement;
  /** What runs, and in which folder: a menu of the folders up to the workspace when `narrowed`. */
  setInfo(name: string, folder: string, narrowed: boolean): void;
  /** Show the review loop's state, or the button to start it. */
  setLoop(state: LoopState, command: string | null): void;
  /** Where the panel shows: the move button offers the other side. */
  setPlace(position: PanelPosition, rightFits: boolean): void;
  /** Messages has news: a dot on its tab. */
  setMessagesNews(news: boolean): void;
}

const SVG = "http://www.w3.org/2000/svg";

/** A window with the panel at the bottom or on the right, as VS Code's panel position icons. */
function positionIcon(position: PanelPosition): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("viewBox", "0 0 14 14");
  svg.setAttribute("aria-hidden", "true");
  const frame = document.createElementNS(SVG, "rect");
  frame.setAttribute("x", "1.5");
  frame.setAttribute("y", "2.5");
  frame.setAttribute("width", "11");
  frame.setAttribute("height", "9");
  frame.setAttribute("rx", "1");
  frame.setAttribute("fill", "none");
  frame.setAttribute("stroke", "currentColor");
  const panel = document.createElementNS(SVG, "rect");
  const box = position === "right" ? ["8", "2.5", "4.5", "9"] : ["1.5", "7.5", "11", "4"];
  for (const [i, name] of ["x", "y", "width", "height"].entries()) panel.setAttribute(name, box[i] ?? "0");
  panel.setAttribute("fill", "currentColor");
  svg.append(frame, panel);
  return svg;
}

/** A 14 px stroked icon for the header's buttons, from its path data. */
function strokeIcon(...paths: string[]): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("viewBox", "0 0 14 14");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

const COPY_ICON = ["M4.5 4.5V2.5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-2", "M2.5 5.5h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1z"];
const COPIED_ICON = ["M2.5 7.5l3 3 6-7"];
const RESTART_ICON = ["M11.5 7a4.5 4.5 0 1 1-1.3-3.2", "M11 1.5v2.8H8.2"];
const MENU_ICON = ["M4 5.5 7 8.5l3-3"];
/** The review loop's state in words, on its row when the panel is on the right. */
const LOOP_STATES: Record<LoopState, string> = {
  off: "No review loop",
  waiting: "Waiting for your notes",
  working: "Working on your notes",
};
/** Hides toward the window's edge it's docked at. */
const HIDE_ICON: Record<PanelPosition, string[]> = { bottom: ["M3.5 5.5 7 9l3.5-3.5"], right: ["M5.5 3.5 9 7l-3.5 3.5"] };

function header(api: AgentApi, terminal: Terminal): Header {
  const root = document.createElement("header");
  root.className = "bar";
  const title = document.createElement("span");
  title.className = "title";
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = "Agent";
  // The session's folder. In a folder of the workspace (Open Agent Here) it's
  // a menu, to start the session in the workspace again: notes from
  // documents outside the folder don't reach it
  const folder = document.createElement("button");
  folder.className = "folder";
  folder.hidden = true;
  folder.addEventListener("click", () => {
    const box = folder.getBoundingClientRect();
    api.folderMenu(box.left, box.bottom);
  });
  title.append(name, folder);
  // The panel's other tab (request-answers.md §3): Messages, the requests
  // sent from Folio and their answers. The document page draws it in this
  // view's place, so the session runs on behind it
  const tabs = document.createElement("div");
  tabs.className = "tabs";
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Agent Panel");
  title.setAttribute("role", "tab");
  title.setAttribute("aria-selected", "true");
  const messages = document.createElement("button");
  messages.className = "tab";
  messages.setAttribute("role", "tab");
  messages.setAttribute("aria-selected", "false");
  messages.textContent = "Messages";
  messages.title = "Messages: what you asked the agent from Folio, and its answers";
  messages.addEventListener("click", () => api.showMessages());
  tabs.append(title, messages);
  // The review loop: Claude waits for the notes sent from Folio. One button,
  // as the header has little room on the right: its dot says waiting or
  // working, and it ends the loop as End Review Loop does (the panel has the
  // one session, so no folder to name)
  const loop = document.createElement("button");
  loop.className = "loop";
  loop.textContent = "Stop review loop";
  loop.setAttribute("aria-label", "End Review Loop");
  loop.hidden = true;
  loop.addEventListener("click", () => api.endLoop());
  // Off: the command that starts it, to copy and paste into the session.
  // Folio doesn't send it: only the user's keys go in
  const offer = document.createElement("span");
  offer.className = "loopOffer";
  offer.hidden = true;
  offer.title = "Paste it in the panel and press Enter: Claude waits for the notes you send from Folio.";
  const command = document.createElement("code");
  // Icon buttons, so the header doesn't read as more of the title bar's
  // controls beside it (document-bar.md §5)
  const copy = document.createElement("button");
  copy.className = "icon";
  copy.title = "Copy";
  copy.append(strokeIcon(...COPY_ICON));
  let copied: number | undefined;
  copy.addEventListener("click", () => {
    api.copyReviewLoopCommand();
    copy.replaceChildren(strokeIcon(...COPIED_ICON));
    copy.title = "Copied";
    window.clearTimeout(copied);
    copied = window.setTimeout(() => {
      copy.replaceChildren(strokeIcon(...COPY_ICON));
      copy.title = "Copy";
    }, 2000);
    // Ready for ⌘V / Ctrl+V and Enter
    terminal.focus();
  });
  offer.append(command, copy);
  // The review loop's row: in the header at the bottom; on the right, where
  // the header is narrow, a row of its own under it, with the state in words
  const loopBar = document.createElement("div");
  loopBar.className = "loopBar";
  const loopState = document.createElement("span");
  loopState.className = "loopState";
  loopBar.append(loopState, loop, offer);
  const restart = document.createElement("button");
  restart.className = "icon";
  restart.append(strokeIcon(...RESTART_ICON));
  restart.setAttribute("aria-label", "Restart Agent Session");
  restart.title = "Restart Agent Session";
  restart.addEventListener("click", () => {
    terminal.reset();
    api.restart();
  });
  // Moves the panel to the other side: the side it would go to is on the icon
  const move = document.createElement("button");
  move.className = "icon";
  let moveTo: PanelPosition = "right";
  move.addEventListener("click", () => api.setPosition(moveTo));
  const hide = document.createElement("button");
  hide.className = "icon";
  hide.setAttribute("aria-label", "Hide Agent Panel");
  hide.title = "Hide Agent Panel";
  hide.addEventListener("click", () => api.hide());
  root.append(tabs, loopBar, restart, move, hide);

  // At the bottom, dragging the bar resizes the panel (on the right, its
  // left edge: see sash)
  root.addEventListener("pointerdown", (event) => {
    if (document.documentElement.dataset["position"] === "right") return;
    if (event.target !== root && event.target !== tabs && event.target !== title && event.target !== name) return;
    drag(root, event, (_width, height) => api.setHeight(height));
  });

  const setLoop = (state: LoopState, loopCommand: string | null) => {
    offer.hidden = loopCommand === null || state !== "off";
    command.textContent = loopCommand ?? "";
    copy.setAttribute("aria-label", `Copy ${loopCommand ?? ""}`);
    loop.hidden = state === "off";
    loop.dataset["state"] = state;
    loopState.textContent = LOOP_STATES[state];
    loop.title =
      state === "waiting" ? "Claude is waiting for the notes you send from Folio. Click to stop." : "Claude is working on your notes. Click to stop the loop.";
  };
  const setPlace = (position: PanelPosition, rightFits: boolean) => {
    document.documentElement.dataset["position"] = position;
    if (position === "right") root.after(loopBar);
    else tabs.after(loopBar);
    moveTo = position === "right" ? "bottom" : "right";
    move.replaceChildren(positionIcon(moveTo));
    hide.replaceChildren(strokeIcon(...HIDE_ICON[position]));
    // A window too narrow for the panel beside the documents keeps it at the bottom
    move.disabled = moveTo === "right" && !rightFits;
    const label = moveTo === "right" ? "Move Agent Panel to the Right" : "Move Agent Panel to the Bottom";
    move.setAttribute("aria-label", label);
    move.title = move.disabled ? "Widen the window to put the panel on the right" : label;
  };
  setPlace("bottom", true);
  const setInfo = (agent: string, where: string, narrowed: boolean) => {
    name.textContent = narrowed ? `${agent} · ` : `${agent} · ${where}`;
    folder.hidden = !narrowed;
    const label = document.createElement("span");
    label.className = "folderName";
    label.textContent = where;
    folder.replaceChildren(label, strokeIcon(...MENU_ICON));
    folder.setAttribute("aria-label", `Agent Folder: ${where}`);
    folder.title = `${agent} works in ${where}, and takes notes only from its documents there. Click to start it in the workspace or another folder.`;
  };
  const setMessagesNews = (news: boolean) => {
    messages.classList.toggle("news", news);
    messages.setAttribute("aria-label", news ? "Messages (new answers)" : "Messages");
  };
  return { root, setInfo, setLoop, setPlace, setMessagesNews };
}

interface SetupStrip {
  root: HTMLElement;
  update(setup: AgentSetup): void;
}

/**
 * The setup strip under the header (background-wait.md, "First run"): what's
 * left before a review loop, each step ticked when Folio finds it done in
 * Claude Code's files. It copies, never types: only the user's keys go in
 * the session. It goes once Claude Code runs and the plugin is installed,
 * and the header's offer of /folio:review-loop shows in its place.
 */
function setupStrip(api: AgentApi, terminal: Terminal, restartSession: () => void): SetupStrip {
  const root = document.createElement("section");
  root.className = "setup";
  root.setAttribute("aria-label", "Set Up Claude Code for Folio");
  root.hidden = true;
  const list = document.createElement("ol");
  root.append(list);

  const step = (name: string) => {
    const item = document.createElement("li");
    const tick = document.createElement("span");
    tick.className = "tick";
    tick.append(strokeIcon(...COPIED_ICON));
    const label = document.createElement("span");
    label.className = "name";
    label.textContent = name;
    const hint = document.createElement("span");
    hint.className = "hint";
    item.append(tick, label, hint);
    list.append(item);
    return { item, hint };
  };
  const copyButton = (label: string, what: "marketplace" | "install" | "rule") => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    let timer: number | undefined;
    button.addEventListener("click", () => {
      api.copySetup(what);
      button.textContent = "Copied";
      window.clearTimeout(timer);
      timer = window.setTimeout(() => (button.textContent = label), 2000);
      // Ready for ⌘V / Ctrl+V
      terminal.focus();
    });
    return button;
  };

  const claude = step("Claude Code");
  const plugin = step("Folio plugin");
  // One command per button: Claude Code runs only the first line of a paste
  const copyMarketplace = copyButton("Copy 1st Command", "marketplace");
  copyMarketplace.setAttribute("aria-label", "Copy Marketplace Command");
  copyMarketplace.title = "/plugin marketplace add crazzybot/folio";
  const copyInstall = copyButton("Copy 2nd Command", "install");
  copyInstall.setAttribute("aria-label", "Copy Install Command");
  copyInstall.title = "/plugin install folio@folio";
  const restart = document.createElement("button");
  restart.type = "button";
  restart.textContent = "Restart Session";
  restart.addEventListener("click", restartSession);
  plugin.item.append(copyMarketplace, copyInstall, restart);
  const wait = step("No prompt each round (optional)");
  const copyRule = copyButton("Copy Rule", "rule");
  copyRule.setAttribute("aria-label", "Copy Permission Rule");
  wait.item.append(copyRule);

  const update = (setup: AgentSetup) => {
    const open = !(setup.claude && setup.plugin && !setup.restart);
    root.hidden = !open;
    // The header's offer of /folio:review-loop waits for the plugin (agent.css)
    if (open) document.documentElement.dataset["setup"] = "open";
    else delete document.documentElement.dataset["setup"];
    claude.item.dataset["done"] = String(setup.claude);
    claude.hint.textContent = setup.claude ? "" : "Not running: see below";
    plugin.item.dataset["done"] = String(setup.plugin && !setup.restart);
    plugin.hint.textContent = setup.restart
      ? "Installed: restart the session to use it"
      : setup.plugin
        ? ""
        : "Paste each command here and press Enter, one at a time";
    copyMarketplace.hidden = setup.plugin;
    copyInstall.hidden = setup.plugin;
    restart.hidden = !setup.restart;
    wait.item.dataset["done"] = String(setup.waitAllowed);
    wait.hint.textContent = setup.waitAllowed ? "" : "Paste the rule in /permissions → Allow";
    copyRule.hidden = setup.waitAllowed;
  };
  return { root, update };
}

/**
 * Follows a drag of the panel's top or left edge from `event` until the
 * pointer is released, calling `onMove` with the panel's new size. In screen
 * coordinates: the view itself moves and resizes with the drag, so its own
 * coordinates would drift.
 */
function drag(target: HTMLElement, event: PointerEvent, onMove: (width: number, height: number) => void): void {
  const startX = event.screenX;
  const startY = event.screenY;
  const width = window.innerWidth;
  const height = window.innerHeight;
  target.setPointerCapture(event.pointerId);
  const move = (moved: PointerEvent) =>
    onMove(Math.round(width - (moved.screenX - startX)), Math.round(height - (moved.screenY - startY)));
  const up = () => {
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", up);
  };
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", up);
}

/** What the terminal says when the session ends: how to install the agent, when the shell couldn't find it. */
function exitMessage({ code, missing }: AgentExit): string {
  const dim = (text: string) => `\x1b[2m${text}\x1b[0m`;
  if (missing === null) return `\r\n${dim(`[The session ended (${code}). Press any key to start a new one.]`)}\r\n`;
  const lines =
    missing.installUrl === null
      ? [`Folio couldn't find ${missing.program}. Check that it's installed and on your shell's PATH.`]
      : [
          "Claude Code isn't installed, or your shell can't find claude.",
          `Install it (${missing.installUrl}), then start a new session.`,
        ];
  return `\r\n${lines.join("\r\n")}\r\n${dim("[Press any key to try again.]")}\r\n`;
}

function start(api: AgentApi): void {
  applyTheme(null);
  const terminal = new Terminal({
    fontFamily: getComputedStyle(document.documentElement).getPropertyValue("--font-mono"),
    fontSize: 13,
    cursorBlink: true,
    allowProposedApi: false,
    macOptionIsMeta: true,
    theme: terminalTheme(),
  });
  const bar = header(api, terminal);
  const strip = setupStrip(api, terminal, () => {
    terminal.reset();
    api.restart();
  });
  const host = document.createElement("div");
  host.className = "terminal";
  // On the right, the left edge resizes the panel
  const sash = document.createElement("div");
  sash.className = "sash";
  sash.setAttribute("aria-hidden", "true");
  sash.addEventListener("pointerdown", (event) => drag(sash, event, (width) => api.setWidth(width)));
  document.body.append(bar.root, strip.root, host, sash);

  const fit = new FitAddon();
  terminal.loadAddon(fit);
  // Links open in the browser: the main process turns window.open into that
  terminal.loadAddon(new WebLinksAddon((_event, uri) => window.open(uri)));
  terminal.open(host);
  fit.fit();

  let ended = false;
  terminal.onData((data) => {
    if (ended) {
      // Any key after the session ended starts a new one
      ended = false;
      terminal.reset();
      api.restart();
      return;
    }
    api.input(data);
  });
  terminal.onResize(({ cols, rows }) => api.resize(cols, rows));
  api.onData((data) => terminal.write(data));
  api.onExit((exit) => {
    ended = true;
    terminal.write(exitMessage(exit));
  });
  let loopCommand: string | null = null;
  let loopState: LoopState = "off";
  api.onInfo(({ title, folder, narrowed, reviewLoop }) => {
    bar.setInfo(title, folder, narrowed);
    loopCommand = reviewLoop;
    bar.setLoop(loopState, loopCommand);
  });
  api.onLoop((state) => {
    loopState = state;
    bar.setLoop(loopState, loopCommand);
  });
  api.onSetup((setup) => strip.update(setup));
  api.onFocus(() => terminal.focus());
  api.onPlace(({ position, rightFits }) => bar.setPlace(position, rightFits));
  api.onMessagesNews((news) => bar.setMessagesNews(news));

  new ResizeObserver(() => fit.fit()).observe(host);
  lightQuery.addEventListener("change", () => applyTheme(terminal));
  api.ready(terminal.cols, terminal.rows);
  terminal.focus();
}

if (window.agentApi !== undefined) start(window.agentApi);
