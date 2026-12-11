import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compareVersions, parseChangelog, releaseFor, releasesSince } from "../src/changelog";

const TEXT = `# Changelog

Intro.

## [Unreleased]

### Added

- Not released yet.

## [0.2.1] — 2026-12-11

### Fixed

- A fix.

## [0.2.0] — 2026-12-10

### Added

- **Approve** asks the agent for the next step. It runs
  the project's command.

  A second paragraph.
- Another one.

### Changed

- Something changed.

### Fixed

## [0.1.0]

First release: macOS,
Windows and Linux.

[0.2.0]: https://example.com/compare
[0.1.0]: https://example.com/tag
`;

describe("parseChangelog", () => {
  const releases = parseChangelog(TEXT);

  it("reads the releases newest first, without Unreleased", () => {
    expect(releases.map((r) => r.version)).toEqual(["0.2.1", "0.2.0", "0.1.0"]);
    expect(releases.map((r) => r.date)).toEqual(["2026-12-11", "2026-12-10", null]);
  });

  it("keeps each bullet whole, its lines joined back, and drops empty sections", () => {
    const release = releases[1]!;
    expect(release.sections.map((s) => s.title)).toEqual(["Added", "Changed"]);
    expect(release.sections[0]!.items).toEqual([
      "**Approve** asks the agent for the next step. It runs\nthe project's command.\n\nA second paragraph.",
      "Another one.",
    ]);
  });

  it("reads the project's own CHANGELOG", () => {
    const own = parseChangelog(readFileSync(path.join(__dirname, "../../../CHANGELOG.md"), "utf8"));
    expect(own.length).toBeGreaterThan(10);
    for (const release of own) {
      expect(release.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(release.sections.length > 0 || release.summary !== "").toBe(true);
      for (const section of release.sections) for (const item of section.items) expect(item.startsWith("- ")).toBe(false);
    }
  });
});

describe("versions", () => {
  const releases = parseChangelog(TEXT);

  it("keeps a release's summary paragraph, without the links at the end", () => {
    expect(releases[2]!.summary).toBe("First release: macOS,\nWindows and Linux.");
    expect(releases[1]!.summary).toBe("");
  });

  it("compares versions by number", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("0.2.0", "0.2.0")).toBe(0);
    expect(compareVersions("0.2.0-beta", "0.2.0")).toBe(0);
  });

  it("gives every release since the last seen, up to the running one", () => {
    expect(releasesSince(releases, "0.1.0", "0.2.1").map((r) => r.version)).toEqual(["0.2.1", "0.2.0"]);
    expect(releasesSince(releases, "0.1.0", "0.2.0").map((r) => r.version)).toEqual(["0.2.0"]);
    expect(releasesSince(releases, "0.2.1", "0.2.1")).toEqual([]);
    expect(releasesSince(releases, "0.3.0", "0.2.1")).toEqual([]);
  });

  it("finds the running release, or the newest before it", () => {
    expect(releaseFor(releases, "0.2.0")?.version).toBe("0.2.0");
    expect(releaseFor(releases, "0.2.5")?.version).toBe("0.2.1");
    expect(releaseFor(releases, "0.0.1")).toBeNull();
  });
});
