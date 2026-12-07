# Build first

With Folio's plugin, Claude Code can build a change and write its specs
and ADRs at the same time. It writes the documents first, with the
decisions it has taken and its reasons, so you can read them while it
builds. It asks only what blocks it, and you review the result and the
documents together. The agent works this way for new
work, UI and most changes; a change that's expensive to reverse it drafts
first (see [Which way](#which-way)).

```
/folio:build ──► code + specs + ADRs ──► you review ──► notes ──► code + docs
                                             ▲                       │
                                             └───────────────────────┘
```

You need the desktop app and Folio's plugin in Claude Code (see
[Connect the agent](./review-loop#connect-the-agent)).

## Why build first

Questions about the look, the feel and the numbers are easier to answer
once you've seen the result. What the documents are for is the next
change: a new session knows only what's written. A rule with its reason in
a spec survives; a rule kept in a code comment, or in a chat you've
closed, is easy for the next session to undo without noticing.

When a wrong start would be expensive, agree on the documents first: see
[Draft, plan, implement](./draft-plan-implement).

## 1. Ask for the change

Run `/folio:build` with what to build, or just ask for a change in the
chat:

```
/folio:build a small browser game: a lighthouse keeper guides ships past the reefs
```

The agent reads your project's `CLAUDE.md` or `AGENTS.md` and the specs
and ADRs that cover the change. It chooses the documents,
unless you name them: a spec for each part whose rules a later change
could break, and an ADR for a choice that's expensive to reverse. A small
change gets no new document, only the passages it touches.

It writes the documents first, within minutes, with its notes on them,
and says they're ready to read. Then it builds. Read them in Folio while
it works: answer its notes and add your own, and **Send** them when
you're ready. It picks them up when the build is done.

For each decision, the documents say the rule, why, and what it was chosen
over. When your description didn't work as written, they say what was
tried and what replaced it.

## 2. Review

When it's done, the agent says what it built and which documents it
wrote, and waits for your notes, as in a
[review loop](./review-loop#review-in-a-loop). Try the result, then read
the documents in Folio.

- **Few questions.** A **question** only for what blocks the agent. A
  **decision** for a choice it has taken and builds on that you may want
  to change, its option first, such as "Mouse aim, 110°/s turn limit
  (chosen)". At most five a round; other choices are in the text, with
  their reasons, where you can still put a note.
- **Change it with a note.** A note on what a document describes changes
  the code too: put "10 hits, not 5" on the spec's passage, **Send**, and
  the next round builds it and revises the spec.
- **Your answers become rules.** The agent writes your answer in the
  document and says it was settled in review. A later session keeps it.

## Rules already written

Before changing behaviour, the agent reads the passages that cover it.

- **Your rules.** A rule in a document you accepted, or one settled in
  review, isn't changed quietly. The agent finds a way that keeps it, or
  asks on the passage, with keeping the rule among the options.
- **Its own rules,** not yet reviewed, it may revise: it records why, and
  puts a **decision** on the passage so you see it.

## Statuses

| Document | While built | When built |
|---|---|---|
| Spec | `in-progress` | `implemented` |
| ADR the agent wrote | `proposed` | `proposed`, until you accept it |

A change too big for one session gets a task list, which the agent ticks
as it works. You don't approve the list first. When its last task is
ticked, the list shrinks to a few lines on what was built.

## Which way

When you ask for a change, the agent chooses by what a wrong start would
cost, and says which way it took in one line, with the reason, such as
"Drafting first: this changes the export format". Tell it otherwise if
you disagree.

- **Build first** for new work, UI, look and feel, and most changes to a
  working product.
- **Draft first** when the change sets or changes something that's
  expensive to reverse or that other things build on: a format that's
  stored or shared, IDs in links, a public interface or protocol, a
  migration, a security boundary. The riskiest part decides.

When you run `/folio:build` yourself, it builds, but asks on the passage
before building a part like that.

## Agree on the documents first

The agent also drafts first when you ask for documents only
(`/folio:draft`, "write a spec"), when you ask to agree on them before any
code, or when your `CLAUDE.md` says so, for example:

```
Specs are accepted in Folio before any code is written.
```
