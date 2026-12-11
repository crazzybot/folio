# packages/mcp/

Folio's MCP server (`@crazzybot/folio-mcp` on npm), started by a coding
agent over stdio: review notes, replies and the review loop. Before
designing a change, read [docs/agent/index.md](../../docs/agent/index.md).

Checks: `npm run typecheck && npm test && npm run build`.

## Here only

- **Its own version**, in `packages/mcp/package.json`, released by hand
  apart from the app (`docs/releasing.md`). `scripts/release.mjs` doesn't
  touch it.
- **One bundled file.** `packages/mcp/build.mjs` bundles the server, the
  core and the MCP SDK with esbuild into `dist/folio-mcp.mjs`, so `npx`
  installs nothing. A new dependency is bundled too, and its license goes
  in `dist/THIRD_PARTY_LICENSES.txt`: keep dependencies few.
- **`packages/mcp/src/folio.ts` does the work, `server.ts` only describes
  it.** Test behaviour on `Folio` in `packages/mcp/test/folio.test.ts`.
- **Tool descriptions are instructions to the agent.** Write them as
  such, and update the plugin's skills in `plugins/folio/skills/` that
  rely on them.
- **Node 20.19 is the floor** (`target` in the build), for users' agents.

## Traps

- **It never writes documents.** Only marks, presence, stop and message
  files in the data folder, and the agent's half of a request
  (`requests/<id>.agent.json`, request-answers.md): never the app's half.
- **The app may be older or newer** than the server a user's agent runs.
  Write only what the released app accepts; read what it writes
  defensively.
