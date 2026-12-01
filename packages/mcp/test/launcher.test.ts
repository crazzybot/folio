import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { launcherPath, launcherScript, launcherWord, writeLauncher } from "../src/launcher";

describe("the background wait's launcher", () => {
  it("runs the server's node and script with the flags it's given", async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio launcher-"));
    // A stand-in for the server's script: prints its arguments
    const script = path.join(dataDir, "it's.mjs");
    writeFileSync(script, "console.log(JSON.stringify(process.argv.slice(2)));\n");
    const file = await writeLauncher(dataDir, process.execPath, script);
    expect(file).toBe(launcherPath(dataDir));
    expect(statSync(file ?? "").mode & 0o111).not.toBe(0);
    const out = execFileSync(file ?? "", ["--root", "/a b", "--since", "now"], { encoding: "utf8" });
    expect(JSON.parse(out)).toEqual(["wait", "--root", "/a b", "--since", "now"]);
  });

  it("rewrites it only when its text changes", async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-launcher-"));
    const file = (await writeLauncher(dataDir, "/bin/node", "/old/folio-mcp.mjs")) ?? "";
    const before = statSync(file).mtimeMs;
    await new Promise((resolve) => setTimeout(resolve, 20));
    await writeLauncher(dataDir, "/bin/node", "/old/folio-mcp.mjs");
    expect(statSync(file).mtimeMs).toBe(before);
    await writeLauncher(dataDir, "/bin/node", "/new/folio-mcp.mjs");
    expect(readFileSync(file, "utf8")).toBe(launcherScript("/bin/node", "/new/folio-mcp.mjs"));
  });

  it("is named from the home folder, as the permission rule reads it", () => {
    expect(launcherWord("/Users/me/.folio/bin/folio-wait", "/Users/me")).toBe("~/.folio/bin/folio-wait");
    expect(launcherWord("/data/bin/folio-wait", "/Users/me")).toBe("/data/bin/folio-wait");
    expect(launcherWord("/Users/me/my data/bin/folio-wait", "/Users/me")).toBe("'/Users/me/my data/bin/folio-wait'");
  });
});
