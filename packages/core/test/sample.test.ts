import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { MarksStore, realPath } from "../src/marks";
import { ReadsStore } from "../src/reads";
import { installSample } from "../src/sample";

const sha1 = (text: string) => createHash("sha1").update(text).digest("hex");

let dir: string;
let files: string;
let bundle: string;
let readme: string;
let target: string;
let marks: MarksStore;
let reads: ReadsStore;

const highlight = {
  id: "0123456789abcdef",
  color: "yellow",
  note: "Per tenant?",
  quote: { exact: "per endpoint", prefix: "", suffix: "" },
  position: { start: 0, end: 12 },
  created: "2026-11-01T09:00:00Z",
  updated: "2026-11-01T09:00:00Z",
  state: "sent",
};

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "folio-sample-"));
  files = path.join(dir, "relay");
  mkdirSync(path.join(files, "docs", "changes", "a"), { recursive: true });
  writeFileSync(path.join(files, "README.md"), "# Relay\n");
  writeFileSync(path.join(files, "docs", "limits.md"), "# Limits\n\nLimits apply per endpoint.\n");
  writeFileSync(path.join(files, "docs", "changes", "a", ".openspec.yaml"), "schema: spec-driven\n");
  writeFileSync(path.join(files, ".DS_Store"), "");
  bundle = path.join(dir, "bundle.json");
  writeFileSync(
    bundle,
    JSON.stringify({
      documents: [
        { id: "readme", location: "README.md" },
        { id: "limits", location: "docs/limits.md" },
      ],
      seedMarks: { limits: { bookmarks: [], highlights: [highlight], rounds: [] } },
      readVersions: { readme: { text: "# Relay, before\n", at: "2026-11-12T16:20:00Z" } },
    }),
  );
  readme = path.join(dir, "README.md");
  writeFileSync(readme, "# Relay, in the app\n");
  target = path.join(dir, "Folio Sample");
  const dataDir = path.join(dir, "data");
  marks = new MarksStore(dataDir);
  reads = new ReadsStore(dataDir);
});

describe("installSample", () => {
  it("copies the sample, dotfiles included, into a new folder", async () => {
    await installSample({ files, bundle, readme }, target, marks, reads);
    expect(readFileSync(path.join(target, "docs", "limits.md"), "utf8")).toContain("per endpoint");
    expect(existsSync(path.join(target, "docs", "changes", "a", ".openspec.yaml"))).toBe(true);
    expect(existsSync(path.join(target, ".DS_Store"))).toBe(false);
    expect(readFileSync(path.join(target, "README.md"), "utf8")).toBe("# Relay, in the app\n");
  });

  it("gives the copied documents their seed marks", async () => {
    await installSample({ files, bundle, readme }, target, marks, reads);
    const records = await marks.inWorkspace(target);
    const limits = [...records.values()].find((r) => r.location === "docs/limits.md");
    expect(limits?.record.path).toBe(realPath(path.join(target, "docs", "limits.md")));
    expect(limits?.record.highlights).toEqual([highlight]);
    expect(records.size).toBe(1);
  });

  it("records the version read before, so the document shows as changed", async () => {
    await installSample({ files, bundle, readme }, target, marks, reads);
    const [listed] = await reads.list(target, [{ id: "readme", location: "README.md" }]);
    expect(listed?.read?.sha1).toBe(sha1("# Relay, before\n"));
    expect(listed?.sha1).toBe(sha1("# Relay, in the app\n"));
    expect(await reads.lastRead(path.join(target, "README.md"))).toBe("# Relay, before\n");
  });

  it("refuses a folder that exists, and writes nothing into it", async () => {
    mkdirSync(target);
    await expect(installSample({ files, bundle, readme }, target, marks, reads)).rejects.toMatchObject({ code: "EEXIST" });
    expect(existsSync(path.join(target, "README.md"))).toBe(false);
  });

  it("removes the folder it made when the copy fails, so the next try isn't refused", async () => {
    const missing = path.join(dir, "no-readme.md");
    await expect(installSample({ files, bundle, readme: missing }, target, marks, reads)).rejects.toMatchObject({ code: "ENOENT" });
    expect(existsSync(target)).toBe(false);
    await installSample({ files, bundle, readme }, target, marks, reads);
    expect(existsSync(path.join(target, "docs", "limits.md"))).toBe(true);
  });
});
