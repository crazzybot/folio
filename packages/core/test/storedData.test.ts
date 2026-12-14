import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { MarksStore, recordId } from "../src/marks";
import { ReadsStore } from "../src/reads";
import { writeRequest } from "../src/requests";
import { driveOf, scanStoredData, storedDataView } from "../src/storedData";
import type { ScannedRow, StoredContext } from "../src/storedData";

const QUOTE = { quote: { exact: "A", prefix: "", suffix: "" }, position: { start: 0, end: 1 }, color: "yellow" };
const sha1 = (text: string) => createHash("sha1").update(text).digest("hex");

let root: string;
let dataDir: string;
let marks: MarksStore;
let reads: ReadsStore;

/** Write a document under the test's folder. */
function write(location: string, text = `# ${location}\n`): string {
  const file = path.join(root, location);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}
const docs = (...locations: string[]) => locations.map((location) => ({ id: location, location }));
const open = (folder: string, ...locations: string[]) => reads.list(path.join(root, folder), docs(...locations));
const scan = (context: Partial<StoredContext> = {}) =>
  scanStoredData(dataDir, { open: null, agents: [], onOtherBranches: () => Promise.resolve(new Map()), home: root, ...context });
const named = (rows: readonly ScannedRow[], name: string | null): ScannedRow => {
  const row = rows.find((r) => r.name === name);
  if (row === undefined) throw new Error(`No row ${String(name)}`);
  return row;
};

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "folio-stored-")));
  dataDir = path.join(root, ".folio");
  marks = new MarksStore(dataDir);
  reads = new ReadsStore(dataDir);
});

