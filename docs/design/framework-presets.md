# Framework presets: spec-kit and OpenSpec

Status: implemented: phases 1 to 4 (the core, the app, approving, demo and docs).
Builds on [task-progress.md](task-progress.md),
[frontmatter-metadata.md](frontmatter-metadata.md) and
[folio-skills.md](folio-skills.md).

Many people who work spec-first with agents use a framework: spec-kit or
OpenSpec. Folio opens their folders, and the plugin already writes and
ticks their `tasks.md`. But the app only sees a folder of Markdown. A
feature or a change has no state Folio can show, filter or approve.
spec-kit's `spec.md` does have a status line, but it's the template's
`**Status**: Draft`, and nothing in the flow changes it (§3).

This design makes Folio read those two layouts as what they are. Opening
a workspace that uses one of them shows the review that's waiting, not
just a tree of files.

Folio stays read-only. It reads the layout and never writes a status,
moves a file or runs a framework's command. **Approve** asks the agent,
which runs the framework's own step (§5).

## Decisions

| Question | Decision |
|---|---|
| Which frameworks | spec-kit and OpenSpec only. Others wait until these two are in use |
| Built how | Two presets in `packages/core/src/presets.ts`, holding only the fields this design reads. A general schema for user-defined layouts can come later, built from these two real cases |
| Detection | From the layout alone (§1). No Folio file in the repository, and no setting needed. **Settings → Workspace → Read spec-kit and OpenSpec folders as features and changes** shows what was found and turns it off: `frameworks` in `settings.json`, passed to the scan as `ScanOptions.frameworks`, and read by the MCP server too |
| The unit | A spec-kit feature folder, or an OpenSpec change. Shown as one item with its parts (§2) |
| State | Derived from where files sit and from their tasks (§3), and mapped to Folio's status kinds so the existing glyphs, filters and dimming apply. spec-kit's template status in `spec.md` stays on the spec and doesn't set the feature's state |
| What's waiting | A **Waiting for review** filter in the Documents list, for units in their review state (§4) |
| Approving | **Approve** on a unit sends the agent a request to run the framework's own next step (§5). Folio writes nothing |
| Versions | Each preset names the framework version it was checked against (`PRESETS`: spec-kit 1.4.8, OpenSpec 2.3.0). Fixture layouts are in `tests/fixtures/frameworks/` |
| OpenSpec schemas | Only the built-in `spec-driven` schema, read from the change's `.openspec.yaml` or from `openspec/config.yaml`. A change with another schema is grouped as a unit, but gets no parts or derived state |
| Out of scope | Process checks, warnings that a plan changed after its spec was accepted, and editing |

## 1. Detection

| Preset | Detected by | Notes |
|---|---|---|
| spec-kit | `.specify/` at the root | Features are folders in `specs/` that contain a `spec.md`. The prefix can be `NNN` or a `YYYYMMDD-HHMMSS` timestamp, so Folio detects by the folder's contents, not its name. `.specify/memory/constitution.md` is listed as a plain document |
| OpenSpec | `openspec/config.yaml`, or `openspec/` with `specs/` or `changes/` | Each change has a `.openspec.yaml` (`schema`, `created`). Finished changes are in `openspec/changes/archive/YYYY-MM-DD-<id>/` |

Both can match in one repository. Detection runs with the scan
(`detectFrameworks` in `packages/core/src/scanner.ts`), and each document
in a layout gets a `framework` field: preset, unit and part. The
frontend, the demo and the MCP server all read the same scan.

Not yet read: a spec-kit feature folder placed outside `specs/`
(`SPECIFY_FEATURE_DIRECTORY`), spec-kit extensions' folders
(`.specify/bugs/`, `.specify/assessments/`), and OpenSpec's undocumented
folders (`explorations/`, `initiatives/`, `work/`). Their files are
listed as plain documents.

## 2. The unit and its parts

**spec-kit feature** (`specs/<prefix>-<name>/`):

| Part | File | Kind |
|---|---|---|
| `spec` | `spec.md` | the decision |
| `plan` | `plan.md` | how |
| `tasks` | `tasks.md` | the work, with progress |
| `supporting` | `research.md`, `data-model.md`, `quickstart.md`, `contracts/` | reference |
| `checklist` | `checklists/*.md` | the reviewer's: `[x]` there means a requirement was reviewed, not that work was done. Not counted in the feature's task progress |

