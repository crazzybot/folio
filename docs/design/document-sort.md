# Sorting the Documents list

Status: implemented (2026-12-11), both phases.
Builds on [framework-presets.md](framework-presets.md) (a unit's parts
in their preset's order).

The Documents list shows each document by its title, but orders it by
its file name. In a folder of ADRs that's the same thing; in a folder of
specs or notes it isn't: "Sending notes" comes after "Request answers"
because the files are `sending-notes.md` and `request-answers.md`, and
the reader scans titles for a name that isn't where they look. The file
name is only on the document's hover card. Nor can the reader see what
changed lately, or what's waiting for review, without filtering.

A **Sort** menu beside **Group by folder** orders the documents by
title, by when they changed, by file name, or by status.

## Today

`buildDocumentTree` (`frontend/src/documentTree.ts`) puts folders first,
then documents, each in natural, case-insensitive order by name
(`Intl.Collator` with `numeric`: "v2" before "v10"). A spec-kit feature
or an OpenSpec change lists its parts in the preset's order. The flat
list (**Group by folder** off) uses the same order, by path; search
results are ordered by match.

## Decisions

| Question | Decision |
|---|---|
| The orders | **Title**, **Modified**, **File name**, **Status**. Status stays although the filter narrows to one status: sorted, a folder shows every document, with what's waiting together |
| The default | **File name**: today's order, so nothing moves until the reader asks |
| Where | A **Sort** button beside **Group by folder**, opening a menu of the four, the chosen one ticked |
| What it orders | The documents in each folder of the tree, and the whole flat list. Not search results, which stay by match |
| Folders | Stay by name, before the documents, in every order, **Modified** included: the tree keeps its shape, and only documents move |
| A framework's unit | Keeps its preset's order (spec, plan, tasks…): the order is the layout's meaning, not a sort |
| Kept | Across restarts, one order for the app, as **Group by folder** is (`readerPrefs.ts`, `folio.documentSort`); not per workspace |

## The orders

- **Title.** By the title the row shows, in the same natural order as
  names. A numbered document ("0007 Use SQLite", `docNumber.ts`) sorts
  by its number first, as its row shows it, so ADRs stay in sequence.
- **Modified.** The file changed most recently first. A tie (files
  written together by one commit or one checkout) falls back to the
  title.
- **File name.** Today's order.
- **Status.** By the status's place in the lifecycle (`KNOWN_STATUSES`
  in `status.ts`: draft, proposed, accepted, in-progress, implemented,
  deferred, rejected, deprecated, superseded), then the workspace's other
  statuses by name, then documents without a status; within one status,
  by title.

## Modified time

The scanner reads each file's `stat`, but the documents it gives the UI
carry no time they changed: `DocumentMeta.created` is the file's
`ctime`, which is the time the file's inode last changed, not when it
was created, and nothing reads it. **Modified** needs the file's
`mtime` in `DocumentMeta`, as `modified` (ISO-8601).

- **Scanner output.** `tests/fixtures/expected-scan.json` leaves out the
  times (they differ per checkout), so it doesn't change.
- **Updates.** A document saved while Folio is open is scanned again
  (the watcher), so its row moves under **Modified** as it's saved.
- **The demo** has no files: its documents get a fixed time per
  document from the demo bundle, so **Modified** still orders them.

## The menu

```
Documents          [⚲] [⫶] [Sort ▾] [Group]
                             ✓ Title
                               Modified
                               File name
                               Status
```

- The button shows the sort icon only; its `title` names the order
  ("Sorted by title"), and its `aria-label` is "Sort documents".
- **Modified** reads newest first; the others A to Z, or the lifecycle's
  order. No direction toggle for now: four rows keep the menu quick,
  and nothing yet needs oldest first or Z to A.
- Not in the Marks view, which has its own order.

## Platforms

The same on macOS, Windows and Linux, and in the live demo. Kept with
the view state (`view-state.json` in the desktop app, `localStorage` in
the demo).

## Phases

1. **Title**, **File name** and **Status**, the menu, and keeping the
   choice: all from what the list already has.
2. **Modified**: `modified` in the scanner's documents, and the demo's
   times.
