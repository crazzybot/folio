/**
 * whatsNew.ts — What's new in this release (docs/design/whats-new.md): the
 * CHANGELOG bundled at build time, and which releases to show when the app
 * starts after an upgrade.
 */

import changelog from "../../CHANGELOG.md?raw";
import { compareVersions, parseChangelog, releaseFor, releasesSince } from "../../packages/core/src/changelog";
import type { Release } from "../../packages/core/src/changelog";

export const APP_VERSION = __APP_VERSION__;

/** Where all the release notes are, for the panel's link. */
export const RELEASES_URL = "https://github.com/crazzybot/folio/releases";

/** The view state key of the last version whose notes were shown (or skipped, on a first run). */
export const LAST_SEEN_KEY = "whatsNew.lastSeenVersion";

let parsed: Release[] | null = null;

/** The bundled CHANGELOG's releases, newest first; parsed once. */
export function releases(): Release[] {
  parsed ??= parseChangelog(changelog);
  return parsed;
}

/** What Help → What's New in Folio shows: the running release, or the newest before it. */
export function currentReleases(all: readonly Release[] = releases(), current: string = APP_VERSION): Release[] {
  const release = releaseFor(all, current);
  return release === null ? [] : [release];
}

/**
 * The releases to show by themselves at startup (whats-new.md §3), given the
 * version last seen and whether this is a first run (no workspace has been
 * opened). Empty: show nothing. Either way the caller records `current`.
 */
export function releasesAtStartup(
  lastSeen: string | null,
  firstRun: boolean,
  all: readonly Release[] = releases(),
  current: string = APP_VERSION,
): Release[] {
  // A first install: the welcome page introduces Folio
  if (lastSeen === null) return firstRun ? [] : currentReleases(all, current);
  if (compareVersions(current, lastSeen) <= 0) return [];
  return releasesSince(all, lastSeen, current);
}
