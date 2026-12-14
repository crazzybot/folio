import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReadingPosition } from "./readingPosition";

// The desktop app's view state, as storage.ts reads it
const values = new Map<string, string>();
const api = {
  workspacePath: "/work/a" as string | null,
  viewState: { get: (key: string) => values.get(key) ?? null, set: (key: string, value: string) => values.set(key, value) },
};
vi.stubGlobal("window", { markdownApi: api });
const { MAX_RECENT, loadRecent, parseRecent, saveRecent, withLeft, withRemoved, withViewed } = await import("./recentDocuments");

const at = (offset: number): ReadingPosition => ({ atTop: false, offset, context: "text", fromMiddle: -12 });
const NOON = new Date("2026-12-13T12:00:00Z");
const ONE = new Date("2026-12-13T13:00:00Z");
const ids = (list: readonly { docId: string }[]) => list.map((d) => d.docId);

beforeEach(() => {
  values.clear();
  api.workspacePath = "/work/a";
});

describe("the recent list", () => {
  it("puts the document read last at the top, keeping where it was left", () => {
    let list = withViewed([], "a");
    list = withViewed(list, "b");
    list = withLeft(list, "a", at(40), "Design");
    list = withViewed(list, "a", NOON);
    expect(ids(list)).toEqual(["a", "b"]);
    expect(list[0]).toEqual({ docId: "a", position: at(40), section: "Design", readAt: NOON.toISOString() });
  });

  it("keeps where a document was left without moving it", () => {
    const list = withLeft(withViewed(withViewed([], "a"), "b"), "a", at(10), null);
    expect(ids(list)).toEqual(["b", "a"]);
    expect(list[1]?.position).toEqual(at(10));
  });

  it("was read until it's left, unless it was only clicked through", () => {
    const list = withViewed(withViewed([], "a", NOON), "b", NOON);
    expect(withLeft(list, "b", at(10), null, ONE)[0]?.readAt).toBe(ONE.toISOString());
    expect(withLeft(list, "a", at(10), null, ONE)[1]?.readAt).toBe(NOON.toISOString());
  });

  it("leaves out documents left before they were read", () => {
    expect(withLeft(withViewed([], "a", NOON), "b", at(10), null)).toEqual([{ docId: "a", position: null, section: null, readAt: NOON.toISOString() }]);
  });

  it("keeps one more than the menu lists, as the shown document isn't listed", () => {
    let list = withViewed([], "first");
    for (let i = 0; i < MAX_RECENT + 3; i++) list = withViewed(list, `doc-${i}`);
    expect(list).toHaveLength(MAX_RECENT + 1);
    expect(ids(list)).not.toContain("first");
  });

  it("removes a document", () => {
    expect(ids(withRemoved(withViewed(withViewed([], "a"), "b"), "a"))).toEqual(["b"]);
  });
});

describe("storage", () => {
  it("keeps a list per workspace", () => {
    saveRecent([{ docId: "a", position: at(5), section: "Intro", readAt: NOON.toISOString() }]);
    api.workspacePath = "/work/b";
    expect(loadRecent()).toEqual([]);
    saveRecent([{ docId: "b", position: null, section: null, readAt: null }]);
    api.workspacePath = "/work/a";
    expect(loadRecent()).toEqual([{ docId: "a", position: at(5), section: "Intro", readAt: NOON.toISOString() }]);
  });

  it("keeps the most recently used workspaces", () => {
    for (let i = 0; i < 12; i++) {
      api.workspacePath = `/work/${i}`;
      saveRecent([{ docId: `${i}`, position: null, section: null, readAt: null }]);
    }
    api.workspacePath = "/work/1";
    expect(loadRecent()).toEqual([]);
    api.workspacePath = "/work/2";
    expect(ids(loadRecent())).toEqual(["2"]);
  });

  it("shortens long section headings", () => {
    saveRecent([{ docId: "a", position: null, section: "x".repeat(500), readAt: null }]);
    expect(loadRecent()[0]?.section).toHaveLength(120);
  });

  it("drops what's malformed", () => {
    values.set("folio.recentDocuments", "not json");
    expect(loadRecent()).toEqual([]);
    expect(parseRecent({ docId: "a" })).toEqual([]);
    expect(
      parseRecent([null, { docId: "" }, { docId: "a", position: { offset: "1" }, section: 3, readAt: "yesterday" }, { docId: "b", position: at(1), section: "S" }]),
    ).toEqual([
      { docId: "a", position: null, section: null, readAt: null },
      { docId: "b", position: at(1), section: "S", readAt: null },
    ]);
  });
});