describe("scanStoredData", () => {
  it("is empty without a data folder", async () => {
    expect(await scan()).toEqual({ rows: [], bytes: 0, unreadable: 0, longUnused: 0 });
  });

  it("counts a folder's notes, highlights, bookmarks, reads and messages", async () => {
    const a = write("app/a.md");
    write("app/b.md");
    await open("app", "a.md", "b.md");
    const note = await marks.addHighlight(a, { ...QUOTE, note: "Check" });
    await marks.addHighlight(a, { ...QUOTE, note: "Done" });
    await marks.updateHighlight(a, note.id, { state: "resolved" });
    await marks.addHighlight(a, QUOTE);
    await marks.addBookmark(a, { heading: null });
    await marks.setNote(a, { text: "Overall", requestedStatus: null });
    await writeRequest(dataDir, { id: "0a1b2c3d", at: "2026-12-01T10:00:00Z", kind: "message", text: "Hi", workspace: path.join(root, "app"), to: [] });
    const { rows } = await scan();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "app",
      folder: "~/app",
      state: "found",
      blocked: null,
      counts: { notes: 3, unresolved: 2, highlights: 1, bookmarks: 1, read: 2, messages: 1 },
    });
  });

  it("puts each document in the innermost folder, and the rest in other documents", async () => {
    write("notes/a.md");
    write("notes/guides/b.md");
    await open("notes", "a.md", "guides/b.md");
    await open("notes/guides", "b.md");
    await marks.addHighlight(write("elsewhere/c.md"), { ...QUOTE, note: "Agent's" });
    const { rows } = await scan();
    expect(named(rows, "notes").items.map((i) => path.basename(i.path ?? ""))).toEqual(["a.md"]);
    expect(named(rows, "guides").items.map((i) => path.basename(i.path ?? ""))).toEqual(["b.md"]);
    expect(named(rows, null)).toMatchObject({ folder: null, counts: { notes: 1 } });
    expect(rows.at(-1)?.name).toBeNull();
  });

  it("says a folder isn't found, and calls none of its documents deleted", async () => {
    write("old/a.md");
    await open("old", "a.md");
    rmSync(path.join(root, "old"), { recursive: true });
    const row = named((await scan()).rows, "old");
    expect(row).toMatchObject({ state: "not-found", counts: { read: 1 }, deleted: { documents: 0 } });
  });

  it("finds deleted documents, but not those on another branch or when git can't say", async () => {
    for (const name of ["a.md", "gone.md", "branch.md"]) write(`app/${name}`);
    await open("app", "a.md", "gone.md", "branch.md");
    await marks.addHighlight(path.join(root, "app/gone.md"), { ...QUOTE, note: "Still mine" });
    rmSync(path.join(root, "app/gone.md"));
    rmSync(path.join(root, "app/branch.md"));
    const branch = path.join(root, "app/branch.md");
    const row = named((await scan({ onOtherBranches: () => Promise.resolve(new Map([[branch, "feat/x"]])) })).rows, "app");
    expect(row.deleted).toMatchObject({ documents: 1, counts: { notes: 1, read: 1 } });
    expect(row.deletedWithNotes).toEqual(["gone.md"]);
    const unsure = await scan({ onOtherBranches: () => Promise.reject(new Error("git failed")) });
    expect(named(unsure.rows, "app").deleted.documents).toBe(0);
  });

  it("counts a file it has no permission to look at as there", async () => {
    if (process.platform === "win32" || process.getuid?.() === 0) return;
    const { chmodSync } = await import("node:fs");
    write("app/private/a.md");
    await open("app", "private/a.md");
    chmodSync(path.join(root, "app/private"), 0);
    try {
      expect(named((await scan()).rows, "app").deleted.documents).toBe(0);
    } finally {
      chmodSync(path.join(root, "app/private"), 0o700);
    }
  });

  it("blocks the open folder, those inside it, and those an agent works on", async () => {
    for (const folder of ["app", "app/docs", "other", "free"]) {
      write(`${folder}/a.md`);
      await open(folder, "a.md");
    }
    const { rows } = await scan({ open: path.join(root, "app"), agents: [{ root: path.join(root, "other"), client: "Claude Code" }] });
    expect(rows.map((r) => [r.name, r.blocked])).toEqual([
      ["app", { kind: "open" }],
      ["docs", { kind: "inside-open" }],
      ["free", null],
      ["other", { kind: "agent", client: "Claude Code" }],
    ]);
  });

  it("gives a snapshot's size to the only folder that uses it", async () => {
    write("one/a.md", "shared\n");
    write("two/a.md", "shared\n");
    write("two/b.md", "only here\n");
    await open("one", "a.md");
    await open("two", "a.md", "b.md");
    const { rows } = await scan();
    const size = (text: string) => readFileSync(path.join(dataDir, "snapshots", `${sha1(text)}.md.gz`)).length;
    const own = (name: string) => named(rows, name).bytes - named(rows, name).items.reduce((n, i) => n + i.bytes, 0);
    expect([own("one"), own("two")]).toEqual([0, size("only here\n")]);
  });

  it("counts damaged and newer files, and never takes them", async () => {
    const file = write("app/a.md");
    await open("app", "a.md");
    mkdirSync(marks.folder, { recursive: true });
    writeFileSync(path.join(marks.folder, `${recordId(file)}.json`), "{ half");
    writeFileSync(path.join(marks.folder, `${"a".repeat(40)}.json`), JSON.stringify({ version: 99, path: file, highlights: [] }));
    const { rows, unreadable } = await scan();
    expect(unreadable).toBe(2);
    expect(named(rows, "app").items.map((i) => i.kind)).toEqual(["reads"]);
  });

  it("mentions a folder only when it's both not found and not used for 90 days", async () => {
    for (const folder of ["old", "there"]) {
      write(`${folder}/a.md`);
      await open(folder, "a.md");
    }
    rmSync(path.join(root, "old"), { recursive: true });
    const later = (days: number) => scan({ now: Date.now() + days * 24 * 60 * 60_000 });
    expect((await later(89)).longUnused).toBe(0);
    expect((await later(91)).longUnused).toBe(1);
  });

  it("says a drive isn't connected, and never mentions its folders", async () => {
    mkdirSync(reads.folder, { recursive: true });
    const folder = "/Volumes/folio-test-no-such-drive/notes";
    writeFileSync(path.join(reads.folder, "workspaces.json"), JSON.stringify({ [folder]: "2020-01-01T00:00:00Z" }));
    const { rows, longUnused } = await scan({ platform: "darwin" });
    expect([rows[0]?.state, longUnused]).toEqual(["no-drive", 0]);
  });

  it("keeps what a removal takes from the page", async () => {
    write("app/a.md");
    await open("app", "a.md");
    expect(JSON.stringify(storedDataView(await scan()))).not.toMatch(/items|workspaces|a\.md/i);
  });
});

describe("driveOf", () => {
  it("knows the places drives are mounted", () => {
    expect(driveOf("/Volumes/USB/notes", "darwin")).toBe("/Volumes/USB");
    expect(driveOf("/Users/me/notes", "darwin")).toBeNull();
    expect(driveOf("/media/me/USB/notes", "linux")).toBe("/media/me/USB");
    expect(driveOf("/run/media/me/USB/notes", "linux")).toBe("/run/media/me/USB");
    expect(driveOf("/mnt/usb/notes", "linux")).toBe("/mnt/usb");
    expect(driveOf("E:\\notes", "win32")).toBe("E:\\");
  });
});
