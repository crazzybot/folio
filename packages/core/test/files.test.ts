import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findFiles, listFolder, readTextFile } from "../src/files";
import { mayHoldSecrets } from "../src/fileTypes";

const OPTIONS = { skipDirs: new Set([".git", "node_modules"]) };
let dir = "";
let root = "";

function write(location: string, content: string | Buffer = "x"): void {
  const file = path.join(root, location);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}
const names = async (folder: string, options: Parameters<typeof listFolder>[2] = OPTIONS) => (await listFolder(root, folder, options)).map((e) => e.name);

beforeAll(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "folio-files-"));
  root = path.join(dir, "workspace");
  write("README.md", "# Hello");
  write("src/b10.ts");
  write("src/b2.ts", "export const two = 2;\n");
  write("src/deep/er/board.ts");
  write("node_modules/pkg/index.js");
  write("dist/app.js");
  write(".DS_Store");
  write("app.log");
  write("local.json");
  write(":odd name.txt");
  // Tracked, though its name is a build folder's
  write("docs/build/guide.txt");
  write("logo.png", Buffer.from([0x89, 0x50, 0]));
  write("data.bin", Buffer.from([1, 2, 0, 3]));
  write("large.txt", "a".repeat(1024 * 1024 + 1));
  write(".env", "TOKEN=1");
  write(".gitignore", "/dist/\n*.log\nlocal.json\n:odd*\n");
  writeFileSync(path.join(dir, "outside.txt"), "secret");
  symlinkSync(path.join(dir, "outside.txt"), path.join(root, "outside-link.txt"));
  symlinkSync(path.join(root, "src", "b2.ts"), path.join(root, "inside-link.ts"));
  symlinkSync(path.join(root, ".env"), path.join(root, "harmless.txt"));
  symlinkSync(path.join(root, "node_modules", "pkg", "index.js"), path.join(root, "skipped-link.js"));
  symlinkSync(path.join(root, "src"), path.join(root, "folder-link"));
  execFileSync("git", ["init", "-q"], { cwd: root });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("listFolder", () => {
  it("lists folders, then files, by name, without what's skipped, temporary or leads outside", async () => {
    const listed = await names("");
    expect(listed.slice(0, 2)).toEqual(["docs", "src"]);
    expect(listed.slice(2).sort()).toEqual(
      [".env", ".gitignore", ":odd name.txt", "README.md", "data.bin", "harmless.txt", "inside-link.ts", "large.txt", "local.json", "logo.png"].sort(),
    );
    expect(await names("src")).toEqual(["deep", "b2.ts", "b10.ts"]);
  });

  it("marks what git ignores, and hides build output only then", async () => {
    const entries = await listFolder(root, "", OPTIONS);
    expect(entries.filter((e) => e.ignored).map((e) => e.name).sort()).toEqual([":odd name.txt", "local.json"]);
    expect(await names("docs")).toEqual(["build"]);
  });

  it("keeps to the scan depth", async () => {
    expect(await names("src", { ...OPTIONS, maxDepth: 1 })).toEqual(["b2.ts", "b10.ts"]);
    await expect(listFolder(root, "src/deep", { ...OPTIONS, maxDepth: 1 })).rejects.toThrow("not found");
  });

  it.each(["..", "src/../..", "node_modules", "missing", "README.md", "/", "src/", "src\\deep"])("refuses %j", async (folder) => {
    await expect(listFolder(root, folder, OPTIONS)).rejects.toThrow("Folder not found");
  });
});

describe("readTextFile", () => {
  it("gives text, and says what the rest is", async () => {
    expect(await readTextFile(root, "src/b2.ts", OPTIONS)).toMatchObject({ kind: "text", text: "export const two = 2;\n", size: 22 });
    for (const [location, kind] of [["logo.png", "image"], ["data.bin", "binary"], ["large.txt", "large"]] as const) {
      const content = await readTextFile(root, location, OPTIONS);
      expect(content.kind).toBe(kind);
      expect(content).not.toHaveProperty("text");
    }
  });

  it("keeps back a file that may hold secrets, by a link's name too, until asked", async () => {
    for (const location of [".env", "harmless.txt"]) {
      const content = await readTextFile(root, location, OPTIONS);
      expect(content.kind).toBe("secret");
      expect(content).not.toHaveProperty("text");
    }
    expect(await readTextFile(root, ".env", { ...OPTIONS, showSecret: true })).toMatchObject({ kind: "text", text: "TOKEN=1" });
  });

  it.each(["", "../outside.txt", "outside-link.txt", "skipped-link.js", "node_modules/pkg/index.js", "src", "missing.ts"])("refuses %j", async (location) => {
    await expect(readTextFile(root, location, { ...OPTIONS, showSecret: true })).rejects.toThrow("File not found");
  });
});

describe("findFiles", () => {
  const found = async (query: string, folder = "") => (await findFiles(root, query, folder, OPTIONS)).files.map((e) => e.location);

  it("finds by name and path, the names first", async () => {
    expect(await found("b")).toEqual(expect.arrayContaining(["src/b2.ts", "src/deep/er/board.ts"]));
    expect((await found("B2"))[0]).toBe("src/b2.ts");
    expect(await found("deep board")).toEqual(["src/deep/er/board.ts"]);
    expect(await found("board", "docs")).toEqual([]);
    expect(await found("  ")).toEqual([]);
  });

  it("leaves out skipped folders, ignored build output, and what leads outside", async () => {
    expect(await found("app")).toEqual([]);
    expect(await found("index.js")).toEqual([]);
    expect(await found("outside")).toEqual([]);
    expect(await found("guide.txt")).toEqual(["docs/build/guide.txt"]);
  });

  it("says when there are more than it lists", async () => {
    for (let i = 0; i < 205; i++) write(`many/item-${i}.txt`);
    const result = await findFiles(root, "item-", "", OPTIONS);
    expect(result.files).toHaveLength(200);
    expect(result.more).toBe(true);
  });
});

describe("mayHoldSecrets", () => {
  it("knows them by name", () => {
    for (const name of [".env", ".env.local", "server.pem", "id_rsa", ".npmrc", "credentials.json"]) expect(mayHoldSecrets(name)).toBe(true);
    for (const name of [".env.example", "environment.ts", "keys.ts", "id_rsa.pub", "monkey"]) expect(mayHoldSecrets(name)).toBe(false);
  });
});
