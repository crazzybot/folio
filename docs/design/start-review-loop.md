# Start Review Loop: the loop on one click

Status: implemented (2026-12-15).

The agent panel's header offered `/folio:review-loop` with **Copy**: the
user pasted it in the panel and pressed Enter. That's three steps for the
one thing almost every panel session is opened for, and the paste is easy
to miss after the header said "Copied". **Start Review Loop** does it on
one click, through Claude Code's own command line: Folio still never types
into the session.

## Decisions

| Question | Decision |
|---|---|
| How the loop starts | Claude Code starts again with the loop's command as its first prompt, the documented initial-prompt argument: `claude --resume <id> "/folio:review-loop"`. The session is restarted, not typed into: only the user's keys go in a running session |
| Which conversation | The same one. Each panel session of Claude Code starts with an id Folio makes (`--session-id`), and the button resumes exactly that one. `--continue` would take the folder's latest conversation, which may be another terminal's |
| Nothing sent yet | Claude Code saves a conversation only once something is sent, so there's nothing to resume: the loop starts the conversation instead (`--session-id <id> "/folio:review-loop"`). Folio looks for the transcript (`projects/*/<id>.jsonl` under Claude Code's folder) rather than guessing from the keys typed |
| Asking first | A restart ends what lives in the process: a turn in progress, a message half typed, approvals given for the session, its permission mode, commands Claude started. Asked each time there's a conversation or a half-typed message, with no **Don't ask again**: Folio can't tell from the terminal whether Claude is working (a guess from recent output went off for an idle Claude Code, which redraws its screen), and a click shouldn't stop a turn unasked. Not asked when nothing was sent or typed: nothing is lost |
| The screen | Cleared when the restart goes ahead, as **Restart** clears it: `--resume` prints the conversation again. Kept on **Cancel** |
| **Restart** | A new session in a new conversation, as before. Only Start Review Loop keeps the conversation |
| Other agents | No button, as there was no command to copy: the loop's command and `--resume` are Claude Code's |
| While setup isn't done | Hidden, as the command was: without the plugin the command doesn't exist |
| Starting in the loop | A setting, **Start the agent panel's Claude Code in the review loop** (`agentPanelReviewLoop`), off by default: each new session the panel starts gets the loop's command as its first prompt, so a restart later never costs the session's approvals. Every new session, whatever the last one did: opening the panel, **Restart**, **Open Agent Here**, a new workspace. Following whether the loop was on before would guess at the worst moment (the loop goes off by **Stop review loop**, Esc, or the process exiting) and make Restart's result depend on history. **Stop review loop** ends it for that session only |
| Before the plugin | The setting waits for it: Folio reads `installed_plugins.json` before the session starts, and without the plugin the session starts as usual, since the command wouldn't exist |
| The look | The loop's pill with a hollow dot, where **Stop review loop** shows once the loop runs. The same place in the header, so the state and its control don't move |

## What stays

- Folio never writes to the session's pty: `input` passes on the user's
  keys and nothing else. The prompt is a fixed command of Folio's plugin,
  never text from a document.
- One prompt per session, on the user's click or by the setting they
  turned on. Nothing else starts the loop, and a round sent while the loop
  is off waits for the user to start it.
- The user can still type `/folio:review-loop` in the panel, or in any
  other Claude Code session.

## Where it is

- `desktop/src/agentLaunch.ts`: `sessionCommand`, the command line for a
  new session, a loop in a new conversation, or a resumed one.
- `desktop/src/agentSetup.ts`: `hasConversation`, the transcript check;
  `pluginInstalledNow`, read before a session starts in the loop.
- `desktop/src/settings.ts`: `agentPanelReviewLoop`; the toggle is in
  `AgentsSection` (`frontend/src/components/SettingsPanel.tsx`).
- `desktop/src/agentPanel.ts`: `startReviewLoop`, and the half-typed
  message behind the question. The question itself is
  `confirmLoopRestart` in `main.ts`.
- `frontend/src/agent/main.ts`: the header's button
  (`aria-label` **Start Review Loop**).
