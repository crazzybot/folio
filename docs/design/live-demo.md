# Live demo

Status: implemented (phases 1–5).

A version of Folio that runs entirely in the browser on a sample repository,
published with the product site at `crazzybot.github.io/folio/demo/`. A
visitor can try the whole review flow without installing anything: browse
the docs, search, highlight, write notes, open the Marks view and copy the
review notes. It's aimed at the Show HN launch, where most readers won't
download an app to find out what "a reader for reviewing specs" means.

**It's the same frontend, built a third way.** Today the frontend gets its
data from the REST backend (browser version) or over IPC (desktop app). The
demo adds a third source that runs in the page: documents from a JSON bundle
made at build time, search done in the browser, marks in `localStorage`. No
server, nothing to keep running, and every visitor's marks are their own.

## Decisions

| Question | Decision |
|---|---|
| Hosting | GitHub Pages, as a folder of the existing site. No server: the backend's marks are shared by everyone using it, so a hosted backend would need sessions, isolation and resets to be a public demo |
| Codebase | The frontend as is, plus a demo data source chosen at build time (`vite build --mode demo`). Normal builds don't include it |
| Documents | A JSON bundle made at build time with the desktop app's scanner, so titles, headings and ids match the app exactly |
| Search | In the browser, mirroring `packages/core/src/search.ts`, as the desktop app mirrors the backend |
| Marks | `localStorage`, per visitor. No validation beyond what the UI already ensures: nothing is shared, so nothing to protect |
| First visit | A few marks are already there (two notes, a highlight, a bookmark), so the Marks view and **Send** have something to show. One note, on ADR 0003, was sent in a review round: a coding agent addressed it and revised the ADR, so it starts as changed since you read it. The other, on the rate limits spec, is ready to send. The agent also left a decision and questions of its own, waiting for the visitor. **Reset demo** brings all of it back |
| Simulated agent | **Send** works as in the app: a session named "Claude Code (demo)" is always in a review loop, and a script in the page (`frontend/src/demo/agent.ts`) takes the notes after 2 seconds, and revises and answers 4 seconds later. No model, no server and no key, so it costs nothing per visitor |
| What it answers | Only a note on a passage a prepared revision rewrites (`demo/agent-rounds/`) gets a prepared answer. Any other note, and any after the document's one round, gets a reply saying the agent is simulated and what a real one would do: never a made-up answer to text the script didn't expect. With no note on such a passage, the document isn't revised |
| Guide's project | A second workspace, **Split**, a page that splits a bill, at `demo/?guide`. It starts with a README and no specs, as a new project does, and goes through prepared stages: a draft spec, reviewed, planned, built, changed. Its own bundle and storage, so neither workspace's marks or **Reset demo** touch the other |
| Guide's steps | Describe, review, accept, build, run, change, and the commands for the visitor's own project, in a panel beside the document. A step ends when the visitor has done it in Folio itself: picked an option and sent it, or asked for **accepted**. The change is a note ready to send; the visitor's own note counts too when it names the tip. A prompt they would type in their agent has a **Run** button, marked as simulated; there's no box to type one, which would promise a model. **Build** can also be asked for in a small copy of **Messages**, with its message written already, as the app takes the same requests in plain language; the agent's progress and answer show there. **Skip this step** goes to the step's result, with the first option when none was picked |
| Guide's app | One HTML file written by hand, not generated: the address says which option was chosen, and whether it has the tip yet. It runs in an `<iframe sandbox="allow-scripts">` without `allow-same-origin`, so it can't reach the page or its storage |
| Not taken for a real one | The banner, the **Send review notes** dialog and those replies say the agent is simulated, and that a real one needs the desktop app |
| Routing | `HashRouter` (`/folio/demo/#/doc/…`) and a relative base, so deep links survive a reload on Pages (which has no SPA fallback for a subfolder) and the demo works under any path or a custom domain later |
| Content | The Relay repository from the video, extended, committed in `demo/relay/` |
| Built from | `main`, on every push that touches the frontend or the demo. It can run ahead of the latest release, so a visitor may try a feature the download doesn't have yet. Building from the release tag is the fix if that starts to matter |
| Desktop-only features | Already hidden in browser mode (Open in editor, workspace settings). Linked files open from the static copy of the workspace |
| Analytics | None. GitHub Pages has none, and the demo adds no counter |
| Mobile | The same demo, with no phone-specific layout or behaviour |

## 1. Data source in `api.ts`

`frontend/src/api.ts` has one `if (desktopApi)` branch per call. Replace
them with a single source chosen once:

```ts
interface DataSource {
  listDocuments(): Promise<DocumentMeta[]>;
  getDocumentContent(id: string): Promise<DocumentContent>;
  searchDocuments(query: string): Promise<SearchResult[]>;
  listAttachments(): Promise<string[]>;
  workspaceFileUrl(location: string): string;
  marks: { list, addHighlight, updateHighlight, deleteHighlight,
           addBookmark, deleteBookmark, relink, forget };
}
```

