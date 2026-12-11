/**
 * changelog.ts — CHANGELOG.md as releases, for What's new in this release
 * (docs/design/whats-new.md): each version's date and its sections
 * (Added, Changed, Fixed) with their bullets, as Markdown.
 *
 * The frontend imports this file: no Node imports.
 */

export interface ChangelogSection {
  /** "Added", "Changed", "Fixed"… as the CHANGELOG names it. */
  title: string;
  /** Each bullet's Markdown, without the "- " and with its lines joined back. */
  items: string[];
}

export interface Release {
  /** "0.18.0". */
  version: string;
  /** "2026-12-10"; null when the heading has none. */
  date: string | null;
  /** The paragraph under the heading, before any section ("First release: …"); "" when none. */
  summary: string;
  sections: ChangelogSection[];
}

// "## [0.18.0] — 2026-12-10", with any dash, or none and no date
const RELEASE = /^## \[(\d+\.\d+\.\d+)\](?:\s*[—–-]\s*(\d{4}-\d{2}-\d{2}))?\s*$/;
const SECTION = /^### (.+?)\s*$/;
const BULLET = /^[-*] (.*)$/;
// The compare links at the end of the file: "[0.18.0]: https://…"
const LINK_DEFINITION = /^\[[^\]]+\]:\s/;

/**
 * The releases in `text`, newest first as the file has them. Unreleased and
 * anything before the first release heading are left out.
 */
export function parseChangelog(text: string): Release[] {
  const releases: Release[] = [];
  let release: Release | null = null;
  let section: ChangelogSection | null = null;
  let item: string[] | null = null;

  const endItem = () => {
    if (item !== null && section !== null) section.items.push(item.join("\n").trim());
    item = null;
  };

  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("## ")) {
      endItem();
      const match = RELEASE.exec(line);
      release = match === null ? null : { version: match[1] ?? "", date: match[2] ?? null, summary: "", sections: [] };
      if (release !== null) releases.push(release);
      section = null;
      continue;
    }
    if (release === null || LINK_DEFINITION.test(line)) continue;
    const heading = SECTION.exec(line);
    if (heading !== null) {
      endItem();
      section = { title: heading[1] ?? "", items: [] };
      release.sections.push(section);
      continue;
    }
    if (section === null) {
      release.summary = (release.summary === "" ? line : `${release.summary}\n${line}`).trim();
      continue;
    }
    const bullet = BULLET.exec(line);
    if (bullet !== null) {
      endItem();
      item = [bullet[1] ?? ""];
    } else if (item !== null && (line.startsWith("  ") || line.trim() === "")) {
      // A bullet's continuation: its lines are indented under it
      (item as string[]).push(line.trim() === "" ? "" : line.slice(2));
    } else if (line.trim() !== "") {
      endItem();
    }
  }
  endItem();
  for (const r of releases) r.sections = r.sections.filter((s) => s.items.length > 0);
  // A release with nothing in it (Unreleased-like leftovers) isn't worth showing
  return releases.filter((r) => r.summary !== "" || r.sections.length > 0);
}

/** Compare two "x.y.z" versions: negative when `a` is older. Anything after a "-" is ignored. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.split("-")[0]!.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * The releases to show after an upgrade from `lastSeen` to `current`: those
 * newer than `lastSeen`, up to and including `current`, newest first. Empty
 * when nothing is newer (the same version, or a downgrade).
 */
export function releasesSince(releases: readonly Release[], lastSeen: string, current: string): Release[] {
  return releases.filter((r) => compareVersions(r.version, lastSeen) > 0 && compareVersions(r.version, current) <= 0);
}

/** The release for `current`, or else the newest one before it (a build from a branch). */
export function releaseFor(releases: readonly Release[], current: string): Release | null {
  return releases.find((r) => compareVersions(r.version, current) <= 0) ?? null;
}
