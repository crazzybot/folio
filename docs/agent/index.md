# Folio's code, for coding agents

Read this before designing a change or fixing a bug, then the file for the
subsystem you're working on. It tells you where things are, what must stay
true, and what a change touches. It doesn't replace reading the files you
change. Why it exists, and how to keep it current:
[design/agent-layer.md](../design/agent-layer.md).

**Keep it current.** When your change moves, renames or deletes something
named here, or changes a rule or a recipe, update this map in the same pull
request. `node scripts/check-agent-docs.mjs` checks that the paths and
names still exist.

## Subsystems

| File | Covers |
|---|---|
| [marks.md](marks.md) | Highlights, bookmarks, the document's note, threads; storing, anchoring, painting; moved documents |
| [rendering.md](rendering.md) | Markdown to React: plugins, sanitizing, links, math, Mermaid, front matter |
| [review-loop.md](review-loop.md) | Sending notes, rounds, the MCP server's tools, agents' presence and stop files |
| [documents.md](documents.md) | The scanner, document IDs, reads and snapshots, search |
| [watching.md](watching.md) | File watchers and how a change reaches the screen |
| [git.md](git.md) | Read-only git: branches, changed documents, marks on other branches |
| [agent-panel.md](agent-panel.md) | The terminal view, the pty, launching the agent |
| [app-shell.md](app-shell.md) | `App.tsx`, the sidebars, the document bar and toolbar, drop-downs, menus, settings |

## The big picture

```
 desktop/src/main.ts (Electron main)          packages/mcp (run by the agent, stdio)
   scanner, MarksStore, ReadsStore, git,        Folio class over the same core
   watchers, IPC handlers, app:// + CSP                       │
        ▲ invoke              │ "marks:changed" …             │
        │ window.markdownApi  ▼                               │
 desktop/src/preload.ts ── frontend/src (React)               │
                            api.ts → DataSource               │
                              desktop: IPC                    │
                              demo: frontend/src/demo/        │
        │                                                     │
        └──────────────► ~/.folio ◄───────────────────────────┘
                          marks/<record id>.json
                          reads/, snapshots/, agents/<pid>.json, <pid>.stop
```

- `packages/core/src` is **source, not a package**: the desktop app, the
  MCP server and the frontend import it by relative path
  (`../../packages/core/src/marks`). It has no build of its own.
- The app and the MCP servers **never talk to each other**. They read and
  write files in `~/.folio` (atomic rename) and watch them.
- The frontend has **two data sources** behind one interface, `DataSource`
  in `frontend/src/dataSource.ts`: the desktop app's IPC, and the live
  demo's bundle with marks in `localStorage`. `frontend/src/api.ts` picks
  one at startup (`import.meta.env.MODE === "demo"`).

## Rules everywhere

- **The workspace is read-only.** Nothing writes under the opened folder.
  What Folio keeps goes in `~/.folio` (`defaultDataDir` in
  `packages/core/src/marks.ts`) or Electron's `userData` (`settings.json`).
- **Two IDs for a document.** The document ID is `stableId` of the
  workspace-relative path (`packages/core/src/scanner.ts`): used in URLs
  (`/doc/<id>`) and IPC, and pinned by `tests/fixtures/expected-scan.json`.
  The record ID is `recordId` of the real path (`packages/core/src/marks.ts`):
  names the marks and reads files, the same whichever folder is open. IPC
  handlers take a document ID and turn it into a path with `markedDocument`
  in `desktop/src/main.ts`.
- **Two ways to place a passage.** The frontend anchors a highlight in the
  rendered text (`frontend/src/anchoring.ts`). Agents work in source lines.
  `packages/core/src/sourceMap.ts` maps between them (`locateInSource`,
  `findPassage`).
- **Core files the frontend imports have no Node imports**:
  `reviewNotes.ts`, `frontMatter.ts`, `sections.ts`, `metadata.ts`,
  `headings.ts`, `agentNews.ts`, `sourceMap.ts`, `markTypes.ts`. Adding
  `fs` or `path` to one breaks the frontend build.
- **Markdown is untrusted.** It's sanitized in
  `frontend/src/components/MarkdownViewer.tsx` (`rehype-sanitize`), and
  `CONTENT_SECURITY_POLICY` in `desktop/src/main.ts` is the second layer.
  The windows run with `sandbox: true`. Don't loosen any of these without
  a reason stated in the pull request.
- **The demo behaves like the app.** A change to what `DataSource` does
  goes in both `frontend/src/api.ts` (`desktopSource`) and
  `frontend/src/demo/`. Check it in the demo too (`npm run dev:demo`).
- **IPC handlers trust nothing.** Each calls `assertTrustedSender` first and
  takes its arguments as `unknown`, checking each one.

## Recipe: a new IPC call

For example, a new action on marks. The same steps fit `reads:*` and the
others.

1. The work, in the core (`packages/core/src/`), with a test in
   `packages/core/test/`.
2. `desktop/src/main.ts`: `ipcMain.handle("area:action", …)`, calling
   `assertTrustedSender`, checking arguments, and telling windows what
   changed (`notifyMarksChanged`).
3. `desktop/src/preload.ts`: expose it on `window.markdownApi`.
4. `frontend/src/desktop.d.ts`: its type on `window.markdownApi`.
5. `frontend/src/dataSource.ts`: add it to `DataSource`.
6. `frontend/src/api.ts`: `desktopSource`, `unavailableSource`, and an
   exported function the UI calls.
7. `frontend/src/demo/`: the demo's version, with a test.
8. The hook or component that uses it (for marks, `frontend/src/useMarks.ts`).

## Checks

The commands are in the root `CLAUDE.md`. A change to `packages/core`
needs the frontend's, the desktop app's and the MCP server's checks too.
A change you can see in the app: run the `verify-desktop` skill before
saying it works.