**OpenSpec change** (`openspec/changes/<id>/`):

| Part | File | Kind |
|---|---|---|
| `proposal` | `proposal.md` | the decision |
| `design` | `design.md`, if present | how |
| `delta` | `specs/**/spec.md` | what changes in the living specs |
| `tasks` | `tasks.md` | the work, with progress |

Any other file in a unit is `other`. OpenSpec's living specs
(`openspec/specs/**`) are `living-spec` and belong to no unit. Archived
changes are units with `archived` set.

`frameworkUnits` builds the units from the scanned documents: name,
state, status, task progress, the main document, and the parts in the
order above.

Where it shows (`frontend/src/frameworks.ts`):

- **Documents list**, grouped by folder: a unit's files, at any depth,
  are grouped under one row named for the unit, with its state glyph and
  task count ("1/3"). Expanding the row shows the parts in the order
  above, with the framework's own files named before their titles
  ("Plan", "Tasks"). A unit's row is never merged with the folders around
  it. Its hover card says the state and where it comes from. Files
  outside a unit are listed as today. The flat list and search results
  list a unit's files as documents, without the unit's row.
- **Document header**: the part and the unit ("Plan · 012-export-notes"),
  with links to the unit's other parts. Several files of one part (the
  reference files, checklists) are named by file. The links wrap beside
  **Approve**, which stays at the line's top right.
- **Document bar**, once the header is scrolled past
  ([document-bar.md](document-bar.md) §2): the unit's name only, first in
  the summary; the links would crowd out the status and the news the line
  is there for. The name opens the details, where the unit's line is
  first, links and **Approve** included. So a unit's document always has
  a summary and details to open.

## 3. State

| Preset | State | When | Folio status |
|---|---|---|---|
| spec-kit | Specifying | `spec.md` only (its template `Draft` ignored) | draft |
| spec-kit | Waiting for review | `plan.md` or `tasks.md` exists, no task done | proposed |
| spec-kit | In progress | some tasks done | in-progress |
| spec-kit | Done | all tasks done | implemented |
| OpenSpec | Waiting for review | in `changes/`, no task done | proposed |
| OpenSpec | In progress | in `changes/`, some tasks done | in-progress |
| OpenSpec | Ready to archive | in `changes/`, all tasks done | implemented |
| OpenSpec | Archived | in `changes/archive/` | implemented, dimmed |

A status a team writes on a unit's main document (`spec.md`,
`proposal.md`) wins over the derived state, except spec-kit's untouched
template `Draft`. The hover card shows a derived state as derived
("Waiting for review, from the layout"), so a wrong guess is visible
rather than silent.

spec-kit has a converge step (`/speckit.converge`) after implementing,
which adds tasks to `tasks.md` until the work matches the spec. A
"Done" feature can then go back to "In progress", and the derived state
follows on its own.

## 4. What's waiting

A **Waiting for review** filter in the Documents list's filter menu,
under **Review**, shown when a unit waits. It keeps the documents of the
units whose status is a proposal, derived or written (a team's
`accepted` on `spec.md` takes a feature out), and its count is of units.
The units are listed in folder order, which for spec-kit's numbered or
dated folders is the order they were made. Choosing it opens the folders
above the units it lists.

It's selected when a workspace with a unit waiting opens, unless the
agent has a reply or a question for the user, or filters were left on.
It's remembered per workspace like the other filters.

## 5. Approving (phase 3)

**Approve** on a unit doesn't write a status, since
the unit's state comes from its files. It sends the agent a request with
the preset and the unit, the same way a status request is sent today,
and the plugin's skills map it to the framework's step:

| Preset, state | The button | The agent is asked to (step) | The skills run |
|---|---|---|---|
| spec-kit, specifying | **Approve** | plan it (`plan`) | `/speckit.plan` |
| spec-kit, waiting, no `tasks.md` | **Approve** | break its plan into tasks (`tasks`) | `/speckit.tasks` |
| spec-kit, waiting | **Approve** | implement its tasks (`implement`) | `/speckit.implement` |
| spec-kit, done | **Check it's complete** | check the work is complete against its spec (`converge`) | `/speckit.converge` |
| OpenSpec, waiting | **Approve** | apply the change (`apply`) | `/openspec-apply-change` |
| OpenSpec, ready to archive | **Archive** | archive it (`archive`) | `/openspec-archive-change` |

