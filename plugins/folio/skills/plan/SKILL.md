---
name: plan
description: Turn the accepted specs of a change into a plan with task lists for the user to review in Folio, in the spec or in its own document, putting every open point on the passage it's about, then wait for their review
argument-hint: "[specs or change]"
---

# Plan a change reviewed in Folio

The user reviews this project's specs, ADRs and plans in Folio. Turn the
specs they've accepted into a plan: the tasks that build them, in order,
for `/folio:implement` to work through. A plan follows a change (a first
build, a feature, an improvement), not a spec: one change can build
several specs.

What to plan: $ARGUMENTS

1. Find the change: the specs named above, or else the ones the user has
   just accepted. If it isn't clear which, ask in one line here. Read them,
   the ADRs they build on, and the code they touch.
2. Follow the project's own way first. Read its CLAUDE.md (or AGENTS.md)
   and look for where it keeps plans and task lists, and in what shape.
   When it uses a framework with a tasks file of its own (spec-kit's
   `specs/<feature>/tasks.md`, OpenSpec's `openspec/changes/<id>/tasks.md`),
   write or revise that file, and make no other plan beside it.
3. Otherwise, write the plan with your own editing tools:
   - A change within one spec: a `## Plan` section at the end of that
     spec. Change nothing else in it.
   - A change across specs: its own document, `plans/<change>.md` beside
     the specs folder, with a status line (`Status: draft.`) and links to
     the specs it builds. Add the plan to each spec's status line as its
     detail, keeping the status word: `Status: accepted: planned in
     [<change>](../plans/<change>.md).`
4. Shape the tasks:
   - GitHub task lists (`- [ ]`), in the order to build them. Phases when
     the work is large, each a subheading with its own list.
   - One task per step that can be built and checked on its own, small
     enough to finish in a session. Say what it changes and how it's
     checked: a test, or one of the project's checks.
   - Link each task to the spec section it builds. Don't repeat the spec.
5. Put each open point on its passage with `folio_add_notes`, as
   `/folio:draft` does: the order of phases, a task that may not be
   needed, a part of a spec too vague to plan. When planning shows a spec
   is wrong or incomplete, put a `decision` on the spec's passage instead
   of changing it.
6. Tell the user in one or two lines what you planned, how many tasks, and
   how many notes you left. Then wait for their review as
   `/folio:review-loop` does, and record each answer in the plan or the
   spec when it comes back.

Don't start implementing. When the user asks for the implementation, that
approves the plan: carry it out as `/folio:implement` does. Don't change a
status word to `accepted` yourself, and leave a framework's files without
a status line as they are: the ticked tasks show the progress there.

If `folio_add_notes` isn't available (an older Folio MCP server), ask your
questions in the conversation instead, each with the passage it's about.
