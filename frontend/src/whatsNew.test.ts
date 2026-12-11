import { describe, expect, it } from "vitest";
import type { Release } from "../../packages/core/src/changelog";
import { APP_VERSION, currentReleases, releases, releasesAtStartup } from "./whatsNew";

const release = (version: string): Release => ({ version, date: null, summary: "", sections: [] });
const ALL = [release("0.18.0"), release("0.17.0"), release("0.16.0")];

describe("releasesAtStartup", () => {
  it("shows nothing on a first run", () => {
    expect(releasesAtStartup(null, true, ALL, "0.18.0")).toEqual([]);
  });

  it("shows the running release after an upgrade from a version before the panel", () => {
    expect(releasesAtStartup(null, false, ALL, "0.18.0").map((r) => r.version)).toEqual(["0.18.0"]);
  });

  it("shows every release since the last seen", () => {
    expect(releasesAtStartup("0.16.0", false, ALL, "0.18.0").map((r) => r.version)).toEqual(["0.18.0", "0.17.0"]);
  });

  it("shows nothing for the same version or a downgrade", () => {
    expect(releasesAtStartup("0.18.0", false, ALL, "0.18.0")).toEqual([]);
    expect(releasesAtStartup("0.18.0", false, ALL, "0.17.0")).toEqual([]);
  });
});

describe("the bundled CHANGELOG", () => {
  it("has the running version's release, or one before it", () => {
    expect(releases().length).toBeGreaterThan(0);
    expect(currentReleases()).toHaveLength(1);
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });
});
