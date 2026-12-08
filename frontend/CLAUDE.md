# frontend/

The React UI, built twice: for the desktop app and as the live demo
(`--mode demo`). Before designing a change, read
[docs/agent/index.md](../docs/agent/index.md) and the subsystem's file;
most of the app's shell is in [app-shell.md](../docs/agent/app-shell.md).

Checks: `npm run lint && npx tsc --noEmit && npm test`.

## Here only

- **Two data sources, one interface.** The UI calls `frontend/src/api.ts`,
  never `window.markdownApi` directly for data; `api.ts` picks the desktop
  app's IPC or the demo's `frontend/src/demo/source.ts`. A new call is
  added to both (the recipe in the index).
- **Tests sit beside the code** (`x.ts` and `x.test.ts`), run by vitest in
  Node. Logic goes in a module with a test; components stay thin.
- **The core is imported by relative path**
  (`../../packages/core/src/…`), and only its files without Node imports.
- **Styles:** a CSS module per component, colours and sizes from the
  tokens in `frontend/src/index.css`, never literal colours.
- **The agent panel is its own page** (`agent.html`, `frontend/src/agent/`),
  not part of the document UI, and not built for the demo.

## Traps

- **Types kept by hand.** `frontend/src/types.ts` copies the core's mark
  and document types, and `frontend/src/desktop.d.ts` the preload's API.
  Nothing checks they agree: change both sides.
- **The demo build has no `window.markdownApi`.** Code that reaches for it
  must handle `undefined`; check `npm run dev:demo` for a change you can
  see.
- **`aria-label`s are used by `scripts/media/`** to record the site's
  video; renaming one can break it.
