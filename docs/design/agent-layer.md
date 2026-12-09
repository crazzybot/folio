# A map of the code for coding agents

Status: in-progress: steps 1 to 3 of 4 in §6 are done; step 4's fixes are in review (#278 to #282).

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
  index.md            # the big picture, rules across packages, what's kept twice, recipes
frontend/CLAUDE.md    # the package's own rules and traps; points to docs/agent/
desktop/CLAUDE.md
packages/core/CLAUDE.md
packages/mcp/CLAUDE.md
```

**`docs/agent/`** holds the part that crosses packages; the name says who
it's for (settled in review, over `docs/internals/` and
`docs/architecture/`). It's one file, `index.md`. It began as an index and
eight subsystem files, which the measurements in §7 and §8 showed weren't
worth their reading: they were cut (settled in review), and the few rules
in them that no code comment states moved into the index.

**A `CLAUDE.md` in each package** holds what only applies inside it: its
own rules and traps, and a line pointing to `docs/agent/`. Claude Code
loads a folder's `CLAUDE.md` when it works on files in that folder, so the
agent gets it without having to remember to read it. Only `CLAUDE.md`, not
`AGENTS.md` beside it or imported by it (settled in review).

**A recipe that spans every package**, such as adding an IPC call, goes in
`index.md`, not in a package's `CLAUDE.md`: an agent starting from another
package would never load it there (settled in review).

**The root `CLAUDE.md`** gets one line: read `docs/agent/index.md` before
designing a change or fixing a bug.

## 3. What goes in it

`index.md` says only what the code's comments can't, because no single
file is the place for it:

1. **The big picture**: how the packages and processes fit, and where
   each area starts, by file.
2. **Rules everywhere**: what must stay true across packages, each with
   the reason in a few words.
3. **Kept in two places**: what's copied between packages with nothing
   checking the copies agree.
4. **Traps**: what fails quietly across packages.
5. **Recipes**: the common changes that cross every package, each a
   numbered list of files.

What applies inside one package goes in its `CLAUDE.md`, and what applies
inside one file goes in that file's comments.

Rules for the text:

- Every line should save the agent reading several files, or stop it from
  breaking something. If grep answers it in one step, leave it out.
- Name files and functions; never give line numbers.
- Link to the design doc for a decision instead of repeating it.
- Keep each file under about 150 lines. A longer file is turning into an
  explanation of the code: cut detail. This is a guideline; the check in
  §5 doesn't count lines (settled in review).
- Say what is, not what's planned. Like the rest of the repository, it's
  public.

## 4. Keeping it current

A map that's out of date is worse than none: the agent trusts it, plans
from it, and finds out in the code.

**The update rule.** A pull request that changes something the map states
updates the map in the same pull request. That covers a file it names, a
rule, or a recipe's steps. This goes in the root
`CLAUDE.md` next to the rule for design docs. The `commit` skill stays
project-agnostic: it already updates the docs the project's rules ask for,
so the rule lives only in `CLAUDE.md` (settled in review). A change the map doesn't mention needs nothing.

## 5. The check

`scripts/check-agent-docs.mjs` reads every file under `docs/agent/` and
each package's `CLAUDE.md`, and fails when:

- a repository path in backticks (`frontend/src/useMarks.ts`) doesn't
  exist;
- a name in a table row that starts with a file isn't found as a word in
  that file;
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
   the rules and recipes. Done: the results are in §7 and §8, and the map
   was cut back.
4. Fix the problems the maps found, each in its own pull request, and
   drop what each fix makes needless from the index's **Kept in two
   places** and **Traps**. Until then, the index records them.

   Fixed, each in its own pull request:
   - the mark types and `MAX_ROUNDS`: the frontend and the demo use the
     core's (#278);
   - the document types (`DocumentMeta` and the types it holds): moved to
     a core file without Node, which the frontend uses (#279);
   - the files a link may open: one list, in
     `packages/core/src/linkedFileTypes.ts` (#280);
   - the MCP tools the plugin's skills name: a test checks they exist
     (#281);
   - the git state and `AgentSession`: one definition, in
     `packages/core/src/desktopState.ts` (#282).

   Left as they are, and kept in the index:
   - `frontend/src/desktop.d.ts`, the preload's API: the preload runs
     sandboxed and is compiled with Electron's types, which the frontend
     doesn't have, so the frontend can't import its type;
   - the demo's data source: it re-implements the desktop app's IPC in the
     page, which is what the demo is;
   - skipped folders in the scanner and the watcher: each checks a
     slightly different thing (a file to serve, an event's path), and
     both are tested.

   This pull request is merged first; then each fix's pull request drops
   its entry from the index, as the update rule asks.

## 7. First measurement

Six fresh Claude Code sessions (`claude -p`, no MCP servers, reading and
editing only, no checks run), three on `main` without the map and three
with it, each given the same task: an optional `pinned` flag on
highlights, set by the frontend, kept by the store, working in the demo,
and shown as "(pinned)" in the review notes. Averages:

| | Without the map | With the map | Change |
|---|---|---|---|
| Cost | $1.04 | $0.99 | −5% |
| Tokens (input, cache, output) | 2.05 M | 1.90 M | −7% |
| Turns | 44 | 40 | −8% |
| Tool calls | 43 | 39 | −9% |
| Time | 133 s | 128 s | −3% |
| Files the recipe names, missed | 0 of 10 | 0 of 10 | none |

Every run in both arms changed the same files, demo and design doc
included; with the map, the sessions read `index.md`, `marks.md` and
`review-loop.md` first and grepped less. The spread within an arm (with
the map $0.96–1.03, without $0.93–1.14) is about as wide as the gap.

So on this task the map saves a little and prevents no mistake. The task
was easy to get right: the prompt named the demo, and the marks code
already shows the pattern to follow. The map's traps (types kept twice,
the core dropping unknown keys) were never hit.

## 8. Second measurement

A task that crosses every package and names none of the traps (settled in
review): one action that resolves every addressed note in a document,
callable from the frontend, no UI. The prompt doesn't mention the demo,
the IPC layer or the core's rules. Besides the files, each diff was
checked for the details the map warns about: the demo's version,
`unavailableSource`, `assertTrustedSender` and `notifyMarksChanged` in the
handler, and `resolvedFrom` kept so the note can be unresolved.

| | Without the map | With the map | Change |
|---|---|---|---|
| Cost | $1.29 | $1.33 | +3% |
| Tokens | 2.64 M | 2.60 M | −1% |
| Turns | 54 | 57 | +5% |
| Tool calls | 53 | 56 | +5% |
| Time | 139 s | 158 s | +14% |
| Recipe files missed | 0 of 10 | 0 of 10 | none |
| Trap checks failed | 0 of 15 | 0 of 15 | none |

Both arms got every detail right. The sessions with the map read
`index.md`, `marks.md` and up to six other subsystem files and package
`CLAUDE.md` files, then read the code anyway; the spread within each arm
($1.11–1.55 without, $1.12–1.43 with) is wider than the gap.

**What it shows.** On two tasks, the map neither saved a measurable amount
nor prevented a mistake. The code already says most of what the map says:
its files open with comments that explain their part and their rules, and
the existing call sites show each pattern (an agent adding an IPC call
finds the demo's version next to the desktop one). Two caveats: six runs
a task is still few, and both tasks were done by a strong model in a
short session; a weaker model, or a long session whose context is
already full, might gain more from a short map.

**What was done.** The map was cut back to `index.md` and the packages'
`CLAUDE.md` files (settled in review). The subsystem files went; their
rules that the code doesn't state, mostly what's kept in two places, are
in the index.

The map is for contributors' tooling, not a feature users see. It needs no
changelog entry and no change to the user docs.
