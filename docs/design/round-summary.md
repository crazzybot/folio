# This round: what's in it, and committing it

Status: implemented.

After `/folio:implement` ticks the last task, the user wants to know
whether the round is finished and what's in it before it's committed.
Until now that meant opening the git view in an editor. The summary
answers it in the documents' terms. It shows the tasks ticked, the
documents changed and the decisions made, and gives the code as counts
only. **Commit this round** asks the agent to commit, the same way
Approve asks it for the next step.

Folio still doesn't read, list or diff code ("Not an IDE"), and it still
runs only git commands that read. The agent makes the commit.

## Decisions

| Question | Decision |
|---|---|
| What a round is | The work since the last commit: what's not committed yet in the repository. A commit ends the round, so the summary is always about what **Commit this round** would commit |
| Where it opens | **This Round…** at the top of the branch menu (the status bar's branch), and in the header's task menu once every task is done: the moment the round is likely finished |
| Tasks | Tasks ticked since the last commit, in the documents changed: each document's done count now, less its count at `HEAD` (none for a new one). With the document's own "6 of 6" beside it |
| Documents | The Markdown documents in the workspace that aren't committed, with A or M as in the list. A click opens one |
| Decisions | The user's answers to the agent's questions and decisions since the last commit, and the documents they approved or changed the status of. Counted from the marks, which keep each reply's time |
| Code | Counts only, for the whole repository: "14 code files changed, +420 −95". Untracked files count, with their lines. Binary files count as files, without lines. No file list and no diff (decided 2026-12-09) |
| Hand-off | **Open in <editor>** opens the repository's folder in the editor File → Open in Editor uses. Reading the changes happens there |
| Commit this round | With an agent Live on the workspace, a message to it through the Send dialog's mailbox ([send-message.md](send-message.md)): "Commit this round on `<branch>`…". Without one, **Copy Request** puts the same text on the clipboard |
| The commit message | Written by the agent, from the plan and the decisions, as the project's own conventions say. Folio doesn't suggest one |
| Nothing to commit | The dialog says "Nothing to commit: this branch has no changes since the last commit", and **Commit this round** is disabled |
| Platforms | Desktop. The live demo has no git state, so there's no branch menu to open it from |

## The dialog

```
┌ This round on feat/round-summary ─────────────────────────── × ┐
│ Since the last commit, "feat: the first run" · 2 hours ago      │
│                                                                 │
│ Tasks        4 ticked                                           │
│              plan.md                               6 of 6 tasks │
│ Documents    3 changed                                          │
│              A docs/design/round-summary.md                     │
│              M notes/plan.md                                    │
│ Decisions    2: 1 question answered, 1 document approved        │
│ Code         14 files changed, +420 −95  [Open in VS Code]      │
│                                                                 │
│                          [Copy Request] [Commit this round]     │
└─────────────────────────────────────────────────────────────────┘
```

- Read when it opens, and again when the git state changes while it's
  open, so a commit made by the agent clears it.
- The request names the branch and asks the agent to commit everything
  not committed, with a message from the plan and the decisions. It ends
  with "Reply here when it's done", so the user sees the commit in the
  loop.

## Phases

1. The dialog from the branch menu: tasks, documents, code counts,
   **Open in <editor>**, and **Commit this round** to a Live agent or
   copied. The decisions count.
2. **This Round…** from the header's task menu, once every task is done.

## Where it is

- `packages/core/src/round.ts`: reads the round of a repository (`git diff
  --numstat HEAD`, `git ls-files --others`, `git show HEAD:<file>` for the
  tasks at the last commit), read-only like the rest of `git.ts`.
- `frontend/src/components/TaskProgress.tsx`: **This Round…** at the end
  of the task menu once every task is done, for the open document's
  repository (`onShowRound`, from `App.tsx` through `MarkdownViewer`
  and `DocumentHeader`).
- IPC: `git:round` (a repository's location), and `round:show`, sent to
  the page by the branch menu's **This Round…**. `git:open-in-editor`
  opens the repository's folder.
- `frontend/src/round.ts`: the decisions counted from the marks, the
  ticked tasks and the request's text. `frontend/src/components/RoundDialog.tsx`
  shows it.

## Not done

- A list of code files or a diff: that stays in the editor.
- Rounds kept after the commit, a history of them.
- Pushing, or opening a pull request: the next step of Git through the
  agent.
