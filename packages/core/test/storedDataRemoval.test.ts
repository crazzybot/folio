import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { png } from "./fixtures";
import { MarksStore, recordId } from "../src/marks";
import { NoteImages } from "../src/noteImages";
import { ReadsStore } from "../src/reads";
import { answerRequest, readRequests, writeRequest } from "../src/requests";
import { planMove, scanStoredData } from "../src/storedData";
import type { MovePlan, ScannedRow } from "../src/storedData";
import { collectImages, confirmation, finishRemovals, forGoodConfirmation, moveConfirmation, moveStored, RemovalError, removeStored } from "../src/storedData";

const NOTE = { quote: { exact: "A", prefix: "", suffix: "" }, position: { start: 0, end: 1 }, color: "yellow", note: "Mine" };
const TODAY = new Date(2026, 11, 14);

let root: string;
let dataDir: string;
let bin: string;
let marks: MarksStore;
let reads: ReadsStore;

const at = (location: string) => path.join(root, location);
function write(location: string, text = `# ${location}\n`): string {
  mkdirSync(path.dirname(at(location)), { recursive: true });
  writeFileSync(at(location), text);
  return at(location);
}
const docs = (...locations: string[]) => locations.map((location) => ({ id: location, location }));
const open = (folder: string, ...locations: string[]) => reads.list(at(folder), docs(...locations));
async function row(name: string): Promise<ScannedRow> {
  const { rows } = await scanStoredData(dataDir, { open: null, agents: [], onOtherBranches: () => Promise.resolve(new Map()), home: root });
  const found = rows.find((r) => r.name === name);
  if (found === undefined) throw new Error(`No row ${name}`);
  return found;
}
/** The system's Trash: a folder of the test's. */
const trash = (folder: string): Promise<void> => {
  renameSync(folder, path.join(bin, path.basename(folder)));
  return Promise.resolve();
};
const noTrash = () => Promise.reject(new Error("No Trash here"));
const stores = () => ({ dataDir, marks, reads });
/** Every file under `folder`, with its text. */
function tree(folder: string, inside = ""): Record<string, string> {
  return Object.assign(
    {},
    ...readdirSync(path.join(folder, inside), { withFileTypes: true }).map((e) => {
      const name = path.posix.join(inside, e.name);
      return e.isDirectory() ? tree(folder, name) : { [name]: readFileSync(path.join(folder, name), "latin1") };
    }),
  ) as Record<string, string>;
}

beforeEach(async () => {
  root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "folio-stored-")));
  dataDir = at(".folio");
  bin = at("trash");
  mkdirSync(bin);
  marks = new MarksStore(dataDir);
  reads = new ReadsStore(dataDir);
  write("app/a.md");
  write("app/b.md", "shared\n");
  write("other/b.md", "shared\n");
  await open("app", "a.md", "b.md");
  await open("other", "b.md");
  await marks.addHighlight(at("app/a.md"), NOTE);
  await writeRequest(dataDir, { id: "0a1b2c3d", at: "2026-12-01T10:00:00Z", kind: "message", text: "Hi", workspace: at("app"), to: [] });
});

