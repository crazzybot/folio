# Marks

Highlights, notes, bookmarks and the note on the document as a whole, with
their threads of replies. Stored per document in `~/.folio/marks`, anchored
in the rendered text, painted with the CSS Custom Highlight API. The rules
for each are in the design docs: [marks.md](../design/marks.md) (model and
storage), [note-lifecycle.md](../design/note-lifecycle.md) (states),
[placing-notes.md](../design/placing-notes.md) (after edits),
[document-notes.md](../design/document-notes.md),
[agent-notes.md](../design/agent-notes.md),
[passage-threads.md](../design/passage-threads.md). Sending notes to an
agent is in `review-loop.md`.

## Files

| File | Names worth knowing |
|---|---|
| `packages/core/src/markTypes.ts` | `Highlight`, `Bookmark`, `DocumentNote`, `Reply`, `Round`, `NOTE_STATES` |
| `packages/core/src/marks.ts` | `MarksStore`, `recordId`, `listMarks`, `relinkUnedited`, `refreshed`, `MarkError`, `VERSION` |
| `desktop/src/main.ts` | `markedDocument`, `assertMissingRecord`, `notifyMarksChanged` |
| `frontend/src/types.ts` | `Highlight`, `Bookmark`, `DocumentNote`, `TextAnchor` |
| `frontend/src/api.ts` | `desktopSource`, `unavailableSource` |
| `frontend/src/useMarks.ts` | `useMarks` |
| `frontend/src/textModel.ts` | `buildTextModel` |
| `frontend/src/anchoring.ts` | `describeSpan`, `locateAnchor` |
| `frontend/src/components/MarksLayer.tsx` | `CSS.highlights` |
| `frontend/src/sending.ts` | `stateOf`, `loopKind`, `isCounted`: feedback or private, and the state in the loop |

The views list marks from their own modules: `frontend/src/marksView.ts`
(the **Marks** view), `frontend/src/documentMarks.ts` (the **Marks**
drop-down), `frontend/src/bookmarks.ts` (the bookmarks menu) and
`frontend/src/threads.ts` (replies, read or not).

## How data flows

```
selection in <article>
  → buildTextModel → describeSpan        quote + prefix/suffix + offsets, in rendered text
  → useMarks → api.ts → DataSource
      desktop: preload → "marks:highlight-add" → markedDocument(docId) → MarksStore
                 → ~/.folio/marks/<recordId>.json → notifyMarksChanged → every window reloads
      demo:    DemoMarks → localStorage
  → MarksLayer: locateAnchor on each render → CSS.highlights
```

The MCP server (`packages/mcp/src/folio.ts`) opens its own `MarksStore` on
the same folder: `listMarks` to read notes, `reply` and `addAgentNotes` to
write. The app sees those writes through `watchMarks`, which ignores its
own writes with `MarksStore.changedOutside`.

## Rules

- **One record per document, keyed by `recordId`** (SHA-1 of the
  normalised real path), not by the document ID. Marks follow a file
  whichever folder is opened.
- **Every change is read, modify, write**, one at a time (`serially`), saved
  by temp file and rename. Several processes write the same folder, so
  never write a record any other way.
- **Records are refused, never repaired.** A damaged file, or one with a
  newer `version`, throws `MarkError(409)` and is left on disk.
- **The core validates every field it stores.** IPC bodies are `unknown`.
  `newHighlight` and `updateHighlight` copy only the keys they know, so a
  key you add in the frontend is dropped quietly until the core accepts it.
- **Fields are optional and added, not renamed.** `refreshed` and
  `updateHighlight` spread the stored objects, so an older build keeps
  fields it doesn't know. Renaming or removing a field needs `VERSION`
  raised, which makes older builds refuse the record.
- **Anchors are in rendered text.** The quote decides; offsets are a hint.
  `buildTextModel` leaves out buttons, Mermaid, KaTeX and anything with
  `data-marks-skip`. Text Folio adds to the article must be left out the
  same way, or every anchor after it shifts.
- **An empty record is deleted** (`hasMarks`): no file means no marks.
- **Missing documents** (`listMarks`): marks move by themselves only to the
  one unmarked document with the same content; otherwise one with the same
  file name is suggested. Never for a file on another branch.

## Recipes

**A new field on a highlight** (the same steps fit a bookmark or the
document's note):

1. `packages/core/src/markTypes.ts`: the field, optional, with a comment.
2. `packages/core/src/marks.ts`: validate it in `newHighlight` or
   `updateHighlight` (and keep it in `relink`'s merge if it needs care).
   Test in `packages/core/test/marks.test.ts`.
3. `frontend/src/types.ts`: the same field. The frontend keeps its own copy
   of the types; nothing checks that the two agree.
4. `frontend/src/dataSource.ts`: `NewHighlight` or `HighlightChanges`, if the
   UI sets it.
5. `frontend/src/demo/marks.ts`: `DemoMarks` stores it the same way. Test in
   `frontend/src/demo/marks.test.ts`.
6. If the agent should see it: `formatReviewNotes` in
   `packages/core/src/reviewNotes.ts`, and the MCP server's tests.
7. `docs/design/marks.md` §2 shows the record: update it.

**A new action on marks** (a new IPC call): the recipe in
[index.md](index.md#recipe-a-new-ipc-call), with `notifyMarksChanged`
after the write, and the action in `useMarks.ts`.

**Something new painted in the text**: a layer in `MarksLayer.tsx` with
its `::highlight(folio-mark-…)` rule in `frontend/src/index.css`, using
the design tokens.

## Traps

- **Types in two places.** `frontend/src/types.ts` doesn't import
  `markTypes.ts`. A field added to one side compiles and is lost on the
  other.
- **Limits in two places.** `MAX_ROUNDS` and `VERSION` are in both
  `packages/core/src/marks.ts` and `frontend/src/demo/marks.ts`.
- **The demo doesn't validate** and never has missing documents. A feature
  can work in the demo and be refused by the core, or the reverse: test
  both.
- **`marks:changed` fires for the app's own writes too**, and on every
  window. Don't start work from it that would write marks again.
- **`updated` changes only on a user's edit.** Placing a passage
  (`section`, `replacement`) keeps it, so it doesn't look new.
- **A new note text reopens the note**: `updateHighlight` sets `state` to
  open unless the same call sets it.
