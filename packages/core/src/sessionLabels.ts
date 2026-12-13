/**
 * sessionLabels.ts — Names for the agents in a review loop, for the menus
 * that list several: the one beside Send, the status bar's Live pill and End
 * Review Loop (docs/design/review-loop.md, Several sessions). One function
 * for the page and the main process, so a session reads the same in each.
 *
 * Without Node, so the frontend compiles it too.
 */

import type { AgentSession } from "./desktopState";

/**
 * Where an agent runs outside Folio's agent panel, from what its MCP server
 * found in its environment: "VS Code", "iTerm". Null when nothing says.
 * `entrypoint` is Claude Code's CLAUDE_CODE_ENTRYPOINT, `terminal` the
 * TERM_PROGRAM of the terminal it runs in.
 */
export function hostName(entrypoint: string | undefined, terminal: string | undefined): string | null {
  if (entrypoint === "claude-vscode") return "VS Code";
  if (terminal === undefined || terminal === "") return null;
  return TERMINALS[terminal] ?? terminal.replace(/\.app$/, "");
}

const TERMINALS: Readonly<Record<string, string>> = {
  Apple_Terminal: "Terminal",
  "iTerm.app": "iTerm",
  ghostty: "Ghostty",
  WarpTerminal: "Warp",
  vscode: "VS Code",
  Folio: "agent panel",
};

/** "14:02", in the user's own clock. */
function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/**
 * Each session's name in a menu, by pid: "Claude Code in api". Those that
 * read the same say what tells them apart, after the name, as a narrow menu
 * cuts the end: where it runs ("Claude Code · agent panel", "Claude Code ·
 * iTerm"), then when its loop started ("Claude Code · iTerm, since 14:02"),
 * then, with nothing else, its pid. The folder is left out when every
 * session is in the same one: it tells none of them apart.
 */
export function sessionLabels(
  sessions: readonly AgentSession[],
  folder: (s: AgentSession) => string,
  time: (iso: string) => string = clock,
): Map<number, string> {
  const showFolder = new Set(sessions.map(folder)).size > 1;
  const host = (s: AgentSession) => (s.panelSession !== undefined ? "agent panel" : (s.host ?? ""));
  const since = (s: AgentSession) => (s.started === undefined ? "" : `since ${time(s.started)}`);
  // Each step tells apart those the steps before left alike
  const steps = [host, since, (s: AgentSession) => `pid ${s.pid}`];
  return new Map(
    sessions.map((s) => {
      let alike = sessions.filter((o) => o.client === s.client && folder(o) === folder(s));
      const details: string[] = [];
      for (const step of steps) {
        if (alike.length < 2) break;
        const mine = step(s);
        if (mine === "") continue;
        details.push(mine);
        alike = alike.filter((o) => step(o) === mine);
      }
      return [s.pid, `${s.client}${details.length > 0 ? ` · ${details.join(", ")}` : ""}${showFolder ? ` in ${folder(s)}` : ""}`];
    }),
  );
}
