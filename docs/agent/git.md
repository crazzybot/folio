# Git

Read-only git: the branch of each repository in the workspace, its base
branch, its worktrees, the documents changed on the branch, a document's
last commit, and which branch a missing document is on, so its marks wait
there. Design doc: [git.md](../design/git.md).

## Files

| File | Names worth knowing |
|---|---|
| `packages/core/src/git.ts` | `git`, `gitOrNull`, `findGit`, `repositoryDirs`, `filesOnOtherBranches`, `samePath`, `TIMEOUT_MS` |
| `desktop/src/git.ts` | `GitTracker`, `GitState`, `Repository`, `branchesOf`, `lastCommit`, `parseWorktrees`, `parseStatus`, `parseNameStatus` |
| `desktop/src/gitBases.ts` | `chosenBase`, `chooseBase` |
| `desktop/src/main.ts` | `refreshGit`, `openWorktree` |
| `frontend/src/git.ts` | `useGitState`, `repositoryOf`, `changesById`, `branchLabel`, `commitSentence` |
| `frontend/src/types.ts` | `GitState`, `GitRepository`, `GitChange` |

## How data flows

```
workspace watcher, or a repository's HEAD / worktrees changing (GitTracker's own watches)
  → refreshGit: scanWorkspace for the documents' folders → GitTracker.refresh
      repositories: the workspace's own, and nested ones with a .git of their own
      each: branch, head, worktrees, base (chosenBase, else found), changes since the merge base + uncommitted
  → "git:changed" → useGitState → the status bar, folder rows, the Changed filter, the letters

listMarks (core) → onOtherBranches: filesOnOtherBranches(missing files)
  → a missing document on another branch keeps its marks, with { branch }
```

The MCP server passes the same `filesOnOtherBranches` to `listMarks`, so
an agent doesn't see those marks as lost either.

## Rules

- **Read-only, always.** Every command is a query, run by `git` with
  `execFile` (no shell), a timeout, an output limit and
  `GIT_OPTIONAL_LOCKS=0`. Never add a command that writes: not even a
  `fetch` or a `status` that refreshes the index.
- **No git, no git state.** Without git (or with macOS's stub that asks to
  install the developer tools), `findGit` finds nothing and the UI hides
  branches. Code that uses `GitState` handles `null`.
- **Paths from git are repository-relative,** with `/`. Turn them into
  workspace locations before comparing with `DocumentMeta.location`, and
  drop those outside the workspace.
- **Pass `--literal-pathspecs` and `--`** before a path from the workspace,
  so a file name can't be read as an option or a glob.
- **The base branch choice is app state** (`git-bases.json` in `userData`),
  keyed by the main checkout so worktrees share it. A chosen branch that's
  gone falls back to the one found.

## Recipes

**Something new about a repository** (shown in the status bar or the
list):

1. `desktop/src/git.ts`: read it in `readRepository` with `gitOrNull`, add
   it to `Repository`, with a parser test in `desktop/test/git.test.ts`
   that feeds it git's output.
2. `frontend/src/types.ts`: the same field on `GitRepository`.
3. `frontend/src/git.ts`: the words for it; then the component.
4. The demo has no git: the UI must work with `null`.

## Traps

- **Types in two places**, as for marks: `desktop/src/git.ts` and
  `frontend/src/types.ts` describe the same state.
- **A refresh can finish after the workspace changed.** `refreshGit` drops
  its result when `settings.workspace` moved on; keep that check.
- **Commands for one repository run one at a time,** so a slow command
  delays the rest. Keep new commands cheap, and out of per-document loops
  (`lastCommit` runs for one document, on hover).
