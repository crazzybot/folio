# Watching

How a change on disk reaches the screen: a document saved in an editor or
by an agent, marks written by the MCP server, an agent starting a review
loop, a git checkout, the settings file or custom CSS edited by hand. All
of it is in the main process; the frontend only subscribes. Design docs:
[reads.md](../design/reads.md), [git.md](../design/git.md),
[review-loop.md](../design/review-loop.md).

## Files

| File | Names worth knowing |
|---|---|
| `desktop/src/watcher.ts` | `watchWorkspace`, `watchMarks`, `isRelevant`, `DEBOUNCE_MS` |
| `desktop/src/main.ts` | `restartWatcher`, `notifyWorkspaceChanged`, `notifyMarksChanged`, `notifyReadsChanged`, `refreshGit` |
| `desktop/src/agents.ts` | `AgentTracker`, `RECHECK_MS` |
| `desktop/src/git.ts` | `GitTracker` |
| `desktop/src/settings.ts` | `watchSettings` |
| `desktop/src/customCss.ts` | `watchCustomCss` |
| `desktop/src/preload.ts` | `onWorkspaceChange` |
| `frontend/src/useDocuments.ts` | `useDocuments` |
| `frontend/src/useShownDocument.ts` | `useShownDocument` |
| `packages/core/src/marks.ts` | `changedOutside` |

## How data flows

```
fs.watch(workspace, recursive) → isRelevant (Markdown or a folder, not skipped) → 150 ms debounce
  → notifyWorkspaceChanged → "workspace:changed" to every window
      → useDocuments: list again;  useShownDocument: the open document again (same sha1 → no re-render)
      → useMarks, useReads: list again (documents may have moved)
  → refreshGit → GitTracker → "git:changed"

fs.watch(~/.folio/marks) → MarksStore.changedOutside(id)? → notifyMarksChanged → "marks:changed"
fs.watch(~/.folio/agents) + RECHECK_MS timer → AgentTracker → "agents:changed" (Live pill, agent panel)
```

The app's own writes notify directly (`notifyMarksChanged` after an IPC
handler writes, `notifyReadsChanged` after a read is recorded); the
watchers are for other processes.

## Rules

- **One workspace watcher.** `watchWorkspace` replaces the previous watch;
  call `restartWatcher` when the workspace or the skipped folders change.
- **Debounce, then reload whole.** An editor's save is several events. The
  frontend reloads the list and the open document, and keeps state when
  nothing changed (`useShownDocument` compares the content and `sha1`), so
  the scroll position and the marks' painting survive.
- **Ignore your own writes.** `watchMarks` asks `changedOutside` so a write
  by the app doesn't notify twice. A new watcher on a folder the app writes
  needs the same.
- **A watch can fail.** A missing or unreadable folder leaves the app
  working without live reload; never throw from a watcher's setup.
- **The newest request wins.** Reloads started by events can finish out of
  order: `useShownDocument` keeps a generation counter and drops the older
  results. Do the same in a new subscriber that fetches.

## Recipes

**A new kind of change pushed to the windows:**

1. `desktop/src/main.ts`: a `notify…` function that sends `"area:changed"`
   to every window that isn't destroyed.
2. `desktop/src/preload.ts`: an `onChange` subscription that returns its
   unsubscribe function.
3. `frontend/src/desktop.d.ts`: its type; then subscribe in a hook, and
   unsubscribe in the effect's cleanup.
4. The demo has no watchers: make sure the hook works without the event.

## Traps

- **Recursive `fs.watch` differs by platform.** CI runs the desktop tests
  (`desktop/test/watcher.test.ts`) on macOS only, so Windows and Linux
  behaviour isn't tested; a test that waits for an event needs a generous
  timeout.
- **Temp files are ignored by name.** `watchMarks` only counts files named
  `<record id>.json` (`isRecordId`), so a write's temp file doesn't fire.
- **A file name can be missing.** Some platforms report an event without
  one: `isRelevant` and `watchMarks` treat that as a change.
- **`marks:changed` reaches every window,** for the app's own writes too.
  Work started from it must not write marks again, or it loops.
- **Skipped folders are filtered twice:** in the scanner and in
  `isRelevant`. A change to how folders are skipped needs both.
