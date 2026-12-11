# What's new in this release

Status: implemented.

An update installs itself and Folio restarts, but nothing says what
changed. The new features (**Approve**, **This Round…**, the welcome
page) wait for the user to stumble on them, or to read the CHANGELOG on
GitHub. A panel with the release's changes, shown once after an upgrade
and from the Help menu, closes that gap.

## Decisions

| Question | Decision |
|---|---|
| What it shows | The release's section of `CHANGELOG.md`, as written: it's already in the user's words, names the UI in bold and is reviewed with each PR. No second text to keep in step |
| After an upgrade | Shown once, on the first launch of a newer version, over the window (decided 2026-12-11: the panel itself, not a notice that opens it, for patch releases too). Every version since the one last seen, newest first, so an update that skips releases shows them all |
| A first install | Not shown: the welcome page (first-run.md) introduces Folio. The version is recorded, so the next upgrade shows only what's new since |
| On demand | **Help → What's New in Folio**, on every platform, and nowhere else (decided 2026-12-11). macOS's About panel is the system's and can't hold a button, and a second menu item doing the same isn't worth it |
| The panel | A dialog, as **This Round…** is: the changes, a link to the full release notes, and **Close** |
| The live demo | No: it has no upgrades. It could show the latest release from the Help button later |

## 1. The panel

```
┌ What's new in Folio 0.18 ──────────────────────────────────── × ┐
│ 10 December 2026                                                │
│                                                                 │
│ Added                                                           │
│ • Folio reads spec-kit and OpenSpec folders. A spec-kit feature │
│   or an OpenSpec change is one row in the Documents list, …     │
│ • **Approve** at the end of a feature's or change's line …      │
│ • The first launch shows **Welcome to Folio** …                 │
│                                                                 │
│ Changed                                                         │
│ • …                                                             │
│ ▸ Fixed (4)                                                     │
│ ─────────────────────────────────────────────────────────────── │
│ ▸ 0.17.0 · 8 December                                           │
│                                                                 │
│ All release notes ↗                                     [Close] │
└─────────────────────────────────────────────────────────────────┘
```

- **Title**: "What's new in Folio 0.18" for the version running. With
  several versions since the last seen, the newest is open and the
  others are collapsed rows under it, each opening in place.
- **Sections** in the CHANGELOG's order: **Added** and **Changed** open,
  **Fixed** collapsed with its count: fixes matter less to someone
  scanning for what's new.
- **Bullets** are shown whole (decided 2026-12-11), as Markdown,
  rendered with the same sanitized renderer as documents (no raw HTML). Links open in the browser.
- **All release notes** opens the GitHub Releases page.
- **Close**, Escape or ×. The dialog scrolls inside itself; it's at most
  the window's height less a margin.
- **Not over another dialog.** After an upgrade it waits until the
  window shows a workspace or the welcome page, and doesn't open over
  the folder dialog or a sheet.

## 2. Where the text comes from

`CHANGELOG.md` is bundled with the frontend at build time, parsed into
versions, dates, sections and bullets by a small parser in
`packages/core/src/changelog.ts` (no Node imports, so the frontend can
use it), with a test against the real file. Nothing is fetched: the app
shows the notes of the version it is, offline too.

- The `## [Unreleased]` section is skipped: a dev build shows the last
  release.
- A version with no section (a build from a branch) shows nothing after
  an upgrade, and the Help menu item opens the latest section there is.

## 3. When it opens by itself

The app keeps `lastSeenVersion` in its view state (`viewState.ts`,
userData, key `whatsNew.lastSeenVersion`): not in `settings.json`, since
it isn't a preference.

| At launch | Does |
|---|---|
| No `lastSeenVersion`, first run (no workspace open: the welcome page) | Records the version, shows nothing |
| No `lastSeenVersion`, a workspace in the settings (an upgrade from a version before this feature) | Shows the current version only |
| `lastSeenVersion` older than the running version | Shows every version after it, up to the running one |
| The same or newer (a downgrade) | Nothing |

`lastSeenVersion` is written when the panel opens, so a crash or quit
before **Close** doesn't show it again forever.

## 4. Writing the CHANGELOG for it

The panel makes the CHANGELOG user-facing in the app, so its bullets are
read there first. CONTRIBUTING's changelog rules stay as they are
(short, plain, UI in bold), with one more: each bullet's first sentence
says what the user gets, since that's what someone scanning the panel
reads.

## Phases

1. The parser and its test; the dialog; **Help → What's New in Folio**.
2. Opening once after an upgrade, with `lastSeenVersion`.

## Where it is

- `packages/core/src/changelog.ts`: `parseChangelog` (versions, dates,
  a release's summary paragraph, sections, bullets), `compareVersions`,
  `releasesSince`, `releaseFor`. Tested against the real CHANGELOG.
- `frontend/src/whatsNew.ts`: the CHANGELOG imported with `?raw`, the
  version from `package.json` (`__APP_VERSION__`, vite.config.ts), and
  `releasesAtStartup` (§3).
- `frontend/src/components/WhatsNewDialog.tsx`: the panel. Opened from
  `App.tsx`, at startup and on the `whats-new` menu command, which the
  Help menu's item sends (`buildMenu` in `desktop/src/main.ts`).

## Platforms

Desktop: macOS, Windows, Linux alike.
