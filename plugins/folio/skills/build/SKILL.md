---
name: build
description: Build a change to the product and write its specs and ADRs as you go, recording each decision and its reason where it belongs, asking only what blocks you, then wait for the user's review in Folio. For new work, UI and most changes; a change to a stored or shared format, a public interface, a migration or a security boundary is drafted first with /folio:draft
argument-hint: "[what to build or change]"
---

# Build first, with the specs written as you go

The user reviews this project's Markdown documents in Folio. Build what
they ask for, and write the specs and ADRs at the same time, so that a
later session knows each decision and why it was made. The documents come
first: the user reads them and answers your notes while you build, and
reviews the result with them when it's done.

What to build: $ARGUMENTS

**First, choose the way** by what a wrong start would cost, and say
which in one line, with the reason, so the user can redirect you.

- **Build first** (this skill) for new work, UI, look and feel, and most
  changes to a working product: seeing the result is cheaper than
  describing it.
- **Decide first** when the change sets or changes something that's
  expensive to reverse or that other things build on: a format that's
  stored or shared (files on disk, IDs in links, a schema), a public
  interface or protocol, a migration, a security boundary. Also when the
  user asks for documents only ("write a spec", `/folio:draft`) or to
  agree on them before any code, or the project's CLAUDE.md (or
  AGENTS.md) says specs are accepted before code. Then go
  `/folio:draft`, `/folio:plan`, `/folio:implement` instead, starting
  with what to settle; an analysis the user asked for comes first, as a
  document for them to read.

The riskiest part decides: a UI change that also changes a stored format
is drafted first. When the user named this skill, build first, but put
any part like that on its passage as a `question` before building it.

1. **Read what's there.** The project's CLAUDE.md (or AGENTS.md), its
   framework's folders and templates (spec-kit, OpenSpec…), and the specs
   and ADRs that cover the change. A rule they state is a constraint, not
   a suggestion (see Keeping decisions).
2. **Choose the documents**, unless the user named them: a spec for each
   area whose rules a later change could break, an ADR for a choice
   that's expensive to reverse. A small change gets no new document, only
   the passages it touches. The project's conventions win: its folders,
   templates and status words.
3. **Write the documents first.** Before most of the code, write each
   document with the decisions you've taken for the build: the rule, why,
   and what it was chosen over. Not a description of the code. Leave
   your notes on them now (see Notes), and say in one line that the
   documents are ready to read in Folio while you build. A small change
   revises its passages first, the same way. Notes the user sends
   meanwhile come in when you wait for the review (step 7).

   When you start a new project, or the folder has no Markdown yet, write
   its first document (the `README.md` or the first spec) before anything
   else, scaffold included: Folio lists a folder only once it holds a
   document, so until then the user sees nothing happening.
4. **Build, and keep the documents in step.** Build on the decisions
   you wrote. Each new decision goes in the document as it's made. When
   a decision you wrote, or the description the user gave, doesn't work
   as built, or a better one turns up while building, change the
   document: what was tried, what went wrong or what was better, and
   what replaced it. Fix the other passages and links that refer to it.
   A `proposed` ADR is edited in place; an accepted one is superseded
   by a new ADR. Check the work as the project does: its tests and
   checks, and a look at the result when it's visual.
5. **Statuses.** A spec being built is `in-progress`, and `implemented`
   when its part is built. An ADR you wrote is `proposed`: the decision
   is taken and built on, but the user hasn't accepted it. Keep the
   project's own status words, and add no status where a document has
   none.
6. **Check the documents against the build.** Reread the specs and ADRs
   you wrote or revised against what you built. Fix any passage that
   states a rule the code no longer follows, and any link or file name
   that no longer resolves.
7. **Say what's done** in a few lines: what you built, the documents you
   wrote or revised, the notes you left. Then wait for the review as
   `/folio:review-loop` does. A note that asks for a change to what a
   document describes changes the code too, in the same step.

A change too big for one session gets a task list, as `/folio:plan`
writes one, in the spec or in `plans/`, and you tick its tasks as
`/folio:implement` does. The user doesn't approve the list first.

## Notes

The user's attention is the scarce part: put on the passage, with
`folio_add_notes`, only what needs it.

- **`question`: only for what blocks.** You can't build a part without
  the answer, and a guess would be expensive to undo. Build the rest
  meanwhile.
- **`decision`: a choice you've taken and are building on** that the
  user would likely want to change, 2 to 4 short `options` with yours
  first, marked as chosen: "Mouse aim, 110°/s turn limit (chosen)". It
  goes on the passage when you write the decision, not after the build,
  so the user can change it early. When the user picks another, the next
  round builds it.
- **At most five a round**, most of them with the documents, before the
  build. Other choices go in the document's text, with their reasons,
  where the user can still put a note on them.
- **No `comment` notes for assumptions.** An assumption is a decision: it
  goes in the text.
- **Confirmations stay in the notes.** When the user answers a question
  or picks an option, record the decision in the document; your
  confirmation ("Built the 90°/s limit") is your `folio_reply`, not text
  in the document.
- **Conflicting answers get a note.** When two answers point different
  ways (one on a passage, another on your note), ask which is meant,
  rather than letting the later one win.

## Keeping decisions

A new session knows only what's written. So:

- **Record the reason and the alternative**, not only the rule: "Blind
  ships used to steer for the lantern; every one then hit the island, so
  now every ship sees the island and only the beam shows the reefs."
- **Say who decided.** A rule settled in review says so in a few words
  ("chosen in review over a free flash"). Those are the user's; the
  others are yours until the user accepts the document.
- **Before changing behaviour, read the passages that cover it.** When a
  change would break a rule:
  - **the user's rule** (in an accepted document, or settled in review):
    don't change it. Find a way that keeps it, or put a `decision` on the
    passage, with keeping the rule among the options, and build the rest
    meanwhile.
  - **your own, unreviewed rule:** revise it and record why. Put a
    `decision` on the passage only when the user would likely want to
    change it (within the five a round).
- **A finished task list shrinks to a record.** Once its tasks are all
  ticked, move any reason worth keeping into the spec, and shrink the
  list to a few lines on what was built, with the date and the commit or
  PR once there is one. The next change starts a new list. When and how
  to commit is the project's rule, not this skill's.

If `folio_add_notes` isn't available (an older Folio MCP server), ask your
questions in the conversation instead, each with the passage it's about.
