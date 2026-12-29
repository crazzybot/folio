import { describe, expect, it } from "vitest";
import {
  aboutText,
  chatItems,
  commitRequestText,
  defaultRecipient,
  defaultReply,
  documentRequest,
  lastCommitRequest,
  newsLine,
  recentSessions,
  requestProgress,
  stateText,
} from "./requests";
import type { AgentSession, MessageRequest, Round } from "./types";

function request(id: string, at: string, extra: Partial<MessageRequest> = {}): MessageRequest {
  return {
    id,
    at,
    kind: "message",
    text: "Implement it",
    workspace: "/ws",
    to: [{ pid: 1, client: "Claude Code" }],
    state: "sent",
    answers: [],
    done: false,
    ...extra,
  };
}

const answer = (text: string, at: string, extra: Record<string, unknown> = {}) => ({
  id: `a-${at}`,
  author: { kind: "agent" as const, name: "Claude Code" },
  text,
  at,
  ...extra,
});

const session = (pid: number, started?: string): AgentSession => ({
  pid,
  location: "",
  root: "/ws",
  client: "Claude Code",
  state: "waiting",
  ...(started === undefined ? {} : { started }),
});

describe("chatItems", () => {
  it("puts the user's answer to a question under the request, with what came back, in time order", () => {
    const asked = request("a", "2026-12-11T10:00:00Z", {
      kind: "commit",
      state: "question",
      answers: [answer("The tests fail. Commit anyway?", "2026-12-11T10:01:00Z", { options: ["Commit", "Don't"] })],
    });
    const reply = request("b", "2026-12-11T10:02:00Z", {
      text: "Commit",
      inReplyTo: "a",
      state: "answered",
      answers: [answer("Committed.", "2026-12-11T10:03:00Z")],
      committed: { sha: "abc1234def", subject: "feat: x", at: "2026-12-11T10:02:30Z" },
    });
    const other = request("c", "2026-12-11T10:05:00Z", { text: "Next" });
    const items = chatItems([other, reply, asked]);
    expect(items.map((i) => i.request.id)).toEqual(["a", "c"]);
    expect(items[0]?.thread.map((e) => e.kind)).toEqual(["answer", "user", "commit", "answer"]);
    expect(items[0]?.latest.id).toBe("b");
  });

  it("puts the conversation with the latest activity last, whenever it started", () => {
    const first = request("a", "2026-12-11T10:00:00Z");
    const second = request("b", "2026-12-11T10:05:00Z");
    const ids = (requests: MessageRequest[]) => chatItems(requests).map((i) => i.request.id);
    expect(ids([first, second])).toEqual(["a", "b"]);
    expect(ids([{ ...first, answers: [answer("Done.", "2026-12-11T10:06:00Z")] }, second])).toEqual(["b", "a"]);
    expect(ids([first, second, request("c", "2026-12-12T10:00:00Z", { inReplyTo: "a" })])).toEqual(["b", "a"]);
  });

  it("starts an item with a follow-up whose request was removed", () => {
    expect(chatItems([request("b", "2026-12-11T10:00:00Z", { inReplyTo: "gone" })]).map((i) => i.request.id)).toEqual(["b"]);
  });
});

describe("words", () => {
  const session = (state: AgentSession["state"], pid = 1): AgentSession => ({ pid, location: "", root: "/ws", client: "Claude Code", state });

  it("says each state", () => {
    expect(stateText(request("a", "t"), [])).toBe("Sent");
    expect(stateText(request("a", "t", { state: "answered", done: true }), [])).toBe("Done");
    expect(stateText(request("a", "t", { state: "question" }), [])).toBe("Claude Code asks");
    expect(stateText(request("a", "t", { state: "not-taken" }), [])).toMatch(/^Not taken/);
  });

  it("says what the agent does on a message it took, or that it stopped", () => {
    const taken = request("a", "2026-12-11T10:00:00Z", { state: "taken", takenBy: "Codex" });
    expect(stateText(taken, [session("working")])).toBe("Codex is working on it");
    const said = { ...taken, progress: { text: "Running the tests", at: "2026-12-11T10:01:00Z" } };
    expect(stateText(said, [session("working")], () => "1 min ago")).toBe("Running the tests · 1 min ago");
    // Back to waiting, gone, or another session working: its last line says nothing now
    for (const sessions of [[session("waiting")], [], [session("working", 2)]]) {
      expect(stateText(said, sessions)).toBe("Codex stopped before it answered");
      expect(requestProgress(said, sessions)).toEqual({ stage: "stopped", agent: "Codex" });
    }
  });

  it("has progress only until the answer", () => {
    expect(requestProgress(request("a", "t"), [])?.stage).toBe("queued");
    for (const state of ["answered", "question", "not-taken"] as const) expect(requestProgress(request("a", "t", { state }), [session("working")])).toBeNull();
  });

  it("says what a request is about", () => {
    expect(aboutText(request("a", "t", { notes: { count: 4, documents: ["docs/x.md"] } }))).toBe("4 notes on x.md");
    expect(aboutText(request("a", "t", { notes: { count: 1, documents: ["a.md", "b.md"] } }))).toBe("1 note on 2 documents");
    expect(aboutText(request("a", "t", { kind: "commit", round: { repository: "/ws", branch: "feat/x", head: null } }))).toBe(
      "Commit this round on feat/x",
    );
    expect(aboutText(request("a", "t", { about: { kind: "document", path: "/ws/docs/x.md" } }))).toBe("About x.md");
    expect(aboutText(request("a", "t"))).toBeNull();
  });

  it("says what's new once, a commit as a commit", () => {
    expect(newsLine([request("a", "t")])).toBeNull();
    const answered = request("a", "2026-12-11T10:00:00Z", { state: "answered", answers: [answer("Done.", "2026-12-11T10:01:00Z")] });
    expect(newsLine([answered])).toBe("Claude Code answered your message");
    expect(newsLine([{ ...answered, seen: "2026-12-11T10:02:00Z" }])).toBeNull();
    expect(newsLine([answered, { ...answered, id: "b" }])).toBe("Claude Code answered 2 messages");
    const committed = { ...answered, committed: { sha: "abc1234def", subject: "feat: x", at: "2026-12-11T10:00:30Z" } };
    expect(newsLine([committed])).toBe("Claude Code committed abc1234");
    expect(newsLine([answered, { ...answered, id: "b", state: "question" }])).toBe("Claude Code asked a question");
  });
});

