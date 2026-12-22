import { describe, expect, it } from "vitest";
import { parseEvents } from "../src/appWorkspace";

describe("the app's workspace events", () => {
  it("reads whole events and keeps the rest for the next chunk", () => {
    const { events, rest } = parseEvents('event: agents:changed\ndata: [{"pid":4}]\n\nevent: marks:changed\ndata: \n\nevent: git:ch');
    expect(events).toEqual([
      { name: "agents:changed", data: [{ pid: 4 }] },
      { name: "marks:changed", data: null },
    ]);
    expect(rest).toBe("event: git:ch");
  });

  it("skips comments and malformed data", () => {
    expect(parseEvents(": ping\n\nevent: x\ndata: {nope\n\n").events).toEqual([]);
  });
});
