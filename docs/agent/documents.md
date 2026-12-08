# Documents

Finding the workspace's Markdown files, their IDs, titles and metadata;
reading one; which version the user last read; and full-text search.
Design docs: [reads.md](../design/reads.md) (new and changed documents),
[recent-documents.md](../design/recent-documents.md),
[frontmatter-metadata.md](../design/frontmatter-metadata.md). Rendering a
document is in [rendering.md](rendering.md); reacting to files changing on
disk in [watching.md](watching.md).

## Files

| File | Names worth knowing |
|---|---|
| `packages/core/src/scanner.ts` | `scanWorkspace`, `findDocument`, `stableId`, `DocumentMeta`, `scanAttachments`, `isServable`, `HEAD_SCAN_BYTES` |
| `packages/core/src/headings.ts` | `extractHeadings`, `splitFrontMatter`, `countTasks` |
| `packages/core/src/metadata.ts` | `extractMeta`, `Metadata` |
| `packages/core/src/settings.ts` | `DEFAULT_SKIP_DIRS`, `skipDirsSetting` |
| `packages/core/src/reads.ts` | `ReadsStore`, `hashFile`, `DocumentRead`, `MAX_READ_VERSIONS` |
| `packages/core/src/snapshots.ts` | `SnapshotStore`, `MAX_SNAPSHOT_BYTES` |
| `desktop/src/search.ts` | `searchWorkspace`, `searchContent`, `MIN_QUERY_LENGTH` |
| `frontend/src/useDocuments.ts` | `useDocuments` |
| `frontend/src/useReads.ts` | `useReads`, `useMarkReadWhenShown`, `READ_AFTER_MS` |
| `frontend/src/reads.ts` | `readStateOf`, `ReadState` |

The demo's side: `frontend/src/demo/source.ts` (the bundle, made by
`desktop/scripts/demo-bundle.mjs`), `frontend/src/demo/search.ts` and
`frontend/src/demo/reads.ts`. The fixtures: `tests/fixtures/workspace/`
and `tests/fixtures/expected-scan.json`.

## How data flows

```
scanWorkspace(workspace, { skipDirs, maxDepth })
  walk: no symlinked folders, skipped folder names pruned
  each file: the first HEAD_SCAN_BYTES → extractHeadings, splitFrontMatter, extractMeta
  → DocumentMeta { id: stableId(location), location, title, headings, meta, … } sorted by location
  → "documents:list" (IPC) → useDocuments → the sidebar, App.tsx

"documents:content"(id) → findDocument: the index from the last scan, rescan on a miss
  → isServable (still Markdown, not skipped, inside the workspace) → the text + sha1

ReadsStore (~/.folio/reads/<record id>.json) ← "reads:mark" once shown READ_AFTER_MS
  SnapshotStore (~/.folio/snapshots/<sha1>.gz): the text that was read, for the changes card
```

## Rules

- **The document ID is part of every link.** It's `stableId` of the
  workspace-relative path with `/` separators. `expected-scan.json` pins
  IDs, titles and their order; change it only when the scanning rules
  change on purpose, and say why in the PR.
- **Reads and marks share the record ID** (`recordId` of the real path,
  see [marks.md](marks.md)), not the document ID: they follow the file
  whichever folder is opened.
- **Read only the head.** The scanner reads `HEAD_SCAN_BYTES` of each file;
  only `findDocument` reads a whole one. Keep the scan cheap: it runs on
  every change in the workspace.
- **Check before serving.** A path from the index or the renderer goes
  through `isServable` (or the same checks), because a file can turn into
  a symlink pointing outside the workspace after the scan.
- **A version read before counts as read.** Reads are keyed by the SHA-1 of
  the bytes, so switching branches back doesn't mark documents unread.

## Recipes

**A new field on `DocumentMeta`:**

1. `packages/core/src/scanner.ts` (or `metadata.ts` for a front matter
   key), with a test in `packages/core/test/`.
2. Regenerate `tests/fixtures/expected-scan.json` only if the field is in
   it, and say so in the PR.
3. `frontend/src/types.ts`: the same field (the frontend keeps its own
   copy of the types).
4. `desktop/scripts/demo-bundle.mjs` builds the demo's list with the same
   scanner; check the demo shows it.

**A change to search:** `desktop/src/search.ts` and
`frontend/src/demo/search.ts` together. `desktop/test/demoSearch.test.ts`
runs both on the same inputs.

## Traps

- **Search is written twice.** The demo's copy mirrors the desktop app's;
  the shared test is the only thing that keeps them equal.
- **`findDocument`'s index is module state**, keyed by the workspace and
  scan options. A scan with other options replaces it.
- **Skipped folders are names, not paths:** `node_modules` is skipped at
  any depth. `skipDirsSetting` also upgrades the previous default list.
- **The first listing of a workspace records everything as read** (the
  baseline),
  so a test that expects "new" must record a baseline first.
