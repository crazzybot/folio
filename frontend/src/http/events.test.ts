import { describe, expect, it } from "vitest";
import { parseEvents } from "./events";

describe("parseEvents", () => {
  it("reads complete events and leaves the rest for the next chunk", () => {
    const { events, rest } = parseEvents('retry: 2000\n\nevent: marks:changed\ndata: null\n\nevent: git:changed\ndata: {"rep');
    expect(events).toEqual([{ name: "marks:changed", data: null }]);
    expect(parseEvents(rest + 'os":[]}\n\n').events).toEqual([{ name: "git:changed", data: { repos: [] } }]);
  });

  it("skips comments (heartbeats) and malformed data", () => {
    expect(parseEvents(": ping\n\nevent: x\ndata: {bad\n\nevent: y\n\n").events).toEqual([{ name: "y", data: null }]);
  });
});
