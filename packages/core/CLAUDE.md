# packages/core/

The scanner, marks and reads stores, git queries, source mapping, the
review notes' format, and the backend modules without Electron (watchers,
search, the git, agents and requests trackers, stored data), shared by the desktop app, the frontend and the MCP
server. Before designing a change, read
[docs/agent/index.md](../../docs/agent/index.md).

Checks: `npm run typecheck && npm test` here, then the frontend's, the
desktop app's and the MCP server's checks: each compiles this source.

## Here only

- **Source, not a package.** No build and no exports map: the others
  import files by relative path. A rename here breaks three importers.
- **No Node imports in the files the frontend uses** (listed in the
  index's "Rules everywhere"). Put Node work in another file.
- **Every stored field is validated here.** The stores take `unknown` and
  copy only the keys they know; a new field needs its check and a test in
  `packages/core/test/`.
- **Two programs write the same files** (the app and each MCP server):
  every write is read, change, write, one at a time, by temp file and
  rename. Don't write a record any other way.
- **`tests/fixtures/expected-scan.json` pins the scanner's output.**
  Change it only when the scanning rules change on purpose, and say why
  in the PR.

## Traps

- **An older app reads what a newer server wrote,** and the reverse: the
  MCP server is released on its own. Add fields as optional; renaming or
  removing one needs the record's `VERSION` raised in
  `packages/core/src/marks.ts`.
