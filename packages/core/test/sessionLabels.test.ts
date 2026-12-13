import { describe, expect, it } from "vitest";
import type { AgentSession } from "../src/desktopState";
import { hostName, sessionLabels } from "../src/sessionLabels";

const session = (pid: number, more: Partial<AgentSession> = {}): AgentSession => ({
  pid,
  location: "",
  root: "/work",
  client: "Claude Code",
  state: "waiting",
  ...more,
});
const folder = (s: AgentSession) => (s.location === "" ? "this folder" : s.location);
const time = (iso: string) => iso.slice(11, 16);
const labels = (sessions: AgentSession[]) => [...sessionLabels(sessions, folder, time).values()];

describe("hostName", () => {
  it("names where an agent runs, from its environment", () => {
    expect(hostName("claude-vscode", "vscode")).toBe("VS Code");
    expect(hostName("cli", "iTerm.app")).toBe("iTerm");
    expect(hostName("cli", "Apple_Terminal")).toBe("Terminal");
    expect(hostName(undefined, "Hyper.app")).toBe("Hyper");
    expect(hostName("cli", undefined)).toBeNull();
    expect(hostName(undefined, "")).toBeNull();
  });
});

describe("sessionLabels", () => {
  it("names sessions by agent and folder, and leaves out a folder they all share", () => {
    expect(labels([session(1, { location: "api" }), session(2, { client: "Cursor" })])).toEqual(["Claude Code in api", "Cursor in this folder"]);
    expect(labels([session(1), session(2, { client: "Cursor" })])).toEqual(["Claude Code", "Cursor"]);
  });

  it("tells apart those that read the same: where they run, then since when, then the pid", () => {
    const panel = session(1, { panelSession: "p1", started: "2026-12-12T14:00:00Z" });
    const iterm = session(2, { host: "iTerm", started: "2026-12-12T14:02:00Z" });
    const iterm2 = session(3, { host: "iTerm", started: "2026-12-12T14:05:00Z" });
    expect(labels([panel, iterm])).toEqual(["Claude Code · agent panel", "Claude Code · iTerm"]);
    expect(labels([panel, iterm, iterm2])).toEqual(["Claude Code · agent panel", "Claude Code · iTerm, since 14:02", "Claude Code · iTerm, since 14:05"]);
    // From an older server: nothing but the pid tells them apart
    expect(labels([session(4), session(5)])).toEqual(["Claude Code · pid 4", "Claude Code · pid 5"]);
  });

  it("keeps the folder when the sessions are in different ones", () => {
    const api = (pid: number, host: string) => session(pid, { location: "api", host });
    expect(labels([api(1, "iTerm"), api(2, "VS Code"), session(3)])).toEqual([
      "Claude Code · iTerm in api",
      "Claude Code · VS Code in api",
      "Claude Code in this folder",
    ]);
  });
});
