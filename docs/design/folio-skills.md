# Folio skills: draft, plan, implement

Status: implemented (2026-12-04). Builds on [review-loop.md](review-loop.md),
[agent-questions.md](agent-questions.md), [task-progress.md](task-progress.md)
and [send-message.md](send-message.md). Made the second way by
[build-first.md](build-first.md): for a change, the agent builds first and
writes the specs as it goes; this lifecycle is for agreeing on the
documents before code.

The Folio plugin has `/folio:draft`, `/folio:implement`, `/folio:review` and
`/folio:review-loop`. Together they almost make a way of working: the agent
writes a spec, the user reviews it in Folio, the agent builds it. One step
is missing. Nothing turns an accepted spec into the task list that
`/folio:implement` works through, so the user writes the plan, or asks for
it in words each time.

This design adds `/folio:plan` and sets out the whole lifecycle, so a
project needs nothing but Folio and its plugin to go from an idea to code:

```
/folio:draft ──▶ specs ──review──▶ accepted
                                      │
/folio:plan  ──▶ plan for the change ──review──▶ approved
                                                   │
/folio:implement ──▶ code, ticking tasks ──review──▶ implemented
```

Every step ends in a review loop: the user answers the agent's notes in
Folio, and sends a message ("go on to the plan") to start the next step.
Specs are approved by their status (`accepted`). A plan has no status of
its own when it's a section of an accepted spec: asking for the
implementation approves it, and the first tick moves the spec on to
`in-progress`.

Many projects already use a framework for this: spec-kit, OpenSpec, BMAD,
their own templates and folders. The skills must work beside them without
getting in the way.

## Decisions

| Question | Decision |
|---|---|
| The lifecycle | draft → plan → implement, each a skill, each ending in a review loop |
| What a plan is | GitHub task lists, one task per step that can be checked on its own |
| One plan for what | One per change: a first build, a feature, an improvement. Not one per spec: a change can build several specs, and a spec is built by several changes over time |
| Where it goes | When the project has no place of its own for plans: a change within one spec puts its plan in that spec, as its last section, **Plan**; a change across specs gets its own document in `plans/`, beside the specs folder |
| Ticking tasks | Each task is ticked in the plan as soon as it's done, before the next one starts; never a batch at the end |
| Moving to the next step | When every document of a step is approved, the agent names the next step, once; the user starts it, from Folio or the terminal. A skill never starts the next one on its own |
| With a framework | The project's conventions win: its folders, templates, file names, status words and commands. The skills add notes and the review loop, nothing else |

## 1. The lifecycle

- **Draft.** `/folio:draft` writes the spec (or ADR) and puts every open
  point on its passage. Unchanged.
- **Plan.** `/folio:plan` reads the accepted specs of a change and writes
  its plan: the tasks that build it, in order. Questions about the split
  go on the task or on the spec passage they're about. New (§2).
- **Implement.** `/folio:implement` works through the plan's tasks and
  ticks each one as it's done. Firmer about ticking (§3).
- **Review.** `/folio:review` and `/folio:review-loop` address notes on any
  of these documents. Unchanged.

A plan follows the change, not the spec. Specs say what the product is;
a plan says how to get from the code as it is to that. A game with
gameplay, art and balance specs gets one plan for its first build, across
all three, then a plan for each improvement after it. A change within one
spec keeps its plan in that spec, so the user follows one document from
the first draft to the last tick, and Folio's task count
([task-progress.md](task-progress.md)) shows on it.

Each skill can be used alone: a plan the user wrote by hand works with
`/folio:implement`, and a spec written outside Folio works with
`/folio:plan`.

Status lines carry the step. A spec is `draft` while it's written and
reviewed, `accepted` when the user approves it. Planning it doesn't change
the word: there's no `planned` among Folio's statuses
([frontmatter-metadata.md](frontmatter-metadata.md)), and a new one would
show as unknown in every other project. The plan goes in the status's
detail instead, with a link to it: `Status: accepted: planned in
[first-build](../plans/first-build.md).` A plan in its own document
has a status line too, `draft` while it's reviewed; a plan section shares
its spec's. The user approves a plan by starting the implementation (a
message from Folio, or a request in the terminal). From the first tick the
plan, and the specs it builds, are `in-progress`; with the last,
`implemented`. Only the user changes a status to `accepted` (in a note's
status change, as now); the agent sets `in-progress` and `implemented` on
its own as it works, without asking.