- `httpSource` (today's `fetch` code) and `desktopSource` (a thin wrapper over
  `window.markdownApi`) cover the existing two cases.
- `demoSource` is loaded only when `import.meta.env.MODE === "demo"`. Vite
  replaces the constant at build time, so other builds drop the demo code.
- The exported functions keep their names and signatures: no component
  changes.

This step changes no behaviour and ships on its own, with the existing tests
as the check.

## 2. Demo source (`frontend/src/demo/`)

- **`bundle.json`**, fetched once on load: `documents` (the `DocumentMeta`
  list), `contents` (id → Markdown), `attachments`, `seedMarks`, and
  `readVersions` (id → the text read before the seeded round, and when).
- **Documents** (`documents.ts`): the bundle's, or a prepared revision in
  place of one (`agentRounds` in the bundle, id → its text after the
  round, and the replies). The title, headings
  and metadata of a revised document come from its new text, with the
  scanner's own functions. `localStorage` keeps which documents are
  revised, not their text. A revision or a reset calls the listeners of
  `onWorkspaceChange`, as a file changing on disk does in the app, so the
  open document, the list, the marks and the read records reload.
- **Stages** (`documents.ts`, `advance`): the guide's project moves forward
  only, through each stage's documents, which are added or replaced. Some
  depend on the option the visitor chose: once a stage does, the choice
  stays. Skipping it takes the first option. `localStorage` keeps when each
  stage was applied and the choice, not the text. A document a stage adds is
  unread, and one it changes shows as changed, as in the app.
- **Guide** (`guide.ts`, `components/GuidePanel.tsx`): the step follows from
  the stage the project is at (`stepAt`), and from whether the app was
  opened, which changes no document. Its agent works
  from the notes, as the other does: a picked option records the choice, a
  request for **accepted** adds the plan, and any other note gets the
  honest reply or the one prepared for the passage the panel suggests. An
  answer in words gets the options again, and a spec with its decision open
  isn't accepted. **Build** ticks the tasks one at a time; a reload in the
  middle starts it over. Asked for from the panel's **Messages**, the
  message is kept in memory only, so a reload clears it. On a narrow window, or closed, the panel is a strip
  along the bottom. On a narrow one it shows only the step to do, closes
  when the agent starts, and opens again at the next step.
- **Banner**: **Build a sample app** opens the guide, and **Browse the
  sample repository** goes back. A demo built without a guide has neither.
- **Two workspaces** (`links.ts`): with `?guide` in the address, the bundle
  comes from `guide/`, and every key in `localStorage` starts with
  `folio.guide.` instead of `folio.`, view settings included. Only the theme
  is shared.
