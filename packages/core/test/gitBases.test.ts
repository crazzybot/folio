import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { GitBases, parseBases } from "../src/gitBases";

let dir = "";
afterEach(() => {
  if (dir !== "") rmSync(dir, { recursive: true, force: true });
});

describe("GitBases", () => {
  it("keeps each repository's chosen branch in its file, and forgets it on null", () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "folio-bases-"));
    const file = path.join(dir, "git-bases.json");
    const bases = new GitBases(file);
    expect(bases.chosen("/repo")).toBeNull();
    bases.choose("/repo", "develop");
    expect(new GitBases(file).chosen("/repo")).toBe("develop");
    bases.choose("/repo", null);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({});
  });

  it("adopts the app's older choices, keeping the ones made since", () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "folio-bases-"));
    const file = path.join(dir, "git-bases.json");
    writeFileSync(file, JSON.stringify({ "/a": "main-here" }));
    const bases = new GitBases(file);
    bases.adopt(parseBases(JSON.stringify({ "/a": "older", "/b": "release", "/c": 3 })));
    expect(bases.chosen("/a")).toBe("main-here");
    expect(bases.chosen("/b")).toBe("release");
    expect(bases.chosen("/c")).toBeNull();
  });
});