describe("removeStored", () => {
  it("moves everything about a folder to the Trash in one folder, laid out as the data folder is", async () => {
    const before = tree(dataDir);
    const app = await row("app");
    expect(await removeStored(stores(), app, app, "all", { trash }, TODAY)).toEqual({ kept: 0 });
    const trashed = tree(path.join(bin, "Folio data - app - 2026-12-14"));
    // Put back by hand, every file is where it was
    for (const [name, text] of Object.entries(trashed)) expect(before[name]).toBe(text);
    expect(Object.keys(trashed).filter((n) => n.startsWith("marks/"))).toEqual([`marks/${recordId(at("app/a.md"))}.json`]);
    expect(Object.keys(trashed)).toContain("requests/0a1b2c3d.json");
    await expect(row("app")).rejects.toThrow();
    expect((await row("other")).counts.read).toBe(1);
    // Nothing left over, and the documents are as they were
    expect(readdirSync(dataDir).filter((n) => /^(removing|deleting)-/.test(n))).toEqual([]);
    expect(existsSync(at("app/a.md"))).toBe(true);
  });

  it("keeps a snapshot another folder uses until that one goes too", async () => {
    const shared = () => Object.keys(tree(path.join(dataDir, "snapshots"))).length;
    expect(shared()).toBe(2);
    const app = await row("app");
    await removeStored(stores(), app, app, "all", "for-good");
    expect(shared()).toBe(1);
    expect(await reads.lastRead(at("other/b.md"))).toBe("shared\n");
    const other = await row("other");
    await removeStored(stores(), other, other, "all", "for-good");
    expect(shared()).toBe(0);
  });

  it("shows no document as new when the folder is opened again", async () => {
    const app = await row("app");
    await removeStored(stores(), app, app, "all", { trash });
    expect((await open("app", "a.md", "b.md")).map((d) => d.read?.sha1 === d.sha1)).toEqual([true, true]);
  });

  it("keeps an inner folder's records when the outer one goes", async () => {
    write("app/docs/c.md");
    await open("app/docs", "c.md");
    const app = await row("app");
    await removeStored(stores(), app, app, "all", { trash });
    expect((await row("docs")).counts.read).toBe(1);
  });

  it("removes only deleted documents' data, and leaves the folder known", async () => {
    rmSync(at("app/a.md"));
    const app = await row("app");
    await removeStored(stores(), app, app, "deleted", { trash });
    expect((await row("app")).counts).toMatchObject({ notes: 0, read: 1, messages: 1 });
    // Not a new baseline: a document that appears now is new
    write("app/c.md");
    expect((await open("app", "c.md"))[0]?.read).toBeNull();
  });

  it("keeps what changed, came back or appeared since the confirmation", async () => {
    rmSync(at("app/a.md"));
    rmSync(at("app/b.md"));
    const confirmed = await row("app");
    write("app/b.md", "shared\n");
    const current = await row("app");
    // Changed after the second look: seen once the file is moved
    const file = path.join(marks.folder, `${recordId(at("app/a.md"))}.json`);
    writeFileSync(file, readFileSync(file, "utf8").replace("Mine", "Changed"));
    expect(await removeStored(stores(), confirmed, current, "deleted", { trash })).toEqual({ kept: 2 });
    expect(readFileSync(file, "utf8")).toContain("Changed");
    expect((await row("app")).counts.read).toBe(1);
  });

  it("keeps a message the agent answered meanwhile, whole", async () => {
    const app = await row("app");
    await answerRequest(dataDir, "0a1b2c3d", { id: "r", author: { kind: "agent", name: "Claude Code" }, text: "Yes", at: "2026-12-14T10:00:00Z" }, true);
    expect(await removeStored(stores(), app, app, "all", { trash })).toEqual({ kept: 1 });
    expect(readdirSync(path.join(dataDir, "requests")).sort()).toEqual(["0a1b2c3d.agent.json", "0a1b2c3d.json"]);
  });

  it("puts everything back when the Trash can't be used", async () => {
    const before = tree(dataDir);
    const app = await row("app");
    await expect(removeStored(stores(), app, app, "all", { trash: noTrash })).rejects.toThrow(RemovalError);
    const after = tree(dataDir);
    const seen = "reads/workspaces.json";
    expect(JSON.parse(after[seen] ?? "")).toEqual(JSON.parse(before[seen] ?? ""));
    expect({ ...after, [seen]: "" }).toEqual({ ...before, [seen]: "" });
  });
});