A later change that revises an `implemented` spec takes it round again:
`/folio:draft` sets it back to `draft` while it's revised, the user
accepts it, and its new plan takes it through `in-progress` to
`implemented`. The spec's status always says whether what it describes is
built.

### The flow, step by step

A step ends at a point the agent can see on disk, whatever way the user
reviews: one batch of notes for every document, or a reply to each note
as it comes. After each round the agent reads the status lines of the
documents in the step, and acts only when the last one changes.

| Step | Its documents | It ends when | Then the agent |
|---|---|---|---|
| Draft | The specs and ADRs it wrote or revised | Every one is `accepted` | Answers that last status change, in Folio and here, with the next step: "All 4 accepted. Next: a plan for them, `/folio:plan`." Then waits |
| Plan | The plan | The user asks for the implementation | Starts implementing: that request is the approval |
| Implement | The plan's tasks | The last task is ticked | Sets the plan and the specs it built to `implemented`, says what's done, and waits for the review |

- **Before the end, nothing about the next step.** While some documents
  are still `draft`, the agent addresses the notes and waits, however many
  rounds that takes. Accepting three specs out of four starts nothing.
- **The user starts each step**, with a message from Folio ("go on to the
  plan") or a request here. The suggestion only names it. A message can
  accept and start at once ("accepted, plan it"), as any message can.
- **ADRs stay `accepted`.** An ADR records a decision, not work to build:
  the implement step never changes its status. Specs go to `implemented`
  with the plan that builds them; a spec that the plan builds only in part
  stays `in-progress` until the plan that finishes it.
- **A spec the user rejects or defers** leaves the step: the agent counts
  only the documents still in it, and says which ones it left out when it
  names the next step.

## 2. `/folio:plan`

`/folio:plan [specs or change]`:

1. Find the change: the specs named, or else the ones the user has just
   accepted. Read them, and the ADRs and code they touch.
2. Write the plan with the agent's own editing tools:
   - One spec: a **Plan** section at its end. The rest of the spec stays
     as accepted.
   - Several specs: `plans/<change>.md`, with a status line
     (`Status: draft.`) and links to the specs it builds. Each of those
     specs gets the plan in its status detail (`Status: accepted: planned
     in [first-build](../plans/first-build.md).`), so a reader of the spec
     finds its plan.
   - Phases when the work is large, each a subheading with its own task
     list.
   - One task per change that can be built and checked on its own, small
     enough to tick within a session. A task names what it changes and how
     it's checked (a test, a check from the project's CLAUDE.md).
   - Each task links to the spec section it builds, so a question about it
     can go on either. In a plan across specs, that's how the reader sees
     which spec a task serves.
3. Put open points on their passages with `folio_add_notes`, as
   `/folio:draft` does: the order of phases, a task that may not be
   needed, a part of the spec that's too vague to plan.
4. Wait for the review as `/folio:review-loop` does. When the user asks
   for the implementation, the plan is approved: implementing it is the
   next step, and the user starts it.

The plan doesn't repeat the spec. When planning shows the spec is wrong or
incomplete, the agent puts a `decision` on the spec passage, as
`/folio:implement` does for code that has to differ from it.

## 3. `/folio:implement`: tick as you go

Step 2 already says to tick a task "at once, not at the end". Agents still
finish a batch of tasks and tick them together, and the user, watching the
count in Folio ([task-progress.md](task-progress.md)), sees nothing move
and then everything at once. The skill says it plainly:

- Tick a task in the plan right after it's done, before starting the next
  one, even when several are done in one go. The tick is its own edit.
- A task is done when its check passes, not when its code is written.
- A task set aside for an answer stays unticked, with the note on it.
- With the first tick, set the plan's status, and its specs', to
  `in-progress`; with the last, to `implemented`. ADRs keep `accepted`. A
  framework's tasks file keeps its own status, if it has one at all.

## 4. With a framework

The skills are commands the user runs, not rules the project follows. They
install no hooks, write no config and add no files of their own. Where a
project has its own way, the skill follows it:

- **Its conventions first.** Before writing, the skill reads the project's
  CLAUDE.md (or AGENTS.md) and looks for its spec and plan folders and
  templates. It writes there, in that shape.
