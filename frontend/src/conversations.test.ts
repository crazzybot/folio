import { describe, expect, it } from "vitest";
import { dayOf, findIn, firstShown, hiddenText, isAboutDocument, lineOf, nextFolds, searchable } from "./conversations";
import { chatItems } from "./requests";
import type { ChatItem } from "./requests";
import type { AgentSession, MessageRequest } from "./types";

const answer = (text: string, at: string, extra: Record<string, unknown> = {}) => ({
  id: `a-${at}`,
  author: { kind: "agent" as const, name: "Claude Code" },
  text,
  at,
  ...extra,
});

function request(id: string, at: string, extra: Partial<MessageRequest> = {}): MessageRequest {
  return { id, at, kind: "message", text: "Implement it", workspace: "/ws", to: [{ pid: 1, client: "Claude Code" }], state: "sent", answers: [], done: false, ...extra };
}

/** A request answered and seen. */
const done = (id: string, at: string, extra: Partial<MessageRequest> = {}) =>
  request(id, at, { state: "answered", done: true, answers: [answer("Done.", at)], seen: "2027-01-01T00:00:00Z", ...extra });

const live: AgentSession = { pid: 1, location: "", root: "/ws", client: "Claude Code", state: "waiting" };
const open = (folds: ReadonlyMap<string, boolean>) => [...folds].filter(([, o]) => o).map(([id]) => id);

describe("nextFolds", () => {
  const a = done("a", "2026-12-11T10:00:00Z");
  const b = done("b", "2026-12-11T11:00:00Z");
  const c = done("c", "2026-12-11T12:00:00Z");
  const next = (requests: MessageRequest[], folds: ReadonlyMap<string, boolean> = new Map(), sessions = [live]) => nextFolds(folds, chatItems(requests), sessions);

  it("opens the last conversation, and those with news or waiting on a live session", () => {
    expect(open(next([a, b, c]))).toEqual(["c"]);
    expect(open(next([{ ...a, seen: "2026-12-11T09:00:00Z" }, b, c]))).toEqual(["a", "c"]);
    const asks = { ...b, state: "question" as const };
    expect(open(next([a, asks, c]))).toEqual(["b", "c"]);
    expect(open(next([a, { ...b, state: "taken" }, c]))).toEqual(["b", "c"]);
    // Nobody waits for the answer any more
    expect(open(next([a, asks, c], new Map(), []))).toEqual(["c"]);
  });

  it("keeps what's open as others come, and what the user collapsed until it has news", () => {
    const before = next([a, b]);
    expect(open(next([a, b, c], before))).toEqual(["b", "c"]);
    const collapsed = new Map([["b", false]]);
    expect(next([a, b], collapsed)).toBe(collapsed);
    expect(open(next([a, { ...b, seen: "2026-12-11T10:30:00Z" }], collapsed))).toEqual(["b"]);
  });
});

describe("lineOf", () => {
  const line = (...requests: MessageRequest[]) => lineOf(chatItems(requests)[0] as ChatItem, []);

  it("has the first words, how it ended, and the number of messages once the user replied", () => {
    expect(line(done("a", "2026-12-11T10:00:00Z", { text: "\nCreate a PR\nand merge it" }))).toEqual({ title: "Create a PR", committed: false, count: null, state: "Done" });
    expect(line(done("a", "2026-12-11T10:00:00Z"), request("b", "2026-12-11T10:05:00Z", { inReplyTo: "a" }))).toMatchObject({ count: 3, state: "Sent" });
    expect(line(request("a", "2026-12-11T10:00:00Z", { state: "question" })).state).toBe("Claude Code asks");
    expect(line(request("a", "2026-12-11T10:00:00Z", { state: "taken" })).state).toBe("Claude Code stopped before it answered");
  });

  it("shows a commit request as its commit, never its instructions", () => {
    const commit = request("a", "2026-12-11T10:00:00Z", { kind: "commit", text: "Commit the changes…", round: { repository: "/ws", branch: "feat/x", head: null } });
    expect(line(commit)).toMatchObject({ title: "Commit this round on feat/x", state: "Sent" });
    expect(line({ ...commit, committed: { sha: "abc1234def", subject: "feat: x", at: "2026-12-11T10:01:00Z" } })).toEqual({
      title: "Committed abc1234: feat: x",
      committed: true,
      count: null,
      state: null,
    });
  });
});

describe("dayOf", () => {
  it("says today and yesterday, then the date, with another year's", () => {
    const now = new Date(2027, 0, 1, 9);
    const at = (...parts: [number, number, number, number]) => new Date(...parts).toISOString();
    expect(dayOf(at(2027, 0, 1, 1), now)).toBe("Today");
    expect(dayOf(at(2026, 11, 31, 23), now)).toBe("Yesterday");
    expect(dayOf(at(2026, 11, 30, 12), now)).toContain("2026");
    expect(dayOf(at(2027, 0, 1, 12), new Date(2027, 2, 1))).not.toContain("2027");
  });
});