describe("moveStored", () => {
  const scan = () => scanStoredData(dataDir, { open: null, agents: [], onOtherBranches: () => Promise.resolve(new Map()), home: root });
  async function plan(to: string): Promise<MovePlan> {
    const all = await scan();
    const found = await planMove(all, await row("app"), at(to));
    if (found === null) throw new Error("Nothing to move");
    return found;
  }
  const notesAt = async (location: string) =>
    (await marks.records()).filter(([id, r]) => id === recordId(at(location)) && r.path === at(location)).flatMap(([, r]) => r.highlights.map((h) => h.note));

  it("is only for a folder that isn't found", async () => {
    expect(await planMove(await scan(), await row("app"), at("new"))).toBeNull();
  });

  it("gives notes, read history and messages to the new place, and forgets the old one", async () => {
    await writeRequest(dataDir, {
      id: "0a1b2c3e", at: "2026-12-02T10:00:00Z", kind: "message", text: "Hi", workspace: at("app"), to: [],
      about: { kind: "document", path: at("app/a.md") },
    });
    renameSync(at("app"), at("new"));
    const moving = await plan("new");
    expect(moving).toMatchObject({ documents: 2, found: 2, counts: { notes: 1, read: 2, messages: 2 } });
    expect(await moveStored(stores(), moving)).toEqual({ kept: 0 });
    expect(await notesAt("new/a.md")).toEqual(["Mine"]);
    await expect(row("app")).rejects.toThrow();
    expect((await row("new")).counts).toMatchObject({ notes: 1, read: 2, messages: 2 });
    const sent = (await readRequests(dataDir, at("new"))).map((r) => r.record.about?.path);
    expect(sent).toEqual([undefined, at("new/a.md")]);
    // Opened there: read as before, and what's new is new
    write("new/c.md");
    expect((await open("new", "a.md", "c.md")).map((d) => d.read?.sha1 === d.sha1)).toEqual([true, false]);
  });

  it("merges with the new place's data, and still shows what changed since the last real read", async () => {
    renameSync(at("app"), at("new"));
    write("new/a.md", "# Edited after the move\n");
    // Opened there before Locate…: only a baseline
    await open("new", "a.md", "b.md");
    await marks.addHighlight(at("new/a.md"), { ...NOTE, note: "Written there" });
    await moveStored(stores(), await plan("new"));
    expect((await notesAt("new/a.md")).sort()).toEqual(["Mine", "Written there"]);
    const [a, b] = await open("new", "a.md", "b.md");
    expect([a?.read?.sha1 === a?.sha1, b?.read?.sha1 === b?.sha1]).toEqual([false, true]);
    expect(await reads.lastRead(at("new/a.md"))).toBe("# app/a.md\n");
  });

  it("keeps a later read made in the new place", async () => {
    renameSync(at("app"), at("new"));
    write("new/a.md", "# Edited\n");
    const [a] = await open("new", "a.md");
    await new Promise((r) => setTimeout(r, 5));
    await reads.mark(at("new/a.md"), a?.sha1);
    await moveStored(stores(), await plan("new"));
    expect(await reads.lastRead(at("new/a.md"))).toBe("# Edited\n");
  });

  it("moves the notes of a document that isn't there too, with what finds it by its content", async () => {
    renameSync(at("app"), at("new"));
    renameSync(at("new/a.md"), at("new/renamed.md"));
    const before = (await marks.records())[0]?.[1].fingerprint;
    const moving = await plan("new");
    expect(moving).toMatchObject({ documents: 2, found: 1 });
    await moveStored(stores(), moving);
    expect((await marks.records()).map(([, r]) => [r.path, r.fingerprint])).toEqual([[at("new/a.md"), before]]);
  });

  it("takes the folders inside it that were opened too", async () => {
    write("app/docs/c.md");
    await open("app/docs", "c.md");
    renameSync(at("app"), at("new"));
    await moveStored(stores(), await plan("new"));
    expect((await scan()).rows.map((r) => [r.folder, r.state])).toEqual([["~/new/docs", "found"], ["~/new", "found"], ["~/other", "found"]]);
  });

  it("leaves a note where it is when the new place's file can't be read", async () => {
    renameSync(at("app"), at("new"));
    const damaged = path.join(marks.folder, `${recordId(at("new/a.md"))}.json`);
    writeFileSync(damaged, "{ half");
    expect(await moveStored(stores(), await plan("new"))).toEqual({ kept: 1 });
    expect(readFileSync(damaged, "utf8")).toBe("{ half");
    expect((await row("app")).counts.notes).toBe(1);
  });

  it("says whether the documents are there", async () => {
    renameSync(at("app"), at("new"));
    expect(moveConfirmation(await plan("new")).detail).toContain("All 2 documents are in this folder.");
    expect(moveConfirmation(await plan("trash")).detail).toContain("None of its 2 documents are in this folder. Is it the right one?");
    rmSync(at("new/a.md"));
    expect(moveConfirmation(await plan("new")).detail).toContain("1 of 2 documents are in this folder.");
  });
});

