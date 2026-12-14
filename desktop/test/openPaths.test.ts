import path from "node:path";
import { describe, expect, it } from "vitest";
import { classifyPath, fileInWorkspace, folderInWorkspace, freeName, locationInWorkspace, pathsFromArgv } from "../src/openPaths";
import { WORKSPACE } from "./fixtures";

describe("pathsFromArgv", () => {
  it("skips the executable, the app path in development, and switches", () => {
    expect(pathsFromArgv(["/x/Electron", ".", "--user-data-dir=/u", "notes/a.md", "-psn_0_1"], "/home/me", false)).toEqual([
      "/home/me/notes/a.md",
    ]);
    expect(pathsFromArgv(["/Apps/Folio", "../b.md", "docs"], "/home/me/w", true)).toEqual(["/home/me/b.md", "/home/me/w/docs"]);
  });
});

describe("classifyPath", () => {
  it.each([
    ["docs", "folder"],
    ["docs/plain.md", "markdown"],
    ["docs/guides/setup.markdown", "markdown"],
    ["docs/notes.txt", "other"],
    ["nope.md", "missing"],
  ])("%s is %s", async (location, kind) => {
    expect(await classifyPath(path.join(WORKSPACE, location))).toBe(kind);
  });
});

describe("locationInWorkspace", () => {
  it("gives the workspace-relative location, or null outside it", async () => {
    expect(await locationInWorkspace(path.join(WORKSPACE, "docs/plain.md"), WORKSPACE)).toBe("docs/plain.md");
    expect(await locationInWorkspace(path.join(WORKSPACE, "docs/outside-link.md"), WORKSPACE)).toBeNull();
    expect(await locationInWorkspace("/etc/hosts", WORKSPACE)).toBeNull();
  });
});

describe("fileInWorkspace", () => {
  it("gives a file's path inside the workspace", async () => {
    expect(await fileInWorkspace(WORKSPACE, "docs/notes.txt")).toBe(path.join(WORKSPACE, "docs", "notes.txt"));
  });

  it.each([
    ["a folder", "docs"],
    ["a missing file", "docs/nope.ts"],
    ["an absolute path", "/etc/hosts"],
    ["an absolute path in the workspace", path.join(WORKSPACE, "docs/notes.txt")],
    ["..", "docs/../docs/notes.txt"],
    ["a way out through ..", "../expected-scan.json"],
    ["a symlink out", "docs/outside-link.md"],
    ["Windows separators", "docs\\notes.txt"],
    ["a NUL", "docs/notes.txt\0"],
    ["nothing", ""],
  ])("is null for %s", async (_name, location) => {
    expect(await fileInWorkspace(WORKSPACE, location)).toBeNull();
  });
});

describe("folderInWorkspace", () => {
  it("gives the folder's path inside the workspace", async () => {
    expect(await folderInWorkspace(WORKSPACE, "docs")).toBe(path.join(WORKSPACE, "docs"));
    expect(await folderInWorkspace(WORKSPACE, "docs/guides")).toBe(path.join(WORKSPACE, "docs", "guides"));
  });

  it.each([
    ["a file", "docs/plain.md"],
    ["a missing folder", "nope"],
    ["the workspace itself", ""],
    ["a parent folder", ".."],
    ["a way out through ..", "docs/../../fixtures"],
    ["a symlink out", "docs/outside-link.md"],
  ])("is null for %s", async (_name, location) => {
    expect(await folderInWorkspace(WORKSPACE, location)).toBeNull();
  });
});

describe("freeName", () => {
  it("suggests the name, or the first numbered one that's free", () => {
    expect(freeName(WORKSPACE, "new-project")).toBe(path.join(WORKSPACE, "new-project"));
    expect(freeName(WORKSPACE, "docs")).toBe(path.join(WORKSPACE, "docs 2"));
  });
});
