import { describe, expect, it } from "vitest";
import { blockedLine, deletedLine, formatBytes, lastUsedLine, moveLine, removalLine, rowLine, stateLabel, storedSummary, unusedLine } from "./storedData";
import type { StoredRow } from "./types";

const NONE = { notes: 0, unresolved: 0, highlights: 0, bookmarks: 0, read: 0, messages: 0 };
const row = (over: Partial<StoredRow> = {}): StoredRow => ({
  id: "1",
  name: "app",
  folder: "~/app",
  state: "found",
  blocked: null,
  counts: NONE,
  bytes: 310_000,
  lastUsed: null,
  deleted: { documents: 0, counts: NONE },
  ...over,
});

describe("stored data's words", () => {
  it("shows sizes as the file manager does", () => {
    expect([0, 1, 999, 1000, 310_400, 999_600, 1_600_000, 25_000_000].map(formatBytes)).toEqual([
      "0 bytes", "1 byte", "999 bytes", "1 KB", "310 KB", "1 MB", "1.6 MB", "25 MB",
    ]);
  });

  it("sums up the section, without counting other documents as a folder", () => {
    const rows = [row(), row({ id: "other", name: null, folder: null })];
    expect(storedSummary({ rows, bytes: 1_600_000, unreadable: 0, longUnused: 0 })).toBe("1 folder · 1.6 MB");
    expect(unusedLine(2)).toBe("2 folders not found, last used over 90 days ago");
  });

  it("says what a row holds, leaving out what it doesn't", () => {
    expect(rowLine(row())).toBe("310 KB");
    expect(rowLine(row({ bytes: 0 }))).toBe("Only that it was opened in Folio");
    expect(rowLine(row({ counts: { ...NONE, notes: 3, unresolved: 1, read: 85, messages: 1 } }))).toBe(
      "3 notes (1 not resolved) · 85 documents read · 1 message · 310 KB",
    );
    expect(deletedLine(row())).toBeNull();
    expect(deletedLine(row({ deleted: { documents: 4, counts: { ...NONE, notes: 2 } } }))).toBe("4 deleted documents, 2 notes");
  });

  it("says where a folder is, and why it can't be removed", () => {
    expect(stateLabel(row())).toBeNull();
    expect(stateLabel(row({ state: "not-found" }))).toBe("Folder not found");
    expect(stateLabel(row({ state: "no-drive" }))).toBe("Drive not connected");
    expect(stateLabel(row({ blocked: { kind: "open" } }))).toBe("Open");
    expect(blockedLine(row({ blocked: { kind: "agent", client: "Claude Code" } }))).toBe("Claude Code is in a review loop here");
    expect(blockedLine(row())).toBeNull();
  });

  it("gives the year only when it isn't this one", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    expect(lastUsedLine(null, now)).toBeNull();
    expect(lastUsedLine("2026-09-02T12:00:00Z", now)).not.toMatch(/2026/);
    expect(lastUsedLine("2025-09-02T12:00:00Z", now)).toMatch(/2025/);
  });

  it("says where a folder's data went", () => {
    expect(moveLine({ status: "cancelled" })).toBeNull();
    expect(moveLine({ status: "moved", to: "new", kept: 0 })).toBe("Its notes, read history and messages are now with new");
    expect(moveLine({ status: "moved", to: "new", kept: 1 })).toMatch(/^Moved to new, except for 1 document or message:/);
  });

  it("says after a removal only what the user should know", () => {
    expect(removalLine({ status: "cancelled" })).toBeNull();
    expect(removalLine({ status: "removed", kept: 0 })).toBeNull();
    expect(removalLine({ status: "removed", kept: 2 })).toMatch(/^2 documents or messages were kept/);
    expect(removalLine({ status: "failed", message: "No" })).toBe("No");
  });
});