describe("finishRemovals", () => {
  const record = () => `${recordId(at("app/a.md"))}.json`;
  /** A removal stopped after moving the note's file. */
  function stopped(folder: string): string {
    const staged = path.join(dataDir, folder, "Folio data - app - 2026-12-14", "marks");
    mkdirSync(staged, { recursive: true });
    renameSync(path.join(marks.folder, record()), path.join(staged, record()));
    return path.join(staged, record());
  }

  it("puts back what a stopped removal had moved", async () => {
    const before = tree(dataDir);
    stopped("removing-999999-0a1b2c3d");
    await finishRemovals(dataDir, noTrash, () => false);
    expect(tree(dataDir)).toEqual(before);
  });

  it("sends an older file to the Trash when a newer one took its place", async () => {
    stopped("removing-999999-0a1b2c3d");
    await marks.addHighlight(at("app/a.md"), { ...NOTE, note: "Newer" });
    await finishRemovals(dataDir, trash, () => false);
    expect(readFileSync(path.join(marks.folder, record()), "utf8")).toContain("Newer");
    expect(Object.values(tree(bin)).join()).toContain("Mine");
    expect(readdirSync(dataDir).some((n) => n.startsWith("removing-"))).toBe(false);
  });

  it("keeps the older file where it is when the Trash can't be used", async () => {
    const file = stopped("removing-999999-0a1b2c3d");
    await marks.addHighlight(at("app/a.md"), { ...NOTE, note: "Newer" });
    await finishRemovals(dataDir, noTrash, () => false);
    expect(readFileSync(file, "utf8")).toContain("Mine");
  });

  it("leaves another running Folio's removal alone", async () => {
    const file = stopped("removing-999999-0a1b2c3d");
    await finishRemovals(dataDir, trash, () => true);
    expect(existsSync(file)).toBe(true);
  });

  it("finishes deleting for good", async () => {
    stopped("deleting-999999-0a1b2c3d");
    await finishRemovals(dataDir, trash, () => false);
    expect(readdirSync(dataDir).some((n) => n.startsWith("deleting-"))).toBe(false);
    expect(existsSync(path.join(marks.folder, record()))).toBe(false);
    expect(readdirSync(bin)).toEqual([]);
  });
});

describe("the confirmations", () => {
  it("say what goes, notes first, and name the documents with notes", async () => {
    for (let i = 0; i < 12; i++) {
      const file = write(`app/gone${String(i).padStart(2, "0")}.md`);
      await marks.addHighlight(file, NOTE);
      rmSync(file);
    }
    const app = await row("app");
    const all = confirmation(app, "all", "Trash");
    expect(all.message).toBe("Remove Folio's data for app?");
    expect(all.detail).toMatch(/^13 notes, 13 not resolved\nRead history of 2 documents\n1 message to agents\n\n/);
    const deleted = confirmation(app, "deleted", "Trash");
    expect(deleted.message).toBe("Remove Folio's data for 12 deleted documents in app?");
    expect(deleted.detail).toContain("gone09.md\nand 2 more");
    expect(forGoodConfirmation(app, "deleted").detail).toBe("12 notes, 12 not resolved\nThis can't be undone.");
  });
});

