# Smaller downloads

Status: in-progress: phase 1 of 3 (2026-12-22).

Folio's downloads are 116–128 MB on every platform (0.22.0). For an app
that reads Markdown, that's large, and it's the first thing people
compare with small native readers. This design makes the downloads
smaller without changing the app.

## Where the size is

Measured on the 0.22.0 Apple Silicon build (`Folio-0.22.0-arm64-mac.zip`,
unpacked):

| Part | Unpacked | Compressed (gzip) |
|---|---|---|
| Electron (`Electron Framework.framework`) | 261 MB | 112 MB |
| Of which: Chromium languages other than English | 8.7 MB | 2.3 MB |
| `app.asar`: our code, renderer, `electron-updater` | 11 MB | 3.5 MB |
| `app.asar.unpacked`: `node-pty` | 2.8 MB | 0.9 MB |
| `LICENSES.chromium.html`, icon, sample | 7 MB | 1 MB |
| **Folio.app** | **282 MB** | **~119 MB** |

Electron is 95% of the download. Our own code, Mermaid and KaTeX
included, is under 5 MB compressed. Trimming our code or dependencies
changes almost nothing. What makes a difference is how the whole is
compressed.

The same app, packed in other formats:

| Format | Size | Note |
|---|---|---|
| DMG `UDZO` (zlib, level 9): today's release | 121 MB | electron-builder's default |
| DMG `ULFO` (lzfse) | 121.5 MB | faster to open, no smaller |
| DMG `ULMO` (lzma) | **94.6 MB** | macOS 10.15+; Electron 45 needs 12+ already |
| `tar` + `xz -6`, for comparison | 83.7 MB | what LZMA can do with the whole |

## Decisions

| Question | Decision |
|---|---|
| macOS DMG | `ULMO` (lzma). 121 → ~95 MB, measured. Opening the DMG takes a second or two longer, once |
| How, given electron-builder | electron-builder's `dmg.format` doesn't accept `ULMO`. It builds an uncompressed DMG (`UDRO`), and an `artifactBuildCompleted` hook converts it with `hdiutil convert -format ULMO` before upload |
| The DMG in the updater's files | `dmg.writeUpdateInfo: false`. The updater on macOS only downloads the `.zip`, and the hook changes the DMG after its hash and blockmap are computed, so leaving it out of `latest-mac.yml` keeps that file correct |
| The macOS `.zip` (updates) | Unchanged: zip can't use LZMA, and the updater needs it |
| Windows installer and AppImage | `compression: "maximum"`: LZMA for NSIS, xz/zstd for the AppImage. Measured in CI first (phase 2): adopted if the installer still installs in a few seconds |
| Chromium languages | `electronLanguages: ["en"]` (phase 3). Folio's UI is English only; saves ~2.3 MB, and macOS's own menu items (Services, Hide) show in English for everyone |
| Our code and dependencies | No change. Under 5 MB compressed in all |

## Phase 1: the macOS DMG

In `desktop/package.json`, under `build`:

```json
"dmg": { "format": "UDRO", "writeUpdateInfo": false },
"artifactBuildCompleted": "scripts/compress-dmg.js"
```

`desktop/scripts/compress-dmg.js` runs for each artifact. For a `.dmg` it
runs `hdiutil convert <dmg> -format ULMO -o <tmp>`, then moves `<tmp>` over
the original. Other artifacts pass through. electron-builder uploads after
the hook, so the release gets the converted file.

Nothing changes in signing: the app inside is signed and notarized
before the DMG is made, and the DMG itself isn't signed today.

Built: an unsigned arm64 build of 0.22.0 gave a 94.3 MB DMG (285.6 MB
before conversion, 121 MB with `UDZO`). It mounts, the app runs from it,
and `latest-mac.yml` lists only the zip.

Check before merging: build with `npm run dist:mac` without signing
(`CSC_IDENTITY_AUTO_DISCOVERY=false`, notarization off), open the DMG,
drag Folio to Applications, launch it; `latest-mac.yml` lists only the
zip. After the next release, check one update from the previous version.

## Phase 2: Windows and Linux

Set `compression: "maximum"` (top level of `build`) on a branch, and let
the CI `package` job build the installer and the AppImage (`--publish
never`, not `--dir`, for this branch). Compare size and install time
with 0.22.0's. Keep it if the installer is clearly smaller and still
installs in a few seconds. NSIS's differential updates use a blockmap of
the installer and work with any compression.

Note: `compression: "maximum"` would also switch the DMG to `UDBZ`; the
explicit `dmg.format` from phase 1 keeps it at `UDRO` before conversion.

## Phase 3: English only

`electronLanguages: ["en"]`. Small (~2.3 MB), so it waits for the first
two phases, and goes in only if nothing in the app shows a Chromium
string in another language that a user relies on (spellcheck isn't on;
dates and numbers come from ICU, not from these files).

## Not doing

- **Shrinking our own code or dependencies** (Mermaid's layout engine is
  the largest at 1.4 MB unpacked): the whole of it is under 5 MB
  compressed.
- **One universal macOS build**: separate arm64 and x64 builds are already
  half its size.
