# Folio's code, for coding agents

Read this before designing a change or fixing a bug. It says what no
single file says: how the packages fit, the rules that hold across them,
what's kept in two places, and the steps of the most common change. The
code's own comments say the rest; read the files you change. Why it's this
short: [design/agent-layer.md](../design/agent-layer.md) §8.

**Keep it current.** When your change moves, renames or deletes something
named here, or changes a rule or a recipe, update this file in the same
pull request. `node scripts/check-agent-docs.mjs` checks that the paths and
names still exist.

## Where to start

| Area | Start from |
|---|---|
| Marks: highlights, notes, bookmarks, threads | `packages/core/src/marks.ts`, `frontend/src/useMarks.ts`, `frontend/src/components/MarksLayer.tsx` |
| Screenshots on notes, replies and messages | `packages/core/src/noteImages.ts` (the files), `imagesOf` in `packages/core/src/markTypes.ts`, `frontend/src/screenshots.ts` (scaling), `frontend/src/components/Screenshots.tsx` (the box, for every editor), the `images` routes in `packages/mcp/src/serve/daemon.ts`, `shownImages` in `packages/mcp/src/folio.ts` |
| Rendering Markdown | `frontend/src/components/MarkdownViewer.tsx`, `frontend/src/components/MarkdownLink.tsx`, `frontend/src/links.ts` |
| Documents, IDs, reads, search | `packages/core/src/scanner.ts`, `packages/core/src/reads.ts`, `packages/core/src/search.ts` |
| The Documents list: folder tree, sort orders | `frontend/src/components/DocumentList.tsx`, `frontend/src/documentTree.ts`, `frontend/src/documentSort.ts`; the open folders, shared with Files: `frontend/src/openFolders.ts` |
| The Files tab: folders and files that aren't documents, read-only | `packages/core/src/files.ts` (listing, reading, finding), `packages/core/src/fileTypes.ts` (temporary files, secrets), `frontend/src/components/FileList.tsx`, `frontend/src/components/FilePage.tsx`, `frontend/src/useFileFolders.ts`, docs/design/all-files.md |
| spec-kit and OpenSpec layouts: units, parts, state | `packages/core/src/presets.ts`, `detectFrameworks` in `packages/core/src/scanner.ts`; in the app, `frontend/src/frameworks.ts` |
| Files changing on disk | `packages/core/src/watcher.ts`, the `notify…` functions in `desktop/src/main.ts` |
| Git (read-only) | `packages/core/src/git.ts`; this round: `packages/core/src/round.ts`, `frontend/src/round.ts` |
| The review loop and the MCP server | `packages/mcp/src/folio.ts`, `packages/mcp/src/remote.ts` (the session on the Folio server), `packages/mcp/src/wait.ts` (`folio-wait`), `packages/mcp/src/serve/sessions.ts`, `packages/core/src/reviewNotes.ts`, `packages/core/src/agents.ts`, `plugins/folio/skills/` |
| Links in messages, paths in inline code, the editor at a line | `frontend/src/messageLinks.ts`, `frontend/src/components/MessageText.tsx`, `frontend/src/components/CodeReference.tsx`, `frontend/src/sourceLines.ts`, `packages/core/src/editorCommand.ts` |
| The agent panel | `desktop/src/agentPanel.ts`, `frontend/src/agent/main.ts` |
| Messages: requests sent to agents and their answers, a tab of the agent panel | `packages/core/src/requests.ts`, `frontend/src/requests.ts`, `frontend/src/conversations.ts` (the list: collapsed, filtered, searched), `frontend/src/components/MessagesPanel.tsx` (drawn by the page in the panel's room: `PanelTab` in `desktop/src/agentPanel.ts`) |
| Stored data: what's in `~/.folio` by folder, and removing it | `packages/core/src/storedData.ts`, `packages/mcp/src/serve/stored.ts` (the server's socket-only routes), `packages/mcp/src/serve/shells.ts` (the app trashes for the server), `frontend/src/components/StoredDataPage.tsx` |
| The app's shell, menus, settings | `frontend/src/App.tsx`, `buildMenu` in `desktop/src/main.ts`, `desktop/src/settings.ts`; the shared settings: `packages/core/src/settings.ts` |
| One workspace's backend: scan, watcher, marks, reads, requests, agents, git | `packages/core/src/workspace.ts` (`Workspace`, one per folder the Folio server has open) |
| The desktop app as the server's client | `desktop/src/server.ts` (starting and holding it), `desktop/src/appWorkspace.ts` (main's workspace over the socket: agents, git, events), `frontend/src/http/shell.ts` (the window's page over HTTP) |
| Compare With: the branch each repository is compared with | `packages/core/src/gitBases.ts` (`~/.folio/git-bases.json`, kept by the server), `POST /git-base` in `packages/mcp/src/serve/daemon.ts` |
| The Folio server: the UI in a browser tab | `packages/mcp/src/serve/` (`daemon.ts`, `api.ts`, `security.ts`), `packages/core/src/serverClient.ts` (finding or starting it), `desktop/src/server.ts` (the app as its client), `frontend/src/http/` (`httpApi.ts`: the preload's API over HTTP), `frontend/e2e/`, docs/design/folio-server.md |
| `/folio:open` | `packages/mcp/src/serve/open.ts`, `packages/core/src/desktopApp.ts`, `plugins/folio/skills/open/` |

Each feature's design doc is in `docs/design/`, named after it.

## The big picture

```
 desktop/src/main.ts (Electron main)        packages/mcp (run by the agent, stdio)
   window, app://, menus, agent panel,        tools → remote.ts ──────────┐
   dialogs, Trash; starts the server          serve/: `folio-mcp serve`,  │ socket
   (server.ts), holds GET /hold ─── socket ──► the Folio server: a core ◄─┘
   appWorkspace.ts: agents, git, events        Workspace per folder,
        ▲ IPC: the shell's API only            HTTP API + SSE, the UI + CSP
        │ (window.folioShell)                     ▲ fetch, x-folio-token
 desktop/src/preload.ts                           │ (loopback TCP)
 frontend/src (React) ────────────────────────────┤
   main.tsx: markdownApi = the shell's API        │
     + the data over HTTP (http/shell.ts)    a browser tab: the same
   api.ts → DataSource                       markdownApi, over HTTP
     demo: frontend/src/demo/                (http/httpApi.ts)
                                                  │
                          ~/.folio ◄──────────────┘  the server is its only writer
                          marks/, reads/, snapshots/, images/, agents/<pid>.json,
                          <pid>.stop, requests/, git-bases.json
```

- `packages/core/src` is **source, not a package**: the desktop app, the
  MCP server and the frontend import it by relative path
  (`../../packages/core/src/marks`). It has no build of its own.
- **The Folio server is the only writer** of `~/.folio`. The desktop app
  starts it (`desktop/src/server.ts`) and is its client: the window's page
  calls its HTTP API with a workspace token from IPC (`server:workspace`),
  and main calls it over the socket (`desktop/src/appWorkspace.ts`). An
  MCP process calls its session on the server over the socket
  (`packages/mcp/src/remote.ts`). Older MCP servers still write the files
  beside it; the server watches them.
- **Socket-only routes are the app's.** Stored data, the sample,
  Compare With, ending loops and `GET /hold` answer only over the Unix
  socket, never over TCP, so no page can call them
  (`packages/mcp/src/serve/daemon.ts`).
- **One API, three ways in.** `window.markdownApi` is built in `main.tsx`
  before the app loads: in the desktop app, the preload's shell API
  (`window.folioShell`) with the data calls of `serverData`
  (`frontend/src/http/shell.ts`); in a browser tab, all of it over HTTP
  (`frontend/src/http/httpApi.ts`, `browser: true`). In `App.tsx`,
  `DESKTOP` is the desktop app only: the agent panel, native menus and
  the editor are left out of a tab.
- The frontend has **two data sources** behind one interface, `DataSource`
  in `frontend/src/dataSource.ts`: `window.markdownApi` (`desktopSource`
  in `frontend/src/api.ts`), and the live demo's bundle with marks in
  `localStorage`, picked at startup (`import.meta.env.MODE === "demo"`).

## Rules everywhere

- **The workspace is read-only.** Nothing writes under the opened folder.
  What Folio keeps goes in `~/.folio` (`defaultDataDir` in
  `packages/core/src/marks.ts`) or Electron's `userData` (`settings.json`).
- **Two IDs for a document.** The document ID is `stableId` of the
  workspace-relative path (`packages/core/src/scanner.ts`): used in URLs
  (`/doc/<id>`) and the server's API, and pinned by
  `tests/fixtures/expected-scan.json`. The record ID is `recordId` of the
  real path (`packages/core/src/marks.ts`): names the marks and reads
  files, the same whichever folder is open. The API takes a document ID;
  the core `Workspace` turns it into a path.
- **Two ways to place a passage.** The frontend anchors a highlight in the
  rendered text (`frontend/src/anchoring.ts`). Agents work in source lines.
  `packages/core/src/sourceMap.ts` maps between them (`locateInSource`,
  `findPassage`).
- **Core files the frontend imports have no Node imports**:
  `reviewNotes.ts`, `frontMatter.ts`, `sections.ts`, `metadata.ts`,
  `headings.ts`, `agentNews.ts`, `sourceMap.ts`, `markTypes.ts`, `presets.ts`,
  `changelog.ts`, `requestTypes.ts`, `desktopState.ts`, `sessionLabels.ts`,
  `storedDataTypes.ts`, `fileTypes.ts`. Adding
  `fs` or `path` to one breaks the frontend build.
- **Markdown is untrusted.** It's sanitized in
  `frontend/src/components/MarkdownViewer.tsx` (`rehype-sanitize`), and
  `CONTENT_SECURITY_POLICY` in `packages/core/src/csp.ts` is the second layer
  (served by the desktop app and the Folio server).
  Its `connect-src` names the server's origin, which allows the desktop
  page's origin (`app://bundle`) on `/api/w/<id>/` only (`SHELL_CORS` in
  `packages/mcp/src/serve/security.ts`). The windows run with
  `sandbox: true`. Don't loosen any of these without a reason stated in
  the pull request.
- **The demo behaves like the app.** A change to what `DataSource` does
  goes in both `frontend/src/api.ts` (`desktopSource`) and
  `frontend/src/demo/`. Check it in the demo too (`npm run dev:demo`).
- **Messages are untrusted too.** A note, reply or answer never loads
  anything, and opens only the workspace's documents and, in the editor,
  its files, on a click (`docs/design/handoffs.md`). Don't add a kind of
  link without a reason stated in the pull request.
- **A file's text is only ever text.** The Files tab draws it as React
  text and spans (`frontend/src/codeColors.tsx`), never as HTML, and the
  server sends it only with the workspace's token, never through
  `@workspace/`, which serves images without one.
- **IPC handlers trust nothing.** Each calls `assertTrustedSender` first and
  takes its arguments as `unknown`, checking each one.

## Kept in two places

Nothing checks these agree; a change to one side compiles and is lost on
the other.

- **The preload's API.** `frontend/src/desktop.d.ts` types
  `window.markdownApi` and the shell's part of it (`ShellApi`) by hand:
  the preload is compiled with Electron's types, which the frontend
  doesn't have.
- **The demo's data source.** `frontend/src/demo/` re-implements what the
  Folio server does: marks, reads and search. It shares the core's
  types and limits; `desktop/test/demoSearch.test.ts` runs both searches
  on the same inputs; the rest only has the demo's own tests.
- **Skipped folders:** in the scanner and in the watcher's `isRelevant`.
- **The approval steps:** their ids in `UNIT_STEPS`
  (`packages/core/src/presets.ts`), and the command each maps to in the
  `review` and `review-loop` skills (`plugins/folio/skills/`).
- **The MCP tools' arguments:** in `packages/mcp/src/server.ts` and in the
  plugin's skills (`plugins/folio/skills/*/SKILL.md`), which are text an
  agent follows. A test checks the tools the skills name exist, not how
  they're called.

## Traps

- **The core drops keys it doesn't know.** `newHighlight` and
  `updateHighlight` in `packages/core/src/marks.ts` copy only the fields
  they validate: a field added in the frontend alone is lost quietly.
- **Text Folio adds to the article** must be left out of the text model
  (`data-marks-skip`, see `frontend/src/textModel.ts`), or every highlight
  after it is anchored wrong.
- **`marks:changed` reaches every page and the app's main,** for their own
  writes too. Work started from it must not write marks again.
- **Fetches started by events can finish out of order.** Keep only the
  latest, as `useShownDocument` does with its generation counter.
- **The MCP server is released apart from the app.** An older app reads
  what a newer server wrote, and the reverse: add stored fields as
  optional; renaming one needs the record's `VERSION` raised.

## Recipe: a new data call

For example, a new action on marks. The same steps fit reads and the
others.

1. The work, in the core (`packages/core/src/`), with a test in
   `packages/core/test/`; a `Workspace` method
   (`packages/core/src/workspace.ts`) that does it and sends the event.
2. The Folio server: a route in `packages/mcp/src/serve/api.ts`, with a
   test in `packages/mcp/test/api.test.ts`.
3. `frontend/src/http/httpApi.ts`: the call, in `serverData` (the
   desktop page and a tab both use it).
4. `frontend/src/desktop.d.ts`: its type on `window.markdownApi`; in
   `frontend/src/http/shell.ts`, `NO_FOLDER`'s version.
5. `frontend/src/dataSource.ts`: add it to `DataSource`.
6. `frontend/src/api.ts`: `desktopSource`, `unavailableSource`, and an
   exported function the UI calls.
7. `frontend/src/demo/`: the demo's version, with a test.
8. The hook or component that uses it (for marks, `frontend/src/useMarks.ts`).

What only the app can do (a dialog, a menu, the Trash) is an IPC call
instead: `ipcMain.handle` in `desktop/src/main.ts` with
`assertTrustedSender` and its arguments checked as `unknown`, then
`desktop/src/preload.ts` and `ShellApi`.

## Checks

The commands are in the root `CLAUDE.md`. A change to `packages/core`
needs the frontend's, the desktop app's and the MCP server's checks too.
A change you can see in the app: run the `verify-desktop` skill before
saying it works.
