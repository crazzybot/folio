import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MarksStore } from "../src/marks";
import { ReadsStore } from "../src/reads";
import { watchRecords, watchWorkspace } from "../src/watcher";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("watchWorkspace", () => {
  let dir = "";
  let stop = () => {};
  afterEach(() => {
    stop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("reports markdown changes once per burst, ignoring other files and skipped folders", async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "folio-watch-"));
    mkdirSync(path.join(dir, "docs"));
    mkdirSync(path.join(dir, "node_modules"));
    let calls = 0;
    stop = watchWorkspace(dir, new Set(["node_modules"]), () => calls++);
    // macOS delivers file events late: let the folder creation above arrive first
    await sleep(500);
    calls = 0;

    writeFileSync(path.join(dir, "notes.txt"), "x");
    writeFileSync(path.join(dir, "node_modules", "a.md"), "x");
    await sleep(400);
    expect(calls).toBe(0);

    for (let i = 0; i < 5; i++) writeFileSync(path.join(dir, "docs", "a.md"), `# ${i}`);
    await sleep(400);
    expect(calls).toBe(1);

    unlinkSync(path.join(dir, "docs", "a.md"));
    await sleep(400);
    expect(calls).toBe(2);

    renameSync(path.join(dir, "docs"), path.join(dir, "guides"));
    await sleep(400);
    expect(calls).toBe(3);
  });

  it("reports any file's change apart, outside skipped folders, now and then", async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "folio-watch-files-"));
    mkdirSync(path.join(dir, "node_modules"));
    let documents = 0;
    let files = 0;
    stop = watchWorkspace(dir, new Set(["node_modules"]), () => documents++, () => files++);
    await sleep(900);
    documents = 0;
    files = 0;

    writeFileSync(path.join(dir, "node_modules", "a.js"), "x");
    await sleep(900);
    expect(files).toBe(0);

    for (let i = 0; i < 5; i++) writeFileSync(path.join(dir, "a.ts"), `${i}`);
    await sleep(900);
    expect(files).toBeGreaterThanOrEqual(1);
    expect(files).toBeLessThanOrEqual(2);
    expect(documents).toBe(0);
  });
});

describe("watchRecords", () => {
  let dir = "";
  let stop = () => {};
  afterEach(() => {
    stop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("reports records changed by another process, not the app's own", async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "folio-watch-marks-"));
    const doc = path.join(dir, "doc.md");
    writeFileSync(doc, "No headings here.");
    const app = new MarksStore(path.join(dir, "data"));
    const agent = new MarksStore(path.join(dir, "data"));
    let calls = 0;
    stop = watchRecords(app.folder, (id) => app.changedOutside(id), () => calls++);
    await sleep(500);
    const body = { color: "yellow", quote: { exact: "No headings" }, position: { start: 0, end: 11 } };

    const own = await app.addHighlight(doc, body);
    await app.updateHighlight(doc, own.id, { note: "Mine" });
    writeFileSync(path.join(app.folder, "notes.txt"), "x");
    await sleep(400);
    expect(calls).toBe(0);

    await agent.updateHighlight(doc, own.id, { color: "blue" });
    await agent.addHighlight(doc, body);
    await sleep(400);
    expect(calls).toBe(1);

    // Removed by another process
    for (const h of (await agent.records())[0]?.[1].highlights ?? []) await agent.deleteHighlight(doc, h.id);
    await sleep(400);
    expect(calls).toBe(2);
  });

  it("reports reads marked by another process, not the app's own", async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "folio-watch-reads-"));
    const doc = path.join(dir, "doc.md");
    writeFileSync(doc, "Read me.");
    const sha1 = createHash("sha1").update("Read me.").digest("hex");
    const app = new ReadsStore(path.join(dir, "data"));
    const server = new ReadsStore(path.join(dir, "data"));
    await app.mark(doc, sha1);
    let calls = 0;
    stop = watchRecords(app.folder, (id) => app.changedOutside(id), () => calls++);
    await sleep(500);

    await app.unmark(doc);
    await app.mark(doc, sha1);
    await sleep(400);
    expect(calls).toBe(0);

    // Marked unread in a browser tab, then read again there
    await server.unmark(doc);
    await sleep(400);
    expect(calls).toBe(1);
    await server.mark(doc, sha1);
    await sleep(400);
    expect(calls).toBe(2);
  });
});
