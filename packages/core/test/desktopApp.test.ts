import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { desktopAppFile, openCommand, readDesktopApp, writeDesktopApp } from "../src/desktopApp";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "da-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const app = { executable: "/Applications/Folio.app/Contents/MacOS/Folio", bundle: "/Applications/Folio.app", appVersion: "0.22.0", started: "2026-12-20T00:00:00.000Z" };

describe("desktop.json", () => {
  it("names the app while it's there", () => {
    writeDesktopApp(dir, app);
    expect(readDesktopApp(dir, (p) => p === app.bundle)).toEqual({ version: 1, ...app });
  });

  it("counts an app that's gone, or a broken file, as none", () => {
    writeDesktopApp(dir, app);
    expect(readDesktopApp(dir, () => false)).toBeNull();
    writeFileSync(desktopAppFile(dir), "{ not json");
    expect(readDesktopApp(dir, () => true)).toBeNull();
    expect(readDesktopApp(path.join(dir, "none"), () => true)).toBeNull();
  });

  it("opens a folder with open -a on macOS, else with the executable", () => {
    const found = { version: 1, ...app };
    expect(openCommand(found, "/w", "darwin")).toEqual({ command: "open", args: ["-a", app.bundle, "/w"] });
    expect(openCommand({ ...found, bundle: null, executable: "C:\\Folio\\Folio.exe" }, "C:\\w", "win32")).toEqual({ command: "C:\\Folio\\Folio.exe", args: ["C:\\w"] });
  });
});
