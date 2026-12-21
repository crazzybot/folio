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
| Rendering Markdown | `frontend/src/components/MarkdownViewer.tsx`, `frontend/src/components/MarkdownLink.tsx`, `frontend/src/links.ts` |
| Documents, IDs, reads, search | `packages/core/src/scanner.ts`, `packages/core/src/reads.ts`, `packages/core/src/search.ts` |
| The Documents list: folder tree, sort orders | `frontend/src/components/DocumentList.tsx`, `frontend/src/documentTree.ts`, `frontend/src/documentSort.ts` |
| spec-kit and OpenSpec layouts: units, parts, state | `packages/core/src/presets.ts`, `detectFrameworks` in `packages/core/src/scanner.ts`; in the app, `frontend/src/frameworks.ts` |
| Files changing on disk | `packages/core/src/watcher.ts`, the `notify…` functions in `desktop/src/main.ts` |
| Git (read-only) | `packages/core/src/git.ts`; this round: `packages/core/src/round.ts`, `frontend/src/round.ts` |
| The review loop and the MCP server | `packages/mcp/src/folio.ts`, `packages/mcp/src/remote.ts` (the session on the Folio server), `packages/mcp/src/wait.ts` (`folio-wait`), `packages/mcp/src/serve/sessions.ts`, `packages/core/src/reviewNotes.ts`, `packages/core/src/agents.ts`, `plugins/folio/skills/` |
| Links in messages, paths in inline code, the editor at a line | `frontend/src/messageLinks.ts`, `frontend/src/components/MessageText.tsx`, `frontend/src/components/CodeReference.tsx`, `frontend/src/sourceLines.ts`, `packages/core/src/editorCommand.ts` |
| The agent panel | `desktop/src/agentPanel.ts`, `frontend/src/agent/main.ts` |
| Messages: requests sent to agents and their answers, a tab of the agent panel | `packages/core/src/requests.ts`, `frontend/src/requests.ts`, `frontend/src/conversations.ts` (the list: collapsed, filtered, searched), `frontend/src/components/MessagesPanel.tsx` (drawn by the page in the panel's room: `PanelTab` in `desktop/src/agentPanel.ts`) |
| Stored data: what's in `~/.folio` by folder, and removing it | `packages/core/src/storedData.ts`, `frontend/src/components/StoredDataPage.tsx` |
| The app's shell, menus, settings | `frontend/src/App.tsx`, `buildMenu` in `desktop/src/main.ts`, `desktop/src/settings.ts`; the shared settings: `packages/core/src/settings.ts` |
| One workspace's backend: scan, watcher, marks, reads, requests, agents, git | `packages/core/src/workspace.ts` (`Workspace`, used by the desktop's window and by each of the Folio server's workspaces) |
| The Folio server: the UI in a browser tab | `packages/mcp/src/serve/` (`daemon.ts`, `api.ts`, `security.ts`), `packages/core/src/serverClient.ts` (finding or starting it), `desktop/src/server.ts` (the app as its client), `frontend/src/http/` (`httpApi.ts`: the preload's API over HTTP), `frontend/e2e/`, docs/design/folio-server.md |
| `/folio:open` | `packages/mcp/src/serve/open.ts`, `packages/core/src/desktopApp.ts`, `plugins/folio/skills/open/` |

Each feature's design doc is in `docs/design/`, named after it.

## The big picture

```
 desktop/src/main.ts (Electron main)          packages/mcp (run by the agent, stdio)
   core Workspace, IPC handlers,                tools → remote.ts → the socket ↓
   app:// + CSP                                 serve/: `folio-mcp serve`, the Folio
        ▲ invoke              │ "marks:changed" …   server: a core Workspace per folder,
        │ window.markdownApi  ▼                     each agent's Folio (sessions.ts),
                                                    HTTP API + SSE, the UI + CSP
 desktop/src/preload.ts ── frontend/src (React)         ▲ fetch, x-folio-token │
                            api.ts → DataSource         │                      ▼
                              desktop: IPC        frontend/src/http/httpApi.ts: the
                              demo: frontend/src/demo/  same window.markdownApi, over HTTP
        │                                                     │
        └──────────────► ~/.folio ◄───────────────────────────┘
                          marks/<record id>.json
                          reads/, snapshots/, agents/<pid>.json, <pid>.stop
                          requests/<id>.json (app), <id>.agent.json (server)
```

- `packages/core/src` is **source, not a package**: the desktop app, the
  MCP server and the frontend import it by relative path
  (`../../packages/core/src/marks`). It has no build of its own.
- The app and the MCP servers **never talk to each other**. They read and
  write files in `~/.folio` (atomic rename) and watch them. The Folio
  server is one of them: its tabs see the app's changes through those
  files, and the other way round. An MCP process calls its session on
  the Folio server over the socket (`packages/mcp/src/remote.ts`).
- **A browser tab uses the desktop's API.** `frontend/src/http/httpApi.ts`
  implements `window.markdownApi` over the Folio server's HTTP API, with
  `browser: true`; `main.tsx` installs it before the app loads. In
  `App.tsx`, `DESKTOP` is the desktop app only: the agent panel, native
  menus and the editor are left out of a tab.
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
  `headings.ts`, `agentNews.ts`, `sourceMap.ts`, `markTypes.ts`, `presets.ts`,
  `changelog.ts`, `requestTypes.ts`, `desktopState.ts`, `sessionLabels.ts`,
  `storedDataTypes.ts`. Adding
  `fs` or `path` to one breaks the frontend build.
- **Markdown is untrusted.** It's sanitized in
  `frontend/src/components/MarkdownViewer.tsx` (`rehype-sanitize`), and
  `CONTENT_SECURITY_POLICY` in `packages/core/src/csp.ts` is the second layer
  (served by the desktop app and the Folio server).
  The windows run with `sandbox: true`. Don't loosen any of these without
  a reason stated in the pull request.
- **The demo behaves like the app.** A change to what `DataSource` does
  goes in both `frontend/src/api.ts` (`desktopSource`) and
  `frontend/src/demo/`. Check it in the demo too (`npm run dev:demo`).
- **Messages are untrusted too.** A note, reply or answer never loads
  anything, and opens only the workspace's documents and, in the editor,
  its files, on a click (`docs/design/handoffs.md`). Don't add a kind of
  link without a reason stated in the pull request.
- **IPC handlers trust nothing.** Each calls `assertTrustedSender` first and
  takes its arguments as `unknown`, checking each one.

## Kept in two places

Nothing checks these agree; a change to one side compiles and is lost on
the other.

- **The preload's API.** `frontend/src/desktop.d.ts` types
  `window.markdownApi` by hand: the preload is compiled with Electron's
  types, which the frontend doesn't have.
- **The demo's data source.** `frontend/src/demo/` re-implements what the
  desktop app does over IPC: marks, reads and search. It shares the core's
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
- **`marks:changed` reaches every window,** for the app's own writes too.
  Work started from it must not write marks again.
- **Fetches started by events can finish out of order.** Keep only the
  latest, as `useShownDocument` does with its generation counter.
- **The MCP server is released apart from the app.** An older app reads
  what a newer server wrote, and the reverse: add stored fields as
  optional; renaming one needs the record's `VERSION` raised.

## Recipe: a new IPC call

For example, a new action on marks. The same steps fit `reads:*` and the
others.

1. The work, in the core (`packages/core/src/`), with a test in
   `packages/core/test/`.
2. `desktop/src/main.ts`: `ipcMain.handle("area:action", …)`, calling the
   `Workspace` (`packages/core/src/workspace.ts`) method that does it,
   `assertTrustedSender`, checking arguments, and telling windows what
   changed (`notifyMarksChanged`).
3. `desktop/src/preload.ts`: expose it on `window.markdownApi`.
4. `frontend/src/desktop.d.ts`: its type on `window.markdownApi`.
5. `frontend/src/dataSource.ts`: add it to `DataSource`.
6. `frontend/src/api.ts`: `desktopSource`, `unavailableSource`, and an
   exported function the UI calls.
7. `frontend/src/demo/`: the demo's version, with a test.
8. The Folio server: a route in `packages/mcp/src/serve/api.ts` calling
   the same `Workspace` method, and the call in
   `frontend/src/http/httpApi.ts`; a test in `packages/mcp/test/api.test.ts`.
9. The hook or component that uses it (for marks, `frontend/src/useMarks.ts`).

## Checks

The commands are in the root `CLAUDE.md`. A change to `packages/core`
needs the frontend's, the desktop app's and the MCP server's checks too.
A change you can see in the app: run the `verify-desktop` skill before
saying it works.