describe("screenshots", () => {
  const DAY = 24 * 60 * 60_000;
  const kept = () => Object.keys(tree(path.join(dataDir, "images"))).sort();
  let images: NoteImages;
  beforeEach(() => {
    images = new NoteImages(dataDir);
  });

  it("go with the folder's notes, replies and messages, but not one another folder uses", async () => {
    const [own, replied, said, shared] = [await images.save(png(10, 10)), await images.save(png(20, 10)), await images.save(png(30, 10)), await images.save(png(40, 10))];
    const bytes = (await row("app")).bytes;
    const note = await marks.addHighlight(at("app/a.md"), NOTE);
    await marks.updateHighlight(at("app/a.md"), note.id, { note: "Look", images: [own, shared] });
    await marks.reply(at("app/a.md"), note.id, { author: { kind: "agent", name: "A" }, text: "Where?" });
    await marks.reply(at("app/a.md"), note.id, { author: { kind: "user" }, text: "Here", images: [replied] });
    await marks.setNote(at("other/b.md"), { text: "Same", requestedStatus: null, images: [shared] });
    await writeRequest(dataDir, { id: "1b1b2c3d", at: "2026-12-01T10:00:00Z", kind: "message", text: "Hi", workspace: at("app"), to: [], images: [said] });
    const app = await row("app");
    expect(app.bytes - bytes).toBeGreaterThan(png(10, 10).length + png(20, 10).length + png(30, 10).length);

    await removeStored(stores(), app, app, "all", { trash }, TODAY);
    expect(kept()).toEqual([`${shared.sha1}.png`]);
    const trashed = Object.keys(tree(path.join(bin, "Folio data - app - 2026-12-14"))).filter((n) => n.startsWith("images/"));
    expect(trashed.sort()).toEqual([own, replied, said].map((i) => `images/${i.sha1}.png`).sort());
  });

  it("are put back when the Trash can't be used", async () => {
    const image = await images.save(png(10, 10));
    await marks.setNote(at("app/a.md"), { text: "Look", requestedStatus: null, images: [image] });
    const app = await row("app");
    await expect(removeStored(stores(), app, app, "all", { trash: noTrash })).rejects.toThrow(RemovalError);
    expect(kept()).toEqual([`${image.sha1}.png`]);
  });

  it("are deleted a day after nothing points at them, and not sooner", async () => {
    const [one, two] = [await images.save(png(10, 10)), await images.save(png(20, 10))];
    const a = await marks.setNote(at("app/a.md"), { text: "Look", requestedStatus: null, images: [one] });
    expect(a).not.toBeNull();
    await marks.setNote(at("other/b.md"), { text: "Look", requestedStatus: null, images: [one] });
    expect(await collectImages(stores())).toBe(0);
    expect(await collectImages(stores(), Date.now() + 2 * DAY)).toBe(1);
    expect(kept()).toEqual([`${one.sha1}.png`]);
    expect(two.sha1).not.toBe(one.sha1);
    // Shared by two notes: it stays until both are gone
    await marks.deleteNote(at("app/a.md"));
    expect(await collectImages(stores(), Date.now() + 2 * DAY)).toBe(0);
    await marks.deleteNote(at("other/b.md"));
    expect(await collectImages(stores(), Date.now() + 2 * DAY)).toBe(1);
  });

  it("stay when a record this version can't read points at them, or a removal is under way", async () => {
    const image = await images.save(png(10, 10));
    writeFileSync(path.join(dataDir, "marks", "newer.json"), JSON.stringify({ version: 99, pictures: [image.sha1] }));
    expect(await collectImages(stores(), Date.now() + 2 * DAY)).toBe(0);
    rmSync(path.join(dataDir, "marks", "newer.json"));
    mkdirSync(path.join(dataDir, "removing-1-ab"));
    expect(await collectImages(stores(), Date.now() + 2 * DAY)).toBe(0);
  });
});
