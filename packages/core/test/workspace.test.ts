import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MarksStore } from "../src/marks";
import { ReadsStore } from "../src/reads";
import { stableId } from "../src/scanner";
import { Workspace } from "../src/workspace";
import type { WorkspaceEvents } from "../src/workspace";
import { SKIP, WORKSPACE } from "./fixtures";

const PLAIN = stableId("docs/plain.md");
const highlight = { color: "yellow", quote: { exact: "No headings", prefix: "", suffix: " here." }, position: { start: 0, end: 11 } };

let dataDir = "";
let told: string[] = [];
let workspace: Workspace;

function open(root: string, events: WorkspaceEvents = {}): Workspace {
  return new Workspace({
    root,
    dataDir,
    marks: new MarksStore(dataDir),
    reads: new ReadsStore(dataDir),
    scanOptions: () => SKIP,
    events: {
      marksChanged: () => told.push("marks"),
      readsChanged: () => told.push("reads"),
      ...events,
    },
  });
}

beforeEach(() => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-workspace-"));
  told = [];
  workspace = open(WORKSPACE);
});

afterEach(async () => {
  await workspace.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe("documents", () => {
  it("lists, reads and searches the workspace's documents", async () => {
    const documents = await workspace.documents();
    expect(documents.map((d) => d.location)).toContain("docs/plain.md");
    const content = await workspace.content(PLAIN);
    expect(content.content).toBe("No headings here.\nSecond line.\n");
    expect(content.sha1).toMatch(/^[0-9a-f]{40}$/);
    expect((await workspace.search("Second line")).map((r) => r.id)).toContain(PLAIN);
    expect(await workspace.attachments()).toContain("attachments/pixel.png");
  });

  it("refuses what isn't a document of the workspace", async () => {
    await expect(workspace.content(42)).rejects.toThrow("Document id must be a string");
    await expect(workspace.content(stableId("../README.md"))).rejects.toThrow("not found");
    await expect(workspace.content(stableId("node_modules/pkg/readme.md"))).rejects.toThrow("not found");
    await expect(workspace.search({})).rejects.toThrow("must be a string");
  });
});

describe("reads", () => {
  it("marks a document read and unread, and tells", async () => {
    const { sha1 } = await workspace.content(PLAIN);
    await workspace.markRead(PLAIN, sha1);
    expect((await workspace.readsList()).find((r) => r.docId === PLAIN)?.read).not.toBeNull();
    expect(await workspace.lastRead(PLAIN)).toBe("No headings here.\nSecond line.\n");
    await workspace.markUnread(PLAIN);
    expect(await workspace.lastRead(PLAIN)).toBeNull();
    await workspace.markFolderRead("docs");
    expect(told).toEqual(["reads", "reads", "reads"]);
    await expect(workspace.markFolderRead(null)).rejects.toThrow("Folder must be a string");
  });
});

describe("marks", () => {
  it("adds, lists, replies to and deletes a highlight, telling each change", async () => {
    const added = await workspace.addHighlight(PLAIN, highlight);
    const listed = await workspace.marksList();
    expect(listed.documents.find((d) => d.docId === PLAIN)?.highlights.map((h) => h.id)).toEqual([added.id]);
    await workspace.reply(PLAIN, added.id, "Why?", undefined);
    await workspace.markSeen(PLAIN, added.id);
    await workspace.deleteHighlight(PLAIN, added.id);
    expect(told).toEqual(["marks", "marks", "marks", "marks"]);
  });

  it("checks the arguments before writing", async () => {
    await expect(workspace.deleteHighlight(PLAIN, 7)).rejects.toThrow("Highlight id must be a string");
    await expect(workspace.reply(PLAIN, 7, "x", undefined)).rejects.toThrow("Highlight id must be a string or null");
    await expect(workspace.editReply(PLAIN, null, 7, "x", undefined)).rejects.toThrow("Reply id must be a string");
    await expect(workspace.markSeen(PLAIN, null, 7)).rejects.toThrow("Status must be a string or null");
    await expect(workspace.addHighlight("nope", highlight)).rejects.toThrow("not found");
    await expect(workspace.forget("0".repeat(40))).rejects.toThrow("No missing document's marks");
    expect(told).toEqual([]);
  });

  it("sends a round by copy and undoes it", async () => {
    const added = await workspace.addHighlight(PLAIN, highlight);
    const round = await workspace.send([{ docId: PLAIN, highlightIds: [added.id] }], true, undefined, undefined);
    expect(round.documents).toEqual([{ docId: PLAIN, highlightIds: [added.id], documentNote: false }]);
    await workspace.unsend(round);
    await expect(workspace.send("all", true, undefined, undefined)).rejects.toThrow("Expected a list of documents");
    await expect(workspace.unsend(null)).rejects.toThrow("Expected a round");
  });
});

describe("requests", () => {
  it("sends nothing without a live session, and checks the message", async () => {
    expect(await workspace.sendRequest({ text: "Hi", to: [123] })).toBeNull();
    await expect(workspace.sendRequest({ text: " ", to: [] })).rejects.toThrow("Expected the message's text");
    await expect(workspace.sendRequest({ text: "Hi", to: [], inReplyTo: "x" })).rejects.toThrow("No such request");
    expect(workspace.requestsList()).toEqual([]);
    await expect(workspace.requestsSeen("x")).rejects.toThrow("Expected request ids");
  });
});

describe("git", () => {
  let repo = "";
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it("reads the repository's state, a document's last commit and the round, and tells", async () => {
    repo = realpathSync(mkdtempSync(path.join(os.tmpdir(), "folio-workspace-git-")));
    const run = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });
    run("init", "-q", "-b", "main");
    run("config", "user.email", "test@example.com");
    run("config", "user.name", "Test");
    mkdirSync(path.join(repo, "docs"));
    writeFileSync(path.join(repo, "docs", "a.md"), "# A\n");
    run("add", ".");
    run("commit", "-q", "-m", "Add a");
    writeFileSync(path.join(repo, "docs", "a.md"), "# A\n\nMore.\n");

    let state: unknown = undefined;
    await workspace.close();
    workspace = open(repo, { gitChanged: (s) => (state = s) });
    workspace.open();
    await workspace.refreshGit();
    expect((await workspace.gitState())?.repositories[0]?.branch).toBe("main");
    expect(state).not.toBeUndefined();
    expect((await workspace.lastCommit(stableId("docs/a.md")))?.subject).toBe("Add a");
    expect((await workspace.round(""))?.documents.map((d) => d.location)).toEqual(["docs/a.md"]);
    expect(await workspace.round("elsewhere")).toBeNull();
  });
});

describe("close", () => {
  it("tells nothing once closed", async () => {
    let changes = 0;
    await workspace.close();
    workspace = open(WORKSPACE, { workspaceChanged: () => changes++, gitChanged: () => changes++ });
    workspace.open();
    await workspace.close();
    await workspace.refreshGit();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(changes).toBe(0);
  });
});
