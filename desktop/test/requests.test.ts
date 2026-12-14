import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { messagesFor } from "../../packages/core/src/agents";
import type { AgentSession, GitState } from "../../packages/core/src/desktopState";
import { realPath } from "../../packages/core/src/marks";
import { answerRequest, readRequests } from "../../packages/core/src/requests";
import { newsText, RequestTracker } from "../src/requests";
import type { MessageRequest, RequestNews } from "../src/requests";

const session = (pid: number): AgentSession => ({ pid, location: "", root: "/ws", client: "Claude Code", state: "waiting" });

function tracker(sessions: AgentSession[]) {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-requests-"));
  const workspace = mkdtempSync(path.join(os.tmpdir(), "folio-ws-"));
  const changes: MessageRequest[][] = [];
  const news: RequestNews[] = [];
  const t = new RequestTracker(dataDir, () => sessions, (r) => changes.push(r), (n) => news.push(n));
  t.setWorkspace(workspace);
  return { t, dataDir, workspace, changes, news };
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
}

describe("RequestTracker", () => {
  it("keeps a request and leaves its message, with the same id, for each live session", async () => {
    const { t, dataDir } = tracker([session(1), session(2)]);
    const sent = await t.send({ kind: "message", text: "Implement it", to: [session(1), session(2), session(3)] });
    expect(sent).toMatchObject({ text: "Implement it", state: "sent", to: [{ pid: 1 }, { pid: 2 }] });
    expect((await messagesFor(dataDir, 1)).map((m) => m.id)).toEqual([sent?.id]);
    expect((await messagesFor(dataDir, 2)).map((m) => m.id)).toEqual([sent?.id]);
    expect(await messagesFor(dataDir, 3)).toEqual([]);
  });

  it("sends nothing when none of the sessions is live", async () => {
    const { t, dataDir } = tracker([]);
    expect(await t.send({ kind: "message", text: "Hi", to: [session(1)] })).toBeNull();
    expect(await readRequests(dataDir, null)).toEqual([]);
  });

  it("tells about new answers, not those there when the workspace opened", async () => {
    const { t, dataDir, news } = tracker([session(1)]);
    const sent = await t.send({ kind: "message", text: "Implement it", to: [session(1)] });
    if (sent === null) throw new Error("Not sent");
    const reply = (id: string, extra = {}) => ({ id, author: { kind: "agent" as const, name: "Claude Code" }, text: "Done.", at: new Date().toISOString(), ...extra });
    await answerRequest(dataDir, sent.id, reply("r1"), true);
    await t.refresh();
    expect(news).toEqual([{ agents: ["Claude Code"], asks: false, count: 1 }]);
    expect(t.current()[0]).toMatchObject({ state: "answered", done: true });
    await answerRequest(dataDir, sent.id, reply("r2", { kind: "question" }), false);
    await t.refresh();
    expect(news[1]).toMatchObject({ asks: true });
    expect(newsText(news[1] as RequestNews).title).toBe("Claude Code asked a question");
    await t.seen([sent.id]);
    expect(t.current()[0]?.seen).toBeDefined();
  });

  it("deletes a conversation: its message and the replies", async () => {
    const { t } = tracker([session(1)]);
    const a = await t.send({ kind: "message", text: "A", to: [session(1)] });
    const reply = await t.send({ kind: "message", text: "A too", to: [session(1)], inReplyTo: a?.id });
    await t.send({ kind: "message", text: "B", to: [session(1)] });
    await t.remove([a?.id ?? "", reply?.id ?? "", "00000000-0000-4000-8000-000000000009"]);
    expect(t.current().map((r) => r.text)).toEqual(["B"]);
  });

  it("doesn't take a later session with the same process id for the one a message went to", async () => {
    const sessions = [session(1)];
    const { t, dataDir } = tracker(sessions);
    const sent = await t.send({ kind: "message", text: "A", to: sessions });
    await messagesFor(dataDir, 1, { take: true }); // out of the mailbox, unanswered
    await t.refresh();
    expect(t.current()[0]?.state).toBe("sent");
    sessions[0] = { ...session(1), started: new Date(Date.parse(sent?.at ?? "") + 1000).toISOString() };
    await t.refresh();
    expect(t.current()[0]?.state).toBe("not-taken");
  });

  it("attaches the first commit on the branch after Commit this round", async () => {
    const { t, workspace } = tracker([session(1)]);
    git(workspace, "init", "-q", "-b", "main");
    writeFileSync(path.join(workspace, "a.md"), "# A\n");
    git(workspace, "add", ".");
    git(workspace, "commit", "-q", "-m", "first");
    const head = git(workspace, "rev-parse", "HEAD");
    const root = realPath(workspace);
    const sent = await t.send({ kind: "commit", text: "Commit this round", to: [session(1)], round: { repository: root, branch: "main", head } });
    const state = (short: string): GitState => ({
      repositories: [{ location: "", root, branch: "main", head: short, base: null, baseChosen: false, mainCheckout: null, worktrees: [], changes: [] }],
    });
    // HEAD hasn't moved: nothing yet
    await t.checkCommits(state(head.slice(0, 7)));
    expect(t.current()[0]?.committed).toBeUndefined();

    writeFileSync(path.join(workspace, "a.md"), "# A\n\nMore.\n");
    git(workspace, "commit", "-q", "-am", "feat: the first run");
    const next = git(workspace, "rev-parse", "HEAD");
    await t.checkCommits(state(next.slice(0, 7)));
    expect(t.current().find((r) => r.id === sent?.id)?.committed).toMatchObject({ sha: next, subject: "feat: the first run" });

    // A later commit belongs to the next round
    git(workspace, "commit", "-q", "--allow-empty", "-m", "later");
    await t.checkCommits(state(git(workspace, "rev-parse", "--short", "HEAD")));
    expect(t.current()[0]?.committed?.sha).toBe(next);
  });
});