- **Its documents, not copies.** When the framework already has a tasks
  file, `/folio:plan` writes or revises that file, and `/folio:implement`
  ticks it. It never makes a second plan beside it. The two checked
  (2026-12):
  - spec-kit: one folder per feature, `specs/<feature>/`, with `spec.md`,
    `plan.md` (the technical plan) and `tasks.md` (the task list). The
    plan step writes `tasks.md`; `plan.md` stays the framework's.
  - OpenSpec: one folder per change, `openspec/changes/<id>/`, with
    `proposal.md`, `design.md`, spec deltas and `tasks.md`, whose
    checkboxes the agent ticks as each task lands. Its main specs are in
    `openspec/specs/`. A change is already the unit of a plan here, as in
    §1.
- **Its status words.** When a document's status uses other words or
  another place (frontmatter, a table), the skill keeps them. When the
  framework has no status at all, as neither spec-kit nor OpenSpec does,
  the skill adds none: progress is the ticked tasks, and the step ends
  when the user says so.
- **Its commands.** When the framework has its own command for a step
  (spec-kit's `/speckit.tasks` and `/speckit.implement`, OpenSpec's
  `/openspec-propose` and `/openspec-apply-change`; the exact form varies
  by agent), the user can run that instead, and use the Folio skills only
  to review: `/folio:review-loop` works on any document.
- **Notes stay in Folio.** The skills put questions in Folio's notes, in
  `~/.folio`, and never write them into the framework's files as comments
  or extra sections.

## 5. Docs

- The plugin's README and the user docs (`docs-site/`) get a page on the
  lifecycle: the three steps, with one example from spec to code.
- The MCP server's instructions name the lifecycle in a line, for agents
  without the plugin.

## Later

- A `/folio:next` that reads the documents' statuses and says which step
  comes next.

## Plan

One change, within this spec, so the plan is here. The plugin ships from
`main` (`docs/releasing.md`), so the skills, the docs and the site change
in one pull request, and users get them when it merges.

### Phase 1: the skills

- [x] Add `plugins/folio/skills/plan/SKILL.md`: find the change, write the
  plan where §2 puts it (a **Plan** section, or `plans/<change>.md` with
  the status detail on each spec), shape the tasks, put open points on
  their passages, wait for the review ([§2](#2-folioplan)). Include the
  framework rules ([§4](#4-with-a-framework)): the project's conventions
  first, a framework's tasks file instead of a new plan, no status where
  it has none. Check: `claude plugin validate plugins/folio`.
- [x] `/folio:implement`: tick each task right after it's done, before the
  next one; done means its check passes; set `in-progress` with the first
  tick and `implemented` with the last, on the plan and the specs it
  builds, never on an ADR ([§3](#3-folioimplement-tick-as-you-go)). Tick a
  framework's tasks file where there is one ([§4](#4-with-a-framework)).
- [x] `/folio:draft`: end the step as the flow says
  ([The flow, step by step](#the-flow-step-by-step)): after each round,
  read the status lines of the documents it wrote; when the last one is
  `accepted`, name `/folio:plan` once in its reply to that status change,
  leaving out the rejected and deferred ones. When it revises an
  `implemented` spec, set it back to `draft`. The framework rules, as in
  the plan skill.
- [x] Raise the plugin's `version` in `plugins/folio/.claude-plugin/plugin.json`
  to 0.7.0. Check: `claude plugin validate .` and
  `claude plugin validate plugins/folio`.

Trying the lifecycle in a scratch project is skipped: the skills are
text, and the next real use will show what to change.

### Phase 2: the MCP server

- [x] Name the lifecycle in the server's instructions
  (`packages/mcp/src/server.ts`), in one sentence, for agents without the
  plugin ([§5](#5-docs)). Check: `npm run typecheck && npm test && npm run
  build` in `packages/mcp`.

### Phase 3: the docs

- [x] `docs-site/guide/draft-plan-implement.md`: a new guide page for the
  whole lifecycle (the steps, where plans go, statuses, frameworks), in
  the sidebar after the review-loop guide, which links to it from a short
  **From draft to plan** part.
- [x] `docs-site/guide/prototype.md`: draft the spec and ADRs, then plan,
  then implement, in place of one `/folio:draft` that writes the plan too.
- [x] `README.md` and `packages/mcp/README.md`: add `/folio:plan` where the
  other skills are named.
- [x] `site/index.html`: the steps say `/folio:draft` writes the spec and
  ADRs, and `/folio:plan` the plan. Check at 375px and 320px.
- [x] A bullet under `## [Unreleased]` in `CHANGELOG.md`. Check:
  `npm run build` in `docs-site`.
- [x] Set this spec's status to `implemented`.
