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
  `recent.json`, `window-state.json`, `view-state.json`, `git-bases.json`.
  Marks and reads live in `~/.folio`, through the core.
- **The app ships the Folio server.** `npm run build` also builds
  `packages/mcp` (run `npm install` there once), and packaging copies its
  `dist/` into the app's resources; `src/server.ts` starts it with the
  app's own executable as Node (docs/design/folio-server.md).
- **The CSP and sandboxing** (`CONTENT_SECURITY_POLICY`, `sandbox: true`)
  don't loosen without a reason stated in the PR.

## Traps

- **`ELECTRON_RUN_AS_NODE=1`** set by a tool makes Electron start as
  Node: unset it before `npm start` or `npm run dev`.
- **`main.ts` is long** (2,000 lines). Find a handler by its channel name
  (`"marks:send"`), and put new logic in a module of its own.
- **Native modules** (`node-pty`) need `npm install` in this folder;
  `desktop/scripts/fix-node-pty.mjs` runs after it.
