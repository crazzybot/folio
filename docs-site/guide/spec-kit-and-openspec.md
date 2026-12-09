# spec-kit and OpenSpec

Folio recognizes the folders that [spec-kit](https://github.com/github/spec-kit)
and [OpenSpec](https://github.com/Fission-AI/OpenSpec) write. Each spec-kit
feature and each OpenSpec change shows as one row in the **Documents**
list. Folio works out from the files whether it's waiting for your review,
and lets you approve it for the agent's next step.

Folio only reads these folders. It writes no status into them and adds no
files. Approving asks the agent to run the framework's next step.

## What Folio reads

| Framework | Found by | A unit is | Checked with |
|---|---|---|---|
| spec-kit | a `.specify/` folder at the workspace root | a folder in `specs/` with a `spec.md` | spec-kit 1.4.8 |
| OpenSpec | `openspec/config.yaml`, or `openspec/specs/` or `openspec/changes/` | a folder in `openspec/changes/` (archived ones in `openspec/changes/archive/`) | OpenSpec 2.3.0 |

Inside a unit, Folio names the framework's own files:

- **spec-kit feature:** **Spec** (`spec.md`), **Plan** (`plan.md`),
  **Tasks** (`tasks.md`), the reference files (`research.md`,
  `data-model.md`, `quickstart.md`, `contracts/`) and the **Checklist**
  files (`checklists/`). Ticks in a checklist mean a requirement was
  reviewed, so they don't count as work done.
- **OpenSpec change:** **Proposal** (`proposal.md`), **Design**
  (`design.md`), the spec deltas (`specs/**/spec.md`) and **Tasks**
  (`tasks.md`). The living specs in `openspec/specs/` belong to no change.

Other files in a unit are listed with it, after these.

## In the Documents list

A unit's row shows its state, its name and its task progress ("2/4").
Expand it to see its files in the order above. Hover over the row to see
its state and where Folio got it from. Archived OpenSpec changes are
dimmed. The flat list and search results list the files on their own.

When you open one of the files, the line above the document names its
part and its unit ("Plan · 001-photo-albums"), with links to the unit's
other files. Scrolled down, the bar at the top of the document keeps the
unit's name: click it, or the chevron before it, for the links and
**Approve**.

## Waiting for review

Folio works out a unit's state from its files:

| Framework | State | When |
|---|---|---|
| spec-kit | Specifying | only `spec.md` |
| spec-kit | Waiting for review | a `plan.md` or `tasks.md`, no task done |
| spec-kit | In progress | some tasks done |
| spec-kit | Done | all tasks done |
| OpenSpec | Waiting for review | no task done |
| OpenSpec | In progress | some tasks done |
| OpenSpec | Ready to archive | all tasks done |
| OpenSpec | Archived | in `openspec/changes/archive/` |

A status line your team writes in `spec.md` or `proposal.md` wins over
the state Folio works out. spec-kit's template `Draft` is the exception.

The filter menu has **Waiting for review** under **Review**. It lists
the units waiting for you. When a folder has some, Folio opens with this
filter on, unless the agent has news or questions for you.

## Approve

At the end of the unit's line above the document, a button asks the agent
for the framework's next step:

| State | The button | The agent is asked to |
|---|---|---|
| spec-kit, Specifying | **Approve** | plan it (`/speckit.plan`) |
| spec-kit, Waiting for review, no `tasks.md` | **Approve** | break the plan into tasks (`/speckit.tasks`) |
| spec-kit, Waiting for review | **Approve** | implement its tasks (`/speckit.implement`) |
| spec-kit, Done | **Check it's complete** | check the work against its spec (`/speckit.converge`) |
| OpenSpec, Waiting for review | **Approve** | apply the change (`/openspec-apply-change`) |
| OpenSpec, Ready to archive | **Archive** | archive it (`/openspec-archive-change`) |

Folio keeps the approval with your note on `spec.md` or `proposal.md`.
If Claude Code is waiting for your notes (`/folio:review-loop`), it gets
the approval at once. Otherwise send it with **Send**, or copy it.

Folio names only the step. Folio's plugin for Claude Code picks the
command: the one your project's `CLAUDE.md` names, or else the
framework's. The agent says which it ran in its reply. The button reads
**Approved** until the unit moves to another state, then shows the next
step, if there is one.

An older Folio MCP server doesn't see approvals: update the plugin, or
use **Copy**.

## Turning it off

**Settings → Workspace → Read spec-kit and OpenSpec folders as features
and changes**. Its hint names the frameworks Folio found, and the
versions it was checked with. With it off, these folders are listed as
any others. In `settings.json` it's `frameworks`.

## Working with the plugin

The plugin's commands work with these frameworks too. `/folio:plan` writes
their `tasks.md` and `/folio:implement` ticks it, rather than making a plan
beside it. See [Draft, plan, implement](./draft-plan-implement#with-spec-kit-openspec-or-your-own-templates).

You can try an OpenSpec change in the [live demo](https://crazzybot.github.io/folio/demo/):
open `openspec/changes/add-dead-letter-queue`.