- **Agent** (`agent.ts`): works through a round sent to it, from the marks
  alone. The round is recorded as `via: "send"`, so the notes show as sent,
  then taken, then answered, with the app's own UI. The status bar says it's
  working on the document in between, as the demo has no agent panel to show
  it (`workingText`). A note belongs to a prepared reply when its quote and
  the reply's passage overlap in the source. A round the page was closed
  on is answered on the next visit. A bundle without `agentRounds` (another
  workspace's, for a recording) has no agent, and the dialog offers **Copy**.
- **Search** (`search.ts`): `searchContent()` and its snippet rules mirrored
  from `packages/core/src/search.ts` (same limits: 2–200 characters, 200 results,
  3 snippets). A test runs both on the same inputs, so they can't drift.
- **Marks** (`marks.ts`): one `localStorage` entry keyed by document id,
  holding the same `Highlight` / `Bookmark` shapes the backend returns. Ids
  from `crypto.getRandomValues`, timestamps from the clock. `missing` is
  always empty, since the documents never move or disappear, and `relink` / `forget`
  are no-ops. Storage that throws (private windows, blocked storage) falls
  back to memory: marks then last until the tab closes.
- **Read records** (`reads.ts`): kept in `localStorage` like the marks. The
  first visit records every document as read, except those with a read
  version, which start at it: they show as changed, and the changes banner
  compares with that text. Reset demo clears them with the marks and the
  revisions.
- **Files**: `workspaceFileUrl()` returns `workspace/<location>`, a static
  copy of the demo repository published next to the app. Images and linked
  files work with no special handling.

## 3. Demo content and bundle

- `demo/relay/`: the Relay repository from the site video. Extended so each feature has something to show: a few
  longer ADRs, an image, a formula, an Obsidian-style `[[link]]`, enough
  text that full-text search finds several documents, and an `openspec/`
  folder in OpenSpec's layout for the framework presets
  ([framework-presets.md](framework-presets.md) §6).
- `desktop/scripts/demo-bundle.mjs` (`npm run demo:bundle` in `desktop/`):
  runs the desktop scanner (`scanWorkspace`, `scanAttachments`) over
  `demo/relay/` and writes `bundle.json` and the static copy of the
  workspace to `demo/build/` (not committed). It lives with the desktop
  package because it uses the desktop's compiled modules. In demo mode Vite
  serves `demo/build/` as its public folder, so `npm run dev:demo` in
  `frontend/` runs the demo locally and the demo build includes the data.
  `--workspace`, `--seed` and `--out` bundle another folder (the demo
  recording can, `scripts/media/README.md`), and `FOLIO_DEMO_DATA` points Vite
  at that bundle.
- `demo/seed-marks.json`: the first-visit marks, as quotes and headings. The
  script resolves them to `DocumentMarks` and fails the build if a quote is no
  longer in its document, so editing the demo docs can't silently drop them.
  Its `round` (a time and the agent's name) is a review round already sent:
  notes with a `state` (`sent` or `addressed`) were in it, their `replies`
  are the agent's, and each document with such notes gets the round, with
  the SHA-1 of the version sent. `readVersions` names, per document, a file
  with the version read before the round (`demo/read-versions/`); the build
  fails when it's the same as the document or lacks a quote noted on it.

- `demo/agent-rounds/`: the simulated agent's rounds, on the rate limits
  and delivery queue specs. For a document,
  `<its path>.json` names its `revision` (a file beside it) and `replies`:
  the `passage` a note must be on, the `replacement` that stands there
  after, and the `text`. `desktop/scripts/agentRounds.mjs` fails the build
  when a passage isn't in the document or is still in the revision, a
  replacement isn't in the revision, or a seeded note loses its passage
  without a reply.
- `demo/guide/`: the guide's project. `workspace/` is what it starts with,
  `stages/<name>/` the documents each stage adds or replaces, and
  `steps.json` the stages in order, the options, and what the panel and the
  agent say. `{{name}}` in a stage's document stands for the chosen
  option's text. `app/` is the app.
  `desktop/scripts/guide.mjs` lays each stage over the ones before it and
  scans it, once per option. The build fails when a stage changes nothing,
  a file isn't a document, a placeholder and the options don't match, or the
  passage of the agent's decision or the suggested note isn't in the draft.
  The result goes to `demo/build/guide/`.

## 4. Demo build

- `frontend`: `npm run build:demo` → `vite build --mode demo --base ./`,
  output into `frontend/dist-demo/` with the bundle and workspace copy.
  It fails when `demo/build/` is missing.
- `main.tsx`: `HashRouter` in demo mode, `BrowserRouter` otherwise. An
  address with no document opens the sample repository's README (its id
  comes from the bundle at build time). Links to other documents get their
  `href` from the router, so a new tab or a copied link uses `#/doc/…` too.
- **Banner** above the app, demo mode only: what the demo is, and that its agent is simulated, with **Download Folio** (back to the
  site) and **Reset demo** (clears the demo's marks and view preferences,
  then reloads).
- View preferences use the existing `localStorage` keys. They're per origin,
  and the site uses only `folio.latestRelease`, so there's no clash.

## 5. Publishing

`.github/workflows/pages.yml`:

1. Set up Node, `npm ci` in `frontend/` and `desktop/`.
2. Build the desktop modules (`tsc`), run `demo-bundle.mjs`.
3. `npm run build:demo` in `frontend/`.
4. Assemble the artifact: `site/` plus the demo in `site/demo/`.

Add `frontend/**`, `demo/**`, `desktop/src/**`, the bundle script and the
desktop package files to the workflow's `paths`, so app changes redeploy
the demo. Electron's binary isn't downloaded (`ELECTRON_SKIP_BINARY_DOWNLOAD`):
the bundle only needs the scanner. The demo build has no source maps.
CI (`ci.yml`) has a `demo` job that runs the bundle and `npm run build:demo`,
so a change that breaks the demo fails its PR rather than the deploy.

**Site:** a "Try it in your browser" link in the hero beside Download, and
on the download page. README: a link under the screenshot.

## 6. Tests

- Unit tests for the demo source: listing, content, attachments, marks
  CRUD, seed marks, reset, storage that throws, the guide's stages, and its
  steps for each option, skipped, out of order and after a reload.
- The guide's app: the shares add up to the total for both options, and match
  the spec's example.
- Search parity with `packages/core/src/search.ts` (above).
- The existing component tests stay on the HTTP source and are unaffected.
- Manual check before the launch: the review flow end to end in Chrome,
  Safari and Firefox, and on a phone.

## Phases

1. Data-source refactor in `api.ts`. No behaviour change. *(half a day)*
2. Demo source with its tests. *(half a day)*
3. Demo content, seed marks and the bundle script. *(half a day)*
4. Demo build: router, banner, reset. *(a few hours)*
5. Pages workflow, CI step, site and README links. *(a few hours)*

About two days in all. Each phase is a PR of its own; only phase 5 makes the
demo public.
