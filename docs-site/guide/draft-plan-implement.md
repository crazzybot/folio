# Draft, plan, implement

With Folio's plugin, Claude Code can take a change from an idea to code in
three steps, each one reviewed in Folio: it drafts the specs, plans the
work, then implements it. You make every decision in the documents, next
to the text it's about, and you start each step.

```
/folio:draft      ──► specs and ADRs ──► you accept them
/folio:plan       ──► the plan       ──► you ask for the implementation
/folio:implement  ──► the code, ticking each task ──► implemented
```

This is the way to work when a wrong start would be expensive: a format
that's stored or shared, an interface a team agrees on, a migration, a
change others build on. The agent picks it for such a change on its own,
and says so; ask for documents (`/folio:draft`, "write a spec"), or to
agree on them before code, and it works this way for any change. For new
work, UI and most other changes, it builds first and writes the specs as
it goes: see [Build first](./build-first#which-way).

You need the desktop app and Folio's plugin in Claude Code (see
[Connect the agent](./review-loop#connect-the-agent)). Each step ends in a
[review loop](./review-loop#review-in-a-loop): the agent waits for your
notes, so you can stay in Folio.

## 1. Draft

Run `/folio:draft` with what to write, such as `/folio:draft a spec and
the ADRs for the export feature`. The agent writes the documents and puts
every open question on the passage it's about. Answer them in Folio, mark
up anything else, and **Send**. See
[Questions from the agent](./review-loop#questions-from-the-agent).

When a document is ready, accept it in the
[note on the whole document](./marking-up#a-note-on-the-whole-document).
However you review, in one batch or note by note, the agent waits until
every document it wrote is accepted. Then it says so in its reply to the
last one, and names the next step. It doesn't start it on its own.

## 2. Plan

Run `/folio:plan`, or send a message from Folio such as "plan it". The
agent turns the accepted specs into task lists, in phases, each task
linked to the part of the spec it builds.

- **One plan per change.** A first build, a feature or an improvement
  each get their own plan. A plan follows the change, not the spec: the
  first build of a game with gameplay, art and balance specs is one plan
  across all three.
- **Where it goes.** A change to one spec gets its plan in that spec, as
  its last section, **Plan**. A change across several specs gets its own
  document in `plans/`, and each spec's status links to it:
  `Status: accepted: planned in first-build`.
- **Review it as any document.** The agent puts its open points on the
  tasks, or on the spec passages they're about. When the plan is right,
  ask for the implementation: that approves it.

## 3. Implement

Run `/folio:implement`, or send "go on to the implementation". The agent
works through the tasks in order. See
[While the agent implements](./review-loop#while-the-agent-implements).

- **It ticks each task as soon as it's done**, before the next one, so
  the count beside the plan's status (**3 of 8 tasks**) moves as it
  works.
- **A finished plan shrinks.** With the last tick, the task list becomes
  a few lines on what was built, with the date and the commit or pull
  request once there is one. The next change gets a new list.
- **Its questions** go on the task, or on the spec passage they're about.
  It goes on with the tasks that don't depend on them.

## Statuses

The status line says where each document is:

| Status | When |
|---|---|
| `draft` | While it's written and reviewed |
| `accepted` | When you accept it. Only you set it |
| `in-progress` | From the plan's first tick, on the plan and the specs it builds |
| `implemented` | With the plan's last tick |

The agent sets `in-progress` and `implemented` itself. ADRs stay
`accepted`: they record decisions, not work to build. When a later change
revises an implemented spec, it goes back to `draft` and round again.

## With spec-kit, OpenSpec or your own templates

The plugin follows your project's way of working. It installs nothing and
adds no files of its own:

- It writes where your project keeps specs and plans, in their shape, as
  your `CLAUDE.md` or `AGENTS.md` describes.
- With spec-kit or OpenSpec, `/folio:plan` writes their `tasks.md`, and
  `/folio:implement` ticks it, rather than making a plan beside it. Their
  files have no status line, and the agent adds none.
- You can use the framework's own commands for a step and Folio only to
  review: `/folio:review-loop` works on any document.

Folio also shows each spec-kit feature and OpenSpec change as one row,
with its state, and lets you approve it for the next step: see
[spec-kit and OpenSpec](./spec-kit-and-openspec).
