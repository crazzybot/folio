# Build first: write the specs while building

Status: implemented (2026-12-04). Changes [folio-skills.md](folio-skills.md)
(draft → plan → implement) and [review-loop.md](review-loop.md).

Today the Folio skills ask for the specs first. `/folio:draft` puts every
open point on its passage and waits until every document is `accepted`;
`/folio:plan` needs accepted specs; `/folio:implement` needs a plan. So
the code waits on the documents, and the documents wait on the user.

This design adds a second way, **build first**: the agent builds and
writes the specs and ADRs at the same time, records each decision and its
reason where it belongs, asks only what blocks it, and the user reviews
the documents and the result together. When the user asks for a
change, the agent chooses the way by what a wrong start would cost, and
says which: build first for new work, UI and most changes; decide first
for a change that's expensive to reverse, and whenever the user wants to
agree on the documents before any code is written.

## Why

We built the same small game, a 3D game in one HTML file, four ways with
Claude Code, on the same description:

| Run | How | Time to a first playable build | Result |
|---|---|---|---|
| 1 | Chat only, no documents | 20 min | Looked striking, no questions asked |
| 2 | Draft → plan → implement | About an hour, 50 min of it on questions | Flatter. Each answer became a rule the agent kept to, and the plan built the look in pieces |
| 3 | Build first, through a prompt | 20 min, with 2 specs and 4 ADRs | As good as run 1. Six changes followed in 10 minutes |

Then each of runs 1 and 3 got a new session and a request whose easiest
answer undoes a decision made earlier, for a reason:

- **Chat only:** the new session undid it. It deleted the code comment
  that held the rule and wrote the opposite; the reason was only in a
  commit message it never read. Its change looked like an improvement.
- **Build first:** the new session read the spec and the ADR first, and
  kept the rule. But it ran `/folio:draft` on its own, wrote the change
  into the spec, and stopped for the user to accept it: the way of
  working had been in the earlier session's prompt only, and the MCP
  server's instructions describe draft → plan → implement.

Three lessons:

1. **Specs pay off on later changes, not the first build.** What
   survives a new session is what's written down: the rule and its
   reason.
2. **Settling taste before anything exists costs more than it gives.**
   Questions about the look, feel and numbers are better answered after
   the user has seen the result.
3. **The way of working has to persist too.** A skill the new session
   picks on its own, and the server's instructions, decide how it works.

## Decisions

| Question | Decision |
|---|---|
| The two ways | **Build first** (build and document together, review after) and **decide first** (draft → plan → implement, as now) |
| Choosing the way | By what a wrong start would cost, not by how the request is worded (chosen in review over build first for every change). Build first for new work, UI, look and feel, and most changes. Decide first for a stored or shared format, a public interface or protocol, a migration or a security boundary; and when the user asks for documents only (`/folio:draft`, "write a spec"), asks to agree before code, or the project's CLAUDE.md says so. The agent says which way it took, in one line, so the user can redirect it |
| The skill | A new `/folio:build`. `draft`, `plan` and `implement` keep their flow |
| Which documents | The agent decides, unless the user names them: a spec per area whose rules a later change could break, an ADR for a choice that's expensive to reverse. A small change revises the passages it touches and adds no document |
| What a decision records | The rule, why, and what it was chosen over. Not a description of the code |
| Notes | A `question` only for what blocks the agent. A `decision` for a choice the user would likely want to change, already built, with the built option first. At most five a round. Everything else goes in the document's text, except the agent's confirmation of the user's answer or chosen option, which stays in its reply to the note |
| Rules already written | A change that would break a rule a spec or ADR states asks first, on that passage, when the user made the rule. The agent may revise its own unreviewed rules, recording why; a `decision` note only when the user would likely want to change it |
| Statuses | Specs go `in-progress` while built, `implemented` when built. ADRs the agent wrote are `proposed` until the user accepts them |
| Finished plans | Shrink to a few lines on what was built, with the date and the commit or PR. The next change gets a new task list |
| Notes in review | When a note asks for a change to what a document describes, the agent changes the code too, in the same step |
| Persistence | The skill descriptions and the MCP server's instructions carry the default, so a new session follows it. The skills still write no config |