describe("defaultReply", () => {
  const answered = (id: string, at: string, extra: Partial<MessageRequest> = {}) =>
    request(id, at, { state: "answered", answers: [answer("Done.", at.replace(":00Z", ":30Z"))], ...extra });
  const reply = (requests: MessageRequest[], shown: string | null = null, live = [session(1)]) =>
    defaultReply(chatItems(requests), live, shown)?.id ?? null;

  it("answers the thread at the foot when the agent had the last word, by its latest request", () => {
    const first = answered("a", "2026-12-11T10:00:00Z");
    expect(reply([first, answered("b", "2026-12-11T10:05:00Z")])).toBe("b");
    expect(reply([first, answered("c", "2026-12-11T10:05:00Z", { inReplyTo: "a" })])).toBe("c");
  });

  it("starts a new message while the agent hasn't answered, or with nobody to answer", () => {
    const first = answered("a", "2026-12-11T10:00:00Z");
    expect(reply([])).toBeNull();
    expect(reply([first, request("b", "2026-12-11T10:05:00Z")])).toBeNull();
    expect(reply([first, request("b", "2026-12-11T10:05:00Z", { inReplyTo: "a" })])).toBeNull();
    expect(reply([first], null, [session(2)])).toBeNull();
    // A later session with the same process id knows nothing of it
    expect(reply([first], null, [session(1, "2026-12-12T09:00:00Z")])).toBeNull();
  });

  it("answers the thread a card opened the panel on, before the one at the foot", () => {
    expect(reply([answered("a", "2026-12-11T10:00:00Z"), answered("b", "2026-12-11T10:05:00Z")], "a")).toBe("a");
    const followed = [answered("a", "2026-12-11T10:00:00Z"), answered("c", "2026-12-11T10:02:00Z", { inReplyTo: "a" }), answered("b", "2026-12-11T10:05:00Z")];
    expect(reply(followed, "c")).toBe("c");
  });
});

describe("where a request shows", () => {
  it("finds the latest request about a document, and the last commit request of a repository", () => {
    const one = request("a", "2026-12-11T10:00:00Z", { about: { kind: "document", path: "/ws/docs/x.md" } });
    const two = request("b", "2026-12-11T11:00:00Z", { about: { kind: "document", path: "/ws/docs/x.md" } });
    expect(documentRequest([two, one], "/ws/docs/x.md")?.id).toBe("b");
    expect(documentRequest([two, one], "/other/docs/x.md")).toBeNull();

    const commit = request("c", "2026-12-11T12:00:00Z", { kind: "commit", round: { repository: "/ws", branch: "main", head: null } });
    expect(lastCommitRequest([one, commit], "/ws/")?.id).toBe("c");
    expect(commitRequestText(commit, [])).toBe("Asked Claude Code to commit · Sent");
    expect(commitRequestText({ ...commit, committed: { sha: "abc1234def", subject: "feat: x", at: "t" } }, [])).toBe(
      "Asked Claude Code to commit · Committed abc1234: feat: x",
    );
  });

  it("sends to the last request's session while it's live, else the first live one", () => {
    const sent = request("a", "2026-12-11T10:00:00Z", { to: [{ pid: 2, client: "Claude Code" }] });
    expect(defaultRecipient([sent], [session(1), session(2)])?.pid).toBe(2);
    expect(defaultRecipient([sent], [session(1)])?.pid).toBe(1);
    expect(defaultRecipient([sent], [])).toBeNull();
  });

  it("lists the sessions messages and notes went to, latest first", () => {
    const round = (at: string, to?: number): Round => ({ id: at, at, via: "send", sha1: "", notes: [], ...(to === undefined ? {} : { to }) });
    const message = request("a", "2026-11-14T10:00:00.500Z", { to: [{ pid: 1, client: "Claude Code" }] });
    expect(recentSessions([message], [round("2026-11-14T09:00:00Z", 3), round("2026-11-14T11:00:00Z", 2), round("2026-11-14T12:00:00Z")])).toEqual([2, 1, 3]);
  });
});
