# Agent panel

The user's coding agent (Claude Code) in a terminal docked at the bottom
or the right of the window: a view of its own, a pty in the main process,
the setup steps, and the review loop's state in its header. Design docs:
[agent-integration.md](../design/agent-integration.md),
[agent-panel-position.md](../design/agent-panel-position.md),
[background-wait.md](../design/background-wait.md). The review loop itself
is in [review-loop.md](review-loop.md).

## Files

| File | Names worth knowing |
|---|---|
| `desktop/src/agentPanel.ts` | `AgentPanel`, `registerAgentIpc`, `confirmEnd`, `updateLoop`, `layout`, `SessionEnd`, `LoopState` |
| `desktop/src/agentLaunch.ts` | `agentLaunch`, `agentEnv`, `missingAgent`, `DEFAULT_AGENT_COMMAND`, `REVIEW_LOOP_COMMAND` |
| `desktop/src/agentSetup.ts` | `readClaudeFiles`, `pluginInstalled`, `waitAllowed`, `MARKETPLACE_COMMAND`, `PLUGIN_INSTALL_COMMAND`, `WAIT_PERMISSION_RULE` |
| `desktop/src/agentPreload.ts` | `agentApi` |
| `desktop/src/processTree.ts` | `isDescendant`, `readProcessTable` |
| `frontend/src/agent/main.ts` | `terminalTheme` |
| `desktop/src/preload.ts` | `agentPanel` |

Around them: `frontend/agent.html` (the panel's page, a second entry in
`frontend/vite.config.ts`, left out of the demo),
`frontend/src/agent/agentApi.d.ts` (the bridge's type) and
`frontend/src/agent/agent.css`.

## How data flows

```
document page: agentPanel.toggle(folder) ──"agent-panel:toggle"──► main.ts → AgentPanel.show
AgentPanel: WebContentsView (agent.html, agentPreload.ts) + node-pty spawn(agentLaunch(...))
  pty output → "agent:data" → xterm in frontend/src/agent/main.ts
  keys       → "agent:input" → pty.write          (only from the panel's own view: registerAgentIpc)
AgentTracker sessions (review-loop.md) → updateLoop: is one of them a descendant of the pty? (processTree)
  → "agent:loop" waiting | working → the header's Stop review loop
document page ←"agent-panel:layout"/"agent-panel:visible"── the gap it leaves for the panel
```

## Rules

- **The document page never reaches the session.** Markdown is untrusted,
  so the terminal is its own view with its own preload. `agent:*` channels
  answer only that view (`registerAgentIpc` checks the sender); the
  document page's `agentPanel` can show and hide the panel, nothing else.
  Don't add a channel that sends text to the pty from the document page.
- **Folio never types into the session.** Setup and the review loop's
  command are copied to the clipboard for the user to paste.
- **Folio reads Claude Code's files, never writes them**
  (`readClaudeFiles`): setup steps are ticked from what it finds.
- **The agent runs through the login shell** on macOS and Linux
  (`agentLaunch`), so it gets the user's `PATH`; the shell `exec`s it.
- **Ending a working session asks first** (`confirmEnd`): restart, moving
  the panel to another folder, another workspace, closing or quitting.
  A new way to end the session goes through it, with its `SessionEnd`.
- **Arguments from the panel's page are checked** like any IPC (`isSize`,
  `isPanelPosition`, `isSetupCopy`).

## Recipes

**A new button in the panel's header:**

1. `frontend/src/agent/main.ts`: the button, sending through `agentApi`.
2. `desktop/src/agentPreload.ts` and `frontend/src/agent/agentApi.d.ts`:
   the channel and its type.
3. `desktop/src/agentPanel.ts`: an `on("agent:…")` in `registerAgentIpc`,
   checking its arguments, and the method on `AgentPanel`.
4. If `scripts/media/` records it, keep its `aria-label` stable.

**A new environment variable for the agent:** `agentEnv` in
`desktop/src/agentLaunch.ts`, with a test in
`desktop/test/agentLaunch.test.ts`.

## Traps

- **The panel isn't in the document page's DOM.** Its size reaches the
  page through `--agent-panel-height` and `--agent-panel-width`, and
  `layout` places the view; a page layout change that ignores them hides
  content under the panel.
- **Electron's variables leak into the agent.** `agentEnv` removes
  `ELECTRON_RUN_AS_NODE` and a parent Claude Code's session variables, or
  the agent's own `node` and nested sessions misbehave.
- **Which loop is the panel's** (`updateLoop`): the one whose presence file
  names the panel's `FOLIO_AGENT_SESSION`. An MCP server too old to write
  it is matched by process ancestry (`isDescendant`), which needs `ps`, so
  not on Windows.
- **`node-pty` ships prebuilds** whose macOS `spawn-helper` loses its
  execute bit on install; `desktop/scripts/fix-node-pty.mjs` (postinstall)
  puts it back. "posix_spawnp failed" means it didn't run.
