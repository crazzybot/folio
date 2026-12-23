# desktop/

The Electron main process (`desktop/src/main.ts`: window, `app://` scheme,
IPC, menus), its preloads, the updater and packaging. Before designing a
change, read [docs/agent/index.md](../docs/agent/index.md).

Checks: `npx tsc --noEmit && npm test`. A change you can see in the app:
the `verify-desktop` skill.

## Here only

- **The core is compiled in.** `tsc` builds `desktop/src` and
  `packages/core/src` together into `dist/`; there's no core package to
  install.
- **Preloads run sandboxed** and may import only `electron`: no Node
  modules, no core files. `desktop/src/preload.ts` is the document page's
  bridge, `desktop/src/agentPreload.ts` the agent panel's.
- **Tests are in `desktop/test/`**, run by vitest in Node, without
  Electron: keep logic in modules that don't import `electron` so they can
  be tested (as `agentLaunch.ts` is). Backend work that doesn't need
  Electron (git, search, the watchers, the trackers of agents and
  requests) lives in `packages/core/src/`, for the Folio server too.
- **App state and preferences live in `userData`**: `settings.json` (the
  user's, validated by `normalizeSettings`), and app state such as
  `recent.json`, `window-state.json`, `view-state.json`. What's in
  `~/.folio` (marks, reads, requests, Compare With) is the Folio server's:
  the app has no backend of its own.
- **The app is the server's client.** The window's page takes its data
  over HTTP (`server:workspace` gives it the origin and token); main
  calls the socket through `src/appWorkspace.ts` (agents, git, events)
  and `serverCall` (Stored data, the sample, Compare With). IPC carries
  only what the app does itself: dialogs, menus, the Trash, the agent
  panel, the editor.
- **The app ships the Folio server.** `npm run build` also builds
  `packages/mcp` (run `npm install` there once), and packaging copies its
  `dist/` into the app's resources; main starts it in a utility process
  (`forkServer`), which ends with the app (docs/design/folio-server.md).
- **The CSP and sandboxing** (`CONTENT_SECURITY_POLICY`, `sandbox: true`)
  don't loosen without a reason stated in the PR.

## Traps

- **`ELECTRON_RUN_AS_NODE=1`** set by a tool makes Electron start as
  Node: unset it before `npm start` or `npm run dev`.
- **Fuses exist only in a packaged app.** `electronFuses` in
  `package.json` (`runAsNode` off among them) don't apply to `npm start`,
  so the dev app can't show what they break: the packaged executable
  can't run as Node. `node scripts/smoke-server.mjs`, after
  `electron-builder --dir`, checks a packaged app starts its server; CI's
  package job runs it.
- **`main.ts` is long** (2,000 lines). Find a handler by its channel name
  (`"stored:remove"`), and put new logic in a module of its own.
- **No server, no window.** Without one the page shows why and
  **Try Again** (`showServerUnavailable` in `frontend/src/http/shell.ts`);
  a server that restarts reloads the page.
- **Native modules** (`node-pty`) need `npm install` in this folder;
  `desktop/scripts/fix-node-pty.mjs` runs after it.
