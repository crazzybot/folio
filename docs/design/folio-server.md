# Folio server: Folio in a browser tab

Status: implemented (2026-12-20)

Builds on [stored-data.md](stored-data.md) (what's kept in `~/.folio`),
[request-answers.md](request-answers.md) (Messages) and
[review-loop.md](review-loop.md) (the loop an agent runs).

Folio's reading and reviewing ran only in the desktop app. A coding agent
working on a remote box, or a user who doesn't install the app, had no
way to review the agent's documents in Folio. The MCP package
(`@crazzybot/folio-mcp`), which every agent connected to Folio already
runs, now also serves Folio's UI to the browser: `folio-mcp serve`, the
**Folio server**. `/folio:open` opens the project in the desktop app when
it's installed, and in a browser tab otherwise.

## The server process

`folio-mcp serve` (`packages/mcp/src/serve/daemon.ts`) runs one per user
and data folder. It writes `~/.folio/server.json` once it listens:

```json
{ "version": 1, "pid": 4242, "serverVersion": "0.12.0",
  "port": 51873, "socket": "/Users/…/.folio/server.sock",
  "startedAt": "2026-12-20T10:30:00.000Z" }
```

- **Started by the first client** (`packages/core/src/serverClient.ts`,
  `ensureServer`, used by the MCP package and the desktop app): a client
  that finds no live server takes `~/.folio/server.lock` (exclusive
  create; a lock whose process is gone is removed), starts the server
  detached with its output in `~/.folio/logs/server.log`, and waits for
  `server.json`, up to 5 s. Another client that finds the lock taken waits
  for `server.json` instead. The server itself holds `server.pid`, so a
  second server started by hand exits at once.
- **Stops when no one is left.** Socket connections and tabs' event
  streams are its clients; ten minutes after the last one leaves, it
  exits and removes its files. A tab reload or an agent restart finds it
  still there.
- **Versions.** A client never replaces a running server. Each call says
  the API version it needs (`x-folio-api`); a server older than that
  answers 426, and the client's error says to restart the Folio server.
- **Restart Folio Server.** A local client names its version on the
  socket (`x-folio-version`); a page's word isn't taken. When one is
  newer than the server, the server keeps it (`newer` in `/health` and
  `GET /api/w/<id>/server`) and tells the pages (`server:newer`), which
  show a banner with **Restart Folio Server**. A tab restarts it with
  `POST /api/w/<id>/server/restart`, and then expires, as its token does;
  the desktop app asks it over the socket (`POST /shutdown`) and starts
  its own copy at once (`restart` in `desktop/src/server.ts`), and its
  window loads again. A desktop app refused by a server too old for it
  shows the same button in place of **Try Again**. On the way out, the
  server writes `server.restart`, naming the newest client it saw, for
  20 seconds: an older client that would start a server waits for that
  one instead (`packages/core/src/serverClient.ts`), so the restart
  doesn't bring the old version back. The desktop app knows its copy's
  version from `version.json`, which the package's build writes beside
  the bundle.
- `serve --sample` also opens a copy of the sample project (the live
  demo's, with the notes an agent left on it) and prints its link.

## Workspaces

A workspace is a folder the server has open, keyed by its real path; its
id is the first 16 hex digits of the path's SHA-256. Each one has a
backend of its own, the core's `Workspace` class
(`packages/core/src/workspace.ts`): the scan, its watcher, marks, reads,
requests, agents and git. A workspace with no tab, no agent's session
and no desktop app on it is closed after two minutes.

## Sessions

A coding agent's MCP process is a **session** on the server
(`packages/mcp/src/serve/sessions.ts`). On its first tool call it finds
the server, starting it if none runs, and attaches over the socket
(`POST /sessions`) with its process id, its project root, and where it
runs (the agent panel's session, the entrypoint, the terminal). It holds
that request open while it runs: the server counts it as a client, opens
the root's workspace, and runs the session's `Folio`
(`packages/mcp/src/folio.ts`), the class that did the work in the MCP
process before. When the request closes, the process has gone: its
presence file and the messages nobody took are removed, as the process
did on exit.

The tools call the session's routes, on the socket only:

| Route under `/api/sessions/<pid>/` | Tool |
|---|---|
| `GET documents` | `folio_list_documents` |
| `POST review-notes` | `folio_get_review_notes` |
| `GET wait` | `folio_wait_for_review`: a long-poll |
| `GET wait-send` | `folio-wait`, the background wait: a long-poll |
| `POST replies` | `folio_reply` |
| `POST notes` | `folio_add_notes` |

The tools keep their names and arguments; the server checks the bodies
with the tools' own schemas (`src/schemas.ts`). Folio's refusals (a note
that isn't there) answer 422, and the agent is told them as before.

- **The presence file stays.** The session's `Folio` still writes
  `~/.folio/agents/<pid>.json`, which the desktop app reads.
- **No server, no tools.** When the server doesn't start, or is too old
  for this client's API (`API_VERSION` 2: sessions), each tool answers
  with an error saying why and what to do (its log; restarting the
  server). MCP processes from before sessions still work over the files;
  the server watches what they write (`watchRecords`).
- **A server that goes.** The held request closes; the session attaches
  again, starting the newest server. A wait in progress returns empty,
  and the agent waits again.
- **`folio-wait`** keeps its command line. It long-polls the session's
  `wait-send`, in turns of up to 30 minutes, each renewing the session's
  presence; when the server has no such session, or goes, it waits over
  the files.
- **The waits still watch the files** for a send: the desktop app writes
  marks itself until it becomes a shell over the server.

## The API

One HTTP API on two listeners:

- a **Unix socket** (`~/.folio/server.sock`, mode 0600; a named pipe on
  Windows) for local clients: its permissions are the check;
- **loopback TCP** (`127.0.0.1`, a random port) for browser tabs, with a
  token.

The routes under `/api/w/<id>/` (`packages/mcp/src/serve/api.ts`) are the
desktop app's data calls one to one: documents, search, reads, marks and
their replies, sending notes, requests, agents and git. `GET …/events` is
a Server-Sent Events stream of what the desktop's main process tells its
windows (`marks:changed`, `git:changed`…), including changes other
processes make to `~/.folio`. Stored data stays in the desktop app.

The page uses the same API the desktop's preload gives it
(`frontend/src/desktop.d.ts`): `frontend/src/http/httpApi.ts` implements
it over HTTP and the event stream, with `browser: true`, and is put in
place before the app's modules load (`main.tsx`). The parts only the
desktop has do nothing there, and the page leaves them out.

## Security

A local web server can be reached by any page in the user's browser.

- **A token per workspace**, 256 random bits, kept in memory. The tab's
  link carries it once, in the fragment (`/w/<id>#token=…`), which never
  reaches a server; the page keeps it in `sessionStorage`, takes it out of
  the address bar, and sends it in the `x-folio-token` header, never in a
  cookie. A token opens its own workspace's routes and nothing else.
- **Host, Origin and Sec-Fetch-Site.** A request whose `Host` isn't the
  server's own loopback address is refused (DNS rebinding), as is one
  with another `Origin` or sent cross-site. There are no CORS headers.
- **The socket only:** opening a folder (`POST /w`), getting a
  workspace's token, and asking its tabs for attention. Over TCP,
  `POST /shutdown` needs a token.
- **The CSP** (`packages/core/src/csp.ts`) is the desktop app's, sent as
  a header with the UI's pages; only its file types are served, from
  inside the UI's folder. Workspace images are served under
  `/w/<id>/@workspace/` with the desktop's rules.
- Nothing on the TCP listener starts a process.

The desktop app's page is the one other origin the TCP listener takes:
`Origin: app://bundle` (which no web page can send) reaches
`/api/w/<id>/…` only, still with that workspace's token, and gets CORS
answers for that origin alone (`security.ts`, `SHELL_ORIGIN`). Its
requests are cross-site by their scheme, so the `Sec-Fetch-Site` check
doesn't apply to them.

## The browser UI

A tab is the app's page with the desktop's parts left out:

- **No agent panel.** Messages, which the desktop shows as a tab of the
  agent panel, is a pane of the page, opened from the status bar's
  **Messages** button, on the right or, in a narrow window, at the
  bottom.
- **No workspace menu.** A tab belongs to the agent that opened it: it
  can't open or switch to another folder. To review another project, the
  user runs `/folio:open` in the agent working there.
- **No native menus.** The branch's button opens **This Round…** straight
  away; the shortcuts the desktop's menus give are handled by the page,
  as in the live demo.
- **Attention.** When an agent answers while the tab is hidden, its title
  starts with a dot until it's shown again. `/folio:open` on a workspace
  that already has a tab asks that tab for attention rather than opening
  another.

## Settings

The settings both sides use are in `~/.folio/settings.json`
(`packages/core/src/settings.ts`): skipped folders, depth, frameworks,
the review notes' opening line, the theme and the editor. The desktop
app reads and writes them there, and keeps its own (the last folder, the
agent panel's review loop) in its data folder. The first time, they're
copied from the desktop's own `settings.json`. A tab's settings page
shows the shared ones; a change from either side reaches the other.

View preferences (sidebar width, reading width…) can't stay in a tab's
`localStorage`: its origin's port changes with each server. The server
keeps them in `~/.folio/browser-view-state.json`
(`packages/core/src/viewState.ts`, the class the desktop's
`view-state.json` uses too), and the page loads them with the workspace.

## The desktop app

The desktop app is one more client (`desktop/src/server.ts`). At start it
finds the server, or starts it from its own copy of the MCP package's
bundle (`resources/server/`, built by `npm run build:server` in
`desktop/`), so it never depends on the plugin or npm. It holds `GET
/hold` on the socket while it runs, so the server counts it as a client,
and the server sends it events there (`/folio:open`, below); when that
drops, it connects again, which starts the newest server.

The app runs its copy in an Electron utility process
(`utilityProcess.fork`, `forkServer` in `desktop/src/main.ts`), its
output in `~/.folio/logs/server.log` as a detached server's. It can't
run its own executable as Node: the packaged app's `runAsNode` fuse is
off, so that no other program can run code as the signed app, and a
packaged executable ignores `ELECTRON_RUN_AS_NODE`. A utility process
is the app's child, so a server the app started stops when the app
quits (it's sent SIGTERM and removes its files), rather than after its
idle time; agents attached to it start their own server from their npm
copy, as after a restart. A server an agent started runs detached as
before, and the app connects to it. The core's `ensureServer` takes
this way of starting from its caller (`ServerCommand.start`).

The window's page stays the app's own files (`app://bundle`), and its
data comes from the server's API with its workspace's token, as a tab's
does (`frontend/src/http/shell.ts`). Main asks the server for the
workspace's id and token over the socket and gives them to the page
(`server:workspace`); the page's CSP `connect-src` names that server's
origin and no other. The rest of the page's API (the agent panel, menus,
dialogs, the editor, settings, Stored data) stays the preload's, which
only the app's own pages get, so a page the server serves never has it.
The preload exposes it as `folioShell`, and the page's entry builds
`window.markdownApi` from it. When the server restarts, its port and
tokens are new, and the window loads again. Without a server, the window
says why, with **Try Again**; with no folder open, the page has no data
to ask for.

The app has no backend of its own: the server is the only writer of
`~/.folio`. Main opens its folder on the server over the socket and
follows its events (`desktop/src/appWorkspace.ts`), for the agent panel's
review loops, End Review Loop, reply notifications and the folder and
branch menus. What only the app can do stays in the app, with the
server's work behind socket-only routes no page can reach:

- **Stored data** (`packages/mcp/src/serve/stored.ts`): the app asks the
  server what a removal or a move would do, shows its own dialog, then
  tells it to go on. The server sets a folder aside in its data folder,
  and the app moves it to the Trash (a `trash` event on `GET /hold`,
  `packages/mcp/src/serve/shells.ts`); the app trashes only folders the
  server set aside there.
- **The sample**: the server installs it (`POST /sample`) from its own
  bundle's copy, after the app's folder dialog.
- **Compare With**: the branch each repository is compared with is the
  server's, in `~/.folio/git-bases.json`, so a tab shows the same
  comparison; the app sets it (`POST /git-base`) and hands over the
  choices it kept in its own data folder before, once.
- **Review loops**: when the app quits or opens another folder, the
  server ends the loops on the folder it left, unless a browser tab is
  still open on it (`POST /api/w/<id>/agents/end`, socket only).

With live reload (`npm run dev` in `frontend/` and `desktop/`), the page
comes from Vite on `http://localhost:3000`, an origin the server refuses
as it would any web page's. So the page calls its own origin, and Vite
forwards `/api/…` to the server running now, as the server's own page
(`frontend/scripts/serverProxy.mjs`, in Vite's dev server only). The
server's rules don't change for development.

## `/folio:open`

The plugin's command calls the `folio_open` tool
(`packages/mcp/src/serve/open.ts`), then starts the review loop:

1. With the desktop app running and connected to the server, the server
   tells it on its held request (`POST /desktop/open`, socket only), and
   the app opens the project as **Open With** does: in its window,
   focused.
2. Otherwise, with the desktop app installed, it opens the project there, as the
   `folio` command does (`open -a` on macOS, the executable elsewhere).
   The packaged app writes `~/.folio/desktop.json` each time it starts
   (`packages/core/src/desktopApp.ts`); a file whose app is gone counts
   as no app.
3. Otherwise, or with `--browser`, it opens a tab on the workspace,
   starting the server if needed. With a tab already open, that tab is
   asked for attention instead.
4. Without a browser to open (a remote box), it gives the agent the link
   to show the user.

## Tests

- `packages/mcp/test/serve.test.ts`: starting, the one-server rule,
  stale files, idle exit, the security checks and versions; it runs on
  macOS and Windows in CI.
- `api.test.ts`, `events.test.ts`, `ui.test.ts`, `workspaces.test.ts`,
  `open.test.ts` in the same folder; `sessions.test.ts`: attaching, two
  sessions on a workspace, a process that dies, the tools and the waits
  through the server, and the fall back to the files.
- `frontend/e2e/`: Playwright against `serve --sample` (the sample opens,
  a note survives a reload, Messages sends a message, the settings page).