In progress and archived units have no button. **Check it's complete**
and **Archive** come once the work is finished, not after a review; they
stay so a finished unit's next step is one click too (decided 2026-12-09). `approvalStep` and
`UNIT_STEPS` in `packages/core/src/presets.ts` hold the first three
columns. Folio names only the step; the `review` and `review-loop`
skills map it to a command, the project's own first, as its `CLAUDE.md`
says (decided 2026-12-09: the app doesn't name a command a project may
not use).

- **Where it's asked.** At the end of the unit's line in the document
  header (§2), on any of its parts. Once asked, the button reads
  "Approved" (or "Archive: asked") until the unit's state moves on or
  the note is resolved.
- **What it stores.** An `approval` on the note on the unit's main
  document (`spec.md`, `proposal.md`): the step asked for and the unit's
  state then, `{ "step": "implement", "state": "waiting" }`
  ([document-notes.md](document-notes.md) §1). Its comment and any status
  asked for stay. An approval isn't a status, so it doesn't reuse
  `requestedStatus`, where "approved" means a status change on any other
  document. With an agent in a review loop on the folder it's sent at
  once, as **Save and send** does; without one, the user sends it with
  **Send** or **Copy**.
- **What the agent gets.** In the review notes' text
  (`approvalRequest` in `packages/core/src/reviewNotes.ts`), a unit's
  main document's approval is this line:

  ```
  Approve: I've approved the spec-kit feature specs/001-photo-albums
  (waiting for review). Go ahead with its next step: implement its
  tasks (step `implement`). Don't change its status line.
  ```

  The copied text and the MCP server's notes share this formatter. The
  `review` and `review-loop` skills map the step to a command (the table
  above) and say to name it in the reply. A status asked for on the same
  note is a status change, as anywhere.
- **When it's done.** Once the unit's state differs from the one
  recorded: the agent isn't sent it any more (it's counted as done), and
  the header's "Approved" gives way to the next step's button, if any.
  The user still resolves the note, as any.
- **Needs the next Folio MCP server.** An older one (0.9.0) reads a note
  with only an approval as no note: the approval reaches the agent only
  through **Copy**, or once the server is updated. Decided 2026-12-09:
  a field of its own over reusing `requestedStatus`, at that cost.

Not built: **Approve** in the unit row's context menu, and the approval
in the note's own editor and hover card (they show its comment and
status, as before).

## 6. Demo and docs (phase 4)

- **The live demo:** an `openspec/` folder in the Relay repository
  (`demo/relay/openspec/`), rather than a second repository: the demo
  opens one workspace, and Relay is a project that might use OpenSpec. It
  has a living spec (`specs/delivery`) and three changes:
  `add-dead-letter-queue` waiting for review, with two of the agent's
  notes on its proposal (`demo/seed-marks.json`); `add-event-filters` in
  progress; and `add-delivery-receipts`, archived. The demo still opens
  on the README: the agent's questions keep the **Waiting for review**
  filter off.
- **docs-site:** the page `guide/spec-kit-and-openspec.md`: what Folio
  reads, the states, **Approve**, the setting, and the versions each
  preset was checked with. **Draft, plan, implement** links to it, and
  the settings reference lists `frameworks`.

## Phases

1. **The core** (done): detection, each document's part, units and
   their derived state, with fixture layouts and tests.
2. **The app** (done): units in the Documents list and the header, the
   **Waiting for review** filter, and the setting.
3. **Approving** (done): the request with `preset` and `unit`, and the
   plugin's skills.
4. **Demo and docs** (done): an OpenSpec folder in the demo's Relay
   repository, and a docs-site page.

## Risks

- **Framework churn.** Both frameworks change often, and a preset that's
  wrong for the current version is worse than none. Mitigations: fixture
  layouts per version, the versions named in the docs, and the
  **Framework** setting to turn a preset off.
- **A wrong derived state.** It's shown as derived, a status line
  overrides it, and it should be checked against real repositories before
  release (§3).
