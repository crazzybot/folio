# A map of the code for coding agents

Status: in-progress: steps 1 and 2 of 4 in §6 are done; measuring it and fixing what the maps found remain.

Most changes to Folio are made with a coding agent. The design docs in
this folder say what each feature does and why. The code says how. Nothing
in between tells an agent where a feature lives, which rules hold across
packages, or which files a common change has to touch. So every session
works that out again. It greps, reads `main.ts` (2,000 lines) and
`marks.ts` (1,300 lines), and follows one call from the UI through the
preload into the core. That costs tokens and time. Worse, a step it misses,
like the demo's data source or the frontend's own copy of the mark types,
shows up only in review, or in the demo after release.

This proposes a short, tracked map of the code, written for agents, and
kept up to date in the same pull request as the code it describes.

## 1. What it's for

The map answers the questions an agent asks before it changes anything:

- **Where does this live?** The entry points of each subsystem and how data
  flows between them, across packages.
- **What must stay true?** Rules that no single file states, such as the
  two kinds of document ID, or the demo behaving like the desktop app.
- **What does this change touch?** A recipe for each common change: every
  file, in order, and the tests that cover it.
- **What breaks quietly?** Traps that the types and tests don't catch.

It doesn't explain how the code works step by step, and doesn't list
functions an agent can find with grep. The agent still reads the files it
changes. The map tells it which files to read, and what not to break.

## 2. Where it lives

```
docs/agent/
  index.md            # start here: the big picture, rules, and the list below
  marks.md            # one file per subsystem
  rendering.md
  …
frontend/CLAUDE.md    # the package's own recipes; points to docs/agent/
desktop/CLAUDE.md
packages/core/CLAUDE.md
packages/mcp/CLAUDE.md
```

**`docs/agent/`** holds most of it; the name says who it's for (settled in
review, over `docs/internals/` and `docs/architecture/`). Subsystems cross packages: marks are
stored by the core, served over IPC by the desktop app, painted by the
frontend, and read by the MCP server. So a subsystem's file can't belong to
one package.

**A `CLAUDE.md` in each package** holds what only applies inside it: its
own recipes and traps, and a line pointing to `docs/agent/`. Claude Code
loads a folder's `CLAUDE.md` when it works on files in that folder, so the
agent gets it without having to remember to read it. Only `CLAUDE.md`, not
`AGENTS.md` beside it or imported by it (settled in review).

**A recipe that spans every package**, such as adding an IPC call, goes in
`index.md`, not in a package's `CLAUDE.md`: an agent starting from another
package would never load it there (settled in review).

**The root `CLAUDE.md`** gets one line: read `docs/agent/index.md` before
designing a change or fixing a bug.

Subsystems, one file each:

| File | Covers |
|---|---|
| `marks.md` | Highlights, bookmarks, the document's note, threads; storing, anchoring, painting; moved documents |
| `rendering.md` | Markdown to React: plugins, sanitizing, links, math, Mermaid, front matter |
| `review-loop.md` | Sending notes, rounds, the MCP server's tools, agents' presence and stop files |
| `documents.md` | The scanner, document IDs, reads and snapshots, search |
| `watching.md` | File watchers and how a change reaches the screen |
| `git.md` | Read-only git: branches, changed documents, marks on other branches |
| `agent-panel.md` | The terminal view, the pty, launching the agent |
| `app-shell.md` | `App.tsx`, the sidebars, the document bar and toolbar, drop-downs, menus, settings |

The map starts with these eight (settled in review). The split follows what
helps the agent, Claude Code above all, find its way: when a file grows
past the size limit in §3, it's split, `app-shell.md` first, likely into
`app-shell.md` and `document-view.md`.

## 3. What goes in a file

Each subsystem's file has the same sections:

1. **What it is**: two or three lines, with links to its design docs.
2. **Files**: a table of the files that matter, with the names worth knowing
   in each. This is the table the check in §5 reads. It lists the files a
   change usually starts from, about ten; other files go in a line under
   it, by path, where the check still finds a rename.
3. **How data flows**: a few lines or a small diagram, across packages.
4. **Rules**: what must stay true, each with the reason in a few words.
5. **Recipes**: the common changes, each a numbered list of files.
6. **Traps**: what fails quietly, and how to notice.

Rules for the text:

- Every line should save the agent reading several files, or stop it from
  breaking something. If grep answers it in one step, leave it out.
- Name files and functions; never give line numbers.
- Link to the design doc for a decision instead of repeating it.
- Keep each file under about 150 lines. A longer file is turning into an
  explanation of the code. Split the subsystem or cut detail. This is a
  guideline; the check in §5 doesn't count lines (settled in review).
- Say what is, not what's planned. Like the rest of the repository, it's
  public.

## 4. Keeping it current

A map that's out of date is worse than none: the agent trusts it, plans
from it, and finds out in the code.

**The update rule.** A pull request that changes something the map states
updates the map in the same pull request. That covers a file it names, a
rule, a recipe's steps, or a new subsystem. This goes in the root
`CLAUDE.md` next to the rule for design docs. The `commit` skill stays
project-agnostic: it already updates the docs the project's rules ask for,
so the rule lives only in `CLAUDE.md` (settled in review). A change the map doesn't mention needs nothing.

**When a feature adds a design doc**, the agent also checks which
subsystem file covers it, and adds a link there.

## 5. The check

`scripts/check-agent-docs.mjs` reads every file under `docs/agent/` and
each package's `CLAUDE.md`, and fails when:

- a repository path in backticks (`frontend/src/useMarks.ts`) doesn't
  exist;
- a name in a **Files** table isn't found as a word in the file on its row;
- a relative link (to a design doc, or another file of the map) is broken.

It runs in CI's `versions` job, next to `release.mjs --check`: it needs
only Node and takes a second. A finding fails the build, not a warning
(settled in review). It can't tell whether a rule is still true.
It does catch most of the drift, because renamed or deleted files and
functions are how maps usually go stale.

The same kind of drift was in the code's comments: the headers of
`frontend/src/demo/marks.ts` and `frontend/src/desktop.d.ts` named a
`marks.ts` in `desktop/src/` after it had moved to
`packages/core/src/marks.ts`. This change fixes them. The check covers
only the map, not comments.

## 6. Rolling it out

1. This doc, `docs/agent/index.md` and `docs/agent/marks.md`, as a sample
   to review.
2. Once they're accepted: the other subsystem files, the packages'
   `CLAUDE.md` files, the root `CLAUDE.md` line, the update rule, and the
   check in CI.
3. Measure it. Give the same small task (for example, a new field on a
   highlight that the agent sees in its review notes) to fresh sessions,
   with the map and without, three runs each, since one run is too noisy
   to compare (settled in review). Compare tokens, tool calls, and the
   files it missed, averaged over the runs. If the map doesn't save much, cut it back to
   the rules and recipes.
4. Fix the problems the maps found, each in its own pull request, once
   every map is written, and drop the trap that each fix makes needless.
   Until then, the maps record them as traps. The first one: the mark
   types are kept twice, in `packages/core/src/markTypes.ts` and
   `frontend/src/types.ts` (settled in review).

The map is for contributors' tooling, not a feature users see. It needs no
changelog entry and no change to the user docs.
