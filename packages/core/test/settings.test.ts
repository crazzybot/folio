import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_SKIP_DIRS,
  readSharedSettings,
  reviewIntroSetting,
  sharedSettingsPatch,
  sharedSettingsPath,
  sharedSettingsView,
  writeSharedSettings,
} from "../src/settings";

describe("reviewIntroSetting", () => {
  it("gives the saved wording, null when turned off, undefined for the default", () => {
    expect(reviewIntroSetting({})).toBeUndefined();
    expect(reviewIntroSetting({ reviewIntro: "  " })).toBeUndefined();
    expect(reviewIntroSetting({ reviewIntro: "Notes on {documents}:" })).toBe("Notes on {documents}:");
    expect(reviewIntroSetting({ reviewIntroOn: false, reviewIntro: "Notes:" })).toBeNull();
    // Malformed: the default
    expect(reviewIntroSetting({ reviewIntroOn: "no", reviewIntro: 3 })).toBeUndefined();
  });
});

describe("shared settings", () => {
  let dir = "";
  let dataDir = "";
  let appFile = "";
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "folio-settings-"));
    dataDir = path.join(dir, ".folio");
    appFile = path.join(dir, "app-settings.json");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("copies the shared keys from the desktop's file once, and only those", () => {
    writeFileSync(appFile, JSON.stringify({ workspace: "/x", skipDirs: [".git", "dist"], theme: "dark", agentPanelReviewLoop: true }));
    expect(readSharedSettings(dataDir, appFile)).toEqual({ skipDirs: [".git", "dist"], theme: "dark" });
    expect(JSON.parse(readFileSync(sharedSettingsPath(dataDir), "utf8"))).toEqual({ skipDirs: [".git", "dist"], theme: "dark" });
    // Later changes to the desktop's file aren't copied again: the shared file is the one
    writeFileSync(appFile, JSON.stringify({ theme: "light" }));
    expect(readSharedSettings(dataDir, appFile)).toEqual({ skipDirs: [".git", "dist"], theme: "dark" });
  });

  it("starts empty without either file, and gives the defaults", () => {
    expect(readSharedSettings(dataDir, appFile)).toEqual({});
    expect(existsSync(sharedSettingsPath(dataDir))).toBe(true);
    expect(sharedSettingsView({})).toEqual({
      skipDirs: [...DEFAULT_SKIP_DIRS],
      maxDepth: null,
      frameworks: true,
      reviewIntroOn: true,
      reviewIntro: "",
      theme: "system",
      editor: null,
      defaultSkipDirs: DEFAULT_SKIP_DIRS,
    });
  });

  it("reads a half-saved file as null, so the caller keeps what it had", () => {
    readSharedSettings(dataDir, appFile);
    writeFileSync(sharedSettingsPath(dataDir), "{ \"theme\": ");
    expect(readSharedSettings(dataDir, appFile)).toBeNull();
  });

  it("writes shared keys over the saved ones, keeping the rest", () => {
    writeFileSync(appFile, JSON.stringify({ editor: "code" }));
    writeSharedSettings(dataDir, { theme: "light", workspace: "/not-shared" }, appFile);
    expect(readSharedSettings(dataDir, appFile)).toEqual({ editor: "code", theme: "light" });
  });

  it("checks a page's change as the settings panel does", () => {
    expect(sharedSettingsPatch({ theme: "dark", maxDepth: 2, editor: "  code  ", skipDirs: [".git", " "] })).toEqual({
      theme: "dark",
      maxDepth: 2,
      editor: "code",
      skipDirs: [".git"],
    });
    expect(sharedSettingsPatch({ maxDepth: null, editor: "" })).toEqual({ maxDepth: null, editor: null });
    expect(() => sharedSettingsPatch({ theme: "blue" })).toThrow("Theme");
    expect(() => sharedSettingsPatch({ maxDepth: 0 })).toThrow("maxDepth");
    expect(() => sharedSettingsPatch({ workspace: "/x" })).toThrow("Not a setting");
    expect(() => sharedSettingsPatch([])).toThrow("Expected settings");
  });
});