describe("the filter on a document", () => {
  const doc = { path: "/ws/docs/x.md", location: "docs/x.md" };
  const about = (...requests: MessageRequest[]) => isAboutDocument(chatItems(requests)[0] as ChatItem, doc);

  it("takes conversations about it or with notes on it, not a folder's or a commit", () => {
    const at = "2026-12-11T10:00:00Z";
    expect(about(request("a", at, { about: { kind: "document", path: "/ws/docs/x.md" } }))).toBe(true);
    expect(about(request("a", at, { notes: { count: 2, documents: ["docs/y.md", "docs/x.md"] } }))).toBe(true);
    expect(about(request("a", at, { about: { kind: "document", path: "/ws/docs/y.md" } }))).toBe(false);
    expect(about(request("a", at, { about: { kind: "folder", path: "/ws/docs/" } }))).toBe(false);
    expect(about(request("a", at, { kind: "commit" }))).toBe(false);
  });

  it("says what it hides that needs the user", () => {
    const seen = done("a", "2026-12-11T10:00:00Z");
    const fresh = { ...seen, seen: "2026-12-11T09:00:00Z" };
    const asks = { ...seen, state: "question" as const };
    expect(hiddenText(chatItems([seen]), [live])).toBeNull();
    expect(hiddenText(chatItems([fresh]), [live])).toBe("1 new answer in other conversations");
    expect(hiddenText(chatItems([fresh, { ...fresh, id: "b" }]), [live])).toBe("2 new answers in other conversations");
    expect(hiddenText(chatItems([asks]), [live])).toBe("1 question in other conversations");
    expect(hiddenText(chatItems([asks]), [])).toBeNull();
  });
});

describe("findIn", () => {
  const item = chatItems([
    done("a", "2026-12-11T10:00:00Z", {
      text: "Why does the Scanner skip dist?",
      about: { kind: "document", path: "/ws/docs/scanning.md" },
      answers: [answer(`${"Because ".repeat(10)}the watcher\nskips it too.${" More.".repeat(40)}`, "2026-12-11T10:01:00Z")],
    }),
  ])[0] as ChatItem;
  const find = (query: string) => findIn(searchable(item), query);

  const hits = (found: ReturnType<typeof findIn>) => found?.parts.filter((p) => p.hit).map((p) => p.text);
  const textOf = (found: ReturnType<typeof findIn>) => found?.parts.map((p) => p.text).join("") ?? "";

  it("finds every word, in any order and case, and gives the passage and its bubble", () => {
    expect(find("scanner")).toEqual({
      parts: [
        { text: "Why does the ", hit: false },
        { text: "Scanner", hit: true },
        { text: " skip dist?", hit: false },
      ],
      entry: null,
    });
    const found = find("WATCHER scanner skips");
    expect(found?.entry).toBe("a:a-2026-12-11T10:01:00Z");
    expect(hits(found)).toEqual(["watcher", "skips"]);
    expect(textOf(found)).toMatch(/^….*the watcher skips it too\..*…$/);
    expect(hits(find("scanning.md"))).toEqual(["scanning.md"]);
    expect(find("scanner postgres")).toBeNull();
    expect(find("  ")).toBeNull();
  });

  it("shows the words where they stand together, else where they're closest", () => {
    const far = " and so on".repeat(20);
    const said = (text: string, reply = "Done.") =>
      searchable(chatItems([done("a", "2026-12-11T10:00:00Z", { text, answers: [answer(reply, "2026-12-11T10:01:00Z")] })])[0] as ChatItem);
    // Later in the same message, over a line break
    const later = findIn(said(`Messages are long, the panel is not.${far} The Messages\npanel is`), "messages panel");
    expect(hits(later)).toEqual(["Messages panel"]);
    // In the answer, though the message has both words too
    expect(findIn(said(`The panel has messages`, "The messages panel"), "messages panel")).toMatchObject({ entry: "a:a-2026-12-11T10:01:00Z" });
    // Never side by side: the place that has both
    expect(hits(findIn(said(`Messages are long.${far} The panel of **Messages** is`), "messages panel"))).toEqual(["panel", "Messages"]);
    // What's typed is text, not a pattern
    expect(hits(findIn(said("Is it (a|b)? Yes"), "(a|b)?"))).toEqual(["(a|b)?"]);
  });

  it("looks in a commit's subject and id, not in the request's instructions", () => {
    const commit = chatItems([
      request("a", "2026-12-11T10:00:00Z", { kind: "commit", text: "Run the checks first", committed: { sha: "abc1234def", subject: "feat: the first run", at: "2026-12-11T10:01:00Z" } }),
    ])[0] as ChatItem;
    expect(findIn(searchable(commit), "abc1234")).toMatchObject({ entry: "c:abc1234def" });
    expect(findIn(searchable(commit), "first run")).not.toBeNull();
    expect(findIn(searchable(commit), "checks")).toBeNull();
  });
});

describe("firstShown", () => {
  it("starts at the latest ones asked for, or earlier for one that has to show", () => {
    const items = chatItems(Array.from({ length: 10 }, (_, i) => done(`r${i}`, `2026-12-11T1${i}:00:00Z`)));
    expect(firstShown(items, 50, () => false)).toBe(0);
    expect(firstShown(items, 3, () => false)).toBe(7);
    expect(firstShown(items, 3, (i) => i.request.id === "r2")).toBe(2);
    expect(firstShown(items, 3, (i) => i.request.id === "r9")).toBe(7);
  });
});