## 1. The two ways

```
Build first (default for a change)
/folio:build ──▶ code + specs + ADRs together ──review──▶ notes ──▶ code + docs
                                                   ▲                    │
                                                   └────────────────────┘

Decide first (when asked)
/folio:draft ──▶ specs ──▶ accepted ──▶ /folio:plan ──▶ /folio:implement
```

Build first suits work where seeing the result is cheaper than
describing it: prototypes, games, UI, a first version, most changes to a
working product. Decide first suits work where a wrong start is
expensive: a format that's stored or shared (files on disk, IDs in
links, a schema), a public interface or protocol, a migration, a
security boundary, a change others build on. Each can follow the other
in one project: a change is built first, and a later, riskier one is
drafted and accepted before code.

The game runs are the evidence for build first, and they were about
taste: a small, new project where nothing else depended on the code.
Folio itself was built the other way, `analyze → design → build`: an
analysis the user read, then a design with its phases, then the code. It
worked well because most of Folio's decisions (document IDs, the marks
format, the sanitizer, the MCP protocol) are expensive to reverse. So
the agent chooses by risk, not by how the request is worded:

- **It says which way it took**, in one line with the reason ("Drafting
  first: this changes the marks format"), so the user can redirect it.
- **The riskiest part decides.** A UI change that also changes a stored
  format is drafted first.
- **A skill the user names wins.** The agent chooses only when the user
  asks for a change without naming one:

  | The user | The way |
  |---|---|
  | Runs `/folio:draft`, asks for documents only, or to agree first | Decide first, always |
  | Runs `/folio:build` | Build first. A part that's expensive to reverse is asked about on its passage, as a `question`, before it's built |
  | Asks for a change in the chat, naming no skill | The agent chooses by risk, and says which |
- **An analysis comes first when asked for**, as a document for the user
  to read (`/folio:draft`); the design that follows carries its plan
  (`/folio:plan` writes it into the spec).

## 2. `/folio:build`

`/folio:build [what to build or change]`:

1. **Read what's there.** The project's CLAUDE.md (or AGENTS.md), its
   framework's folders and templates, and the specs and ADRs that cover
   the change. A rule they state is a constraint, not a suggestion (§4).
   Then **choose the way** (§1) and say it in one line; a change that's
   expensive to reverse goes to `/folio:draft` instead.
2. **Choose the documents**, unless the user named them. A first build of
   a game might get a gameplay spec, a look-and-feel spec and an ADR for
   the renderer; a small change gets none, only revised passages. The
   project's conventions win: its folders, templates and status words.
3. **Write the documents first.** Before most of the code, the agent
   writes each document with the decisions it has taken for the build
   (the rule, why, and what it was chosen over) and leaves its notes on
   them, then says in one line that they're ready to read. The user
   reviews them while it builds, as in the third game run, where the
   specs and ADRs came within minutes. Leaving them until the build was
   done, as the first version of the skill did in practice, made the
   user wait for the whole build before reviewing anything (changed in
   review).
4. **Build, and keep the documents in step.** Each new decision goes in
   the document as it's made. When a decision already written, or the
   description the user gave, doesn't work as built, or a better one
   turns up while building, the agent changes the document: what was
   tried, what went wrong or what was better, and what replaced it. It
   fixes the other passages and links that refer to it. A `proposed`
   ADR is edited in place; an accepted one is superseded by a new ADR.
   Check the work as the project does: its tests and
   checks, and a look at the result when it's visual. Notes (§3), few
   of them.
5. **Statuses.** A spec being built is `in-progress`, and `implemented`
   when its part is built. An ADR the agent wrote is `proposed`: the
   decision is taken and built on, but the user hasn't accepted it.
6. **Check the documents against the build.** The agent rereads the
   specs and ADRs it wrote or revised against what it built, and fixes
   any passage that states a rule the code no longer follows, and any
   link or file name that no longer resolves. Keeping them in step
   during the build (step 4) misses what a later change undid.
7. **Say what's done** in a few lines: what was built, the documents
   written or revised, the notes left. Then wait for the review as
   `/folio:review-loop` does.

A change too big for one session gets a task list, as `/folio:plan`
writes one, in the spec or in `plans/`, and its tasks are ticked as
`/folio:implement` does. The user doesn't approve the plan first.
When the last task is ticked, the list shrinks to a short record (§4).

## 3. Notes in build first

The notes are for the user's attention, which is the scarce part. In the
second run, 50 minutes went on answering them.

- **`question`: only for what blocks.** The agent can't build a part
  without the answer, and a guess would be expensive to undo. It builds
  the rest meanwhile.
- **`decision`: a choice the agent has taken and builds on** that the
  user would likely want to change, with its option first, marked as
  chosen: "Mouse aim, 110°/s turn limit (chosen)". It goes on the
  passage when the decision is written, before the build, so the user
  can change it early. The user changes it with a click, and the next
  round builds the new choice.
- **At most five a round**, most of them with the documents, before the
  build. Other choices go in the document's text,
  with their reasons, where the user can still put a note on them.
- **No `comment` notes for assumptions.** An assumption is a decision:
  it goes in the text.
- **Confirmations stay in the notes.** When the user answers a
  question or picks a decision's option, the document records the
  decision; the agent's confirmation ("Built the 90°/s limit") is its
  reply to the note, not text in the document.
- **Conflicting answers get a note.** When two answers point different
  ways (one on a passage, another on the agent's note), the agent asks
  which is meant, rather than letting the later one win.

## 4. Keeping decisions

A new session knows only what's written. So:

- **Record the reason and the alternative**, not only the rule: "Blind
  ships used to steer for the lantern; every one then hit the island, so
  now every ship sees the island and only the beam shows the reefs."
- **Say who decided.** A rule settled in review says so in a few words
  ("chosen in review over a free flash"). Those are the user's; the
  others are the agent's until the user accepts the document.
- **Before changing behaviour, read the passages that cover it.** When a
  change would break a rule:
  - **the user's rule:** don't change it. Find a way that keeps it, or
    put a `decision` on the passage, with keeping the rule among the
    options, and build the rest meanwhile.
  - **the agent's own, unreviewed rule:** revise it and record why. Put
    a `decision` on the passage only when the user would likely want to
    change it (within the five a round).

  This is `/folio:implement`'s rule 5, made stricter by who decided.
- **A finished plan shrinks to a record.** Once its tasks are all
  ticked, the ticked steps tell the next session nothing the code and
  the specs don't. Reasons worth keeping move into the spec; the list
  becomes a few lines on what was built, with the date and the commit
  or PR once there is one. The next change starts a new list rather
  than adding steps to the finished one. A framework's tasks file
  (spec-kit's or OpenSpec's `tasks.md`) is the exception: it stays as its
  framework keeps it (chosen in review). When and how to commit is the
  project's rule (its CLAUDE.md or contributing guide), not the
  skill's: the skill only fills in the commit or PR when one is made.

## 5. Changes to the other skills

- **`/folio:review` and `/folio:review-loop`:** when a note asks for a
  change to what a document describes, change the code with the
  document, and check it as `/folio:build` does. Today they revise the
  documents only, so in build first a note on "Each wreck takes 10"
  would change the spec and leave the game as it was.
- **`/folio:draft`:** run by the user, it always drafts first. Its
  description, which the agent reads when choosing on its own, says
  it's for documents to review before building and the first step of a
  change that's expensive to reverse; other changes to the product go
  to `/folio:build`. Steps unchanged.
- **`/folio:implement`:** unchanged, except that a spec with no plan can
  be built as `/folio:build` does, when the user asks for it, and that
  it shrinks a plan to a record when its last task is ticked (§4).
- **`/folio:plan`:** unchanged.

## 6. Persistence

The skills install no hooks and write no config
([folio-skills.md](folio-skills.md) §4), and this keeps that. A new
session follows build first because what it reads at the start says so:

- **The MCP server's instructions**, loaded in every session with Folio:
  "When the user asks for a change, choose the way by what a wrong start
  would cost, and say which in one line. Build first for new work, UI
  and most changes: build it and keep the specs and ADRs in step as you
  go, record each decision and its reason, ask only what blocks you, and
  never quietly change a rule a document states. Decide first for a
  stored or shared format, a public interface or protocol, a migration
  or a security boundary, or when the user or the project's CLAUDE.md
  asks to agree on documents before code: draft, then plan, then
  implement." They replace today's sentence, which names only draft →
  plan → implement.
- **The skill descriptions**, which the agent uses to pick a skill:
  `/folio:build` for new work, UI and most changes, `/folio:draft` for
  documents the user wants to review before building and for a change
  that's expensive to reverse.
- **The project's CLAUDE.md**, when the project wants decide first for
  everything: the user writes one line ("Specs are accepted in Folio
  before any code is written"), and the skills follow it.

## 7. Docs

- A guide page in `docs-site/`, **Build first**, with the game example:
  one request, the code and the documents, a note, the change. The
  draft → plan → implement page says when to use which.
- The plugin's README, `packages/mcp/README.md` and the main README name
  `/folio:build`.
- The product site's steps start with build first.

## Plan

One change, so the plan is here.

### Phase 1: the skills

- [x] Add `plugins/folio/skills/build/SKILL.md` ([§2](#2-foliobuild),
  [§3](#3-notes-in-build-first), [§4](#4-keeping-decisions)). Check:
  `claude plugin validate plugins/folio`.
- [x] `/folio:review` and `/folio:review-loop`: a note about what a
  document describes changes the code too ([§5](#5-changes-to-the-other-skills)).
- [x] `/folio:draft`: narrow its description; `/folio:implement`: a spec
  without a plan, on request, and a finished plan shrunk to a record
  ([§5](#5-changes-to-the-other-skills)).
- [x] Raise the plugin's `version` to 0.8.0. Check: `claude plugin
  validate .` and `claude plugin validate plugins/folio`.

### Phase 2: the MCP server

- [x] Replace the lifecycle sentence in the server's instructions
  (`packages/mcp/src/server.ts`) with the one in
  [§6](#6-persistence). Check: `npm run typecheck && npm test && npm run
  build` in `packages/mcp`.

### Phase 3: try it

- [x] Repeat the new-session test on the game: a fresh session, the
  request in the chat, the plugin from this branch. It passes when the
  agent keeps the user's rule, builds the change, and records it in the
  spec without waiting for an `accepted`. Run by the user, on their
  copy of the game.

### Phase 4: the docs

- [x] `docs-site/guide/build-first.md`, in the sidebar before the
  draft → plan → implement page, which links to it ([§7](#7-docs)).
- [x] READMEs and `site/index.html` ([§7](#7-docs)). Check the site at
  375px and 320px.
- [x] A bullet under `## [Unreleased]` in `CHANGELOG.md`. Check: `npm run
  build` in `docs-site`.
- [x] Link this design from [folio-skills.md](folio-skills.md), and set
  this one's status to `implemented`.

### Phase 5: choose the way by risk (from review)

- [x] The agent chooses build first or decide first by what a wrong
  start would cost, and says which ([§1](#1-the-two-ways)): the
  `/folio:build` and `/folio:draft` skills and their descriptions, and
  the server's instructions ([§6](#6-persistence)).
- [x] The guide pages and the CHANGELOG bullet say the same.

### Phase 6: the documents before the code (from review)

- [x] `/folio:build` writes the documents with the decisions it has
  taken and its notes before most of the code, so the user reviews them
  during the build ([§2](#2-foliobuild), [§3](#3-notes-in-build-first)).
  Plugin `version` 0.8.1.
- [x] The guide page and a CHANGELOG bullet say the same.
