# Agent panel folder: the workspace unless asked

Status: implemented (2026-12-10).

The agent panel's session runs in one folder, its working directory, and
the Folio MCP server it starts there sees only the documents under it. It
used to start in the focused folder when the status bar's **Claude Code**
button opened it. Focus is a filter for reading, though, and it quietly
became the agent's scope: notes in the rest of the workspace showed no
**Send** while the status bar said an agent was Live, and nothing moved the
session back to the workspace short of opening the workspace again.

A folder is still the right place for some sessions. The working directory
decides which `CLAUDE.md` Claude Code loads, which repository it sees and
which permissions apply, so a workspace holding several repositories, or a
package with its own `CLAUDE.md`, wants the agent in that folder. So the
choice stays, but only when the user makes it.

## Decisions

| Question | Decision |
|---|---|
| Where a new session starts | In the workspace, whatever folder is focused: from the status bar's button, **View → Toggle Agent Panel** and **Start with Claude Code** alike |
| How it starts in a folder | **Open Agent Here** in the folder's context menu, as before |
| How it goes back | The folder in the panel's header ("Claude Code · api") is a menu while the session is in a folder of the workspace. It lists the workspace and each folder down to the session's, which is checked; picking one starts the session there. In the workspace, the folder is plain text: there's nowhere wider to go |
| Ending a working session | Moving ends the session (a process can't change its working directory). While its review loop works on notes, it asks first, as **Open Agent Here** does; to the workspace the button reads **Open Agent in Workspace** |
| Notes outside the session's folder | With agents Live but none on the shown document, its note editors say where they take notes from instead: "Claude Code takes notes only from specs." When one of them runs in the panel, **Open Agent in Workspace** follows. External sessions can't be moved from Folio, so they get the sentence alone |

## Where it is

- `desktop/src/agentPanel.ts`: `openInWorkspace`, `folderChoices` and
  `folderMenu`; `sendInfo` says whether the session is `narrowed`. The menu
  itself is a native one, shown by `main.ts` (`chooseFolder`), at the
  header's point moved into the window by the view's bounds.
- `agent-panel:toggle` no longer takes the focused folder;
  `agent-panel:open-workspace` is the note editors' link.
- `frontend/src/agents.ts`: `agentsElsewhere`, from the Live sessions and
  the shown document's location. `frontend/src/components/AgentElsewhere.tsx`
  shows it under the note editor's and the document note's Save.

## Not done

- Guessing the folder (a nested repository's root when it's focused): it's
  clever, and hard to predict.
- Narrowing from the header's menu: it lists only the folders up to the
  session's. **Open Agent Here** is where a folder is picked.
