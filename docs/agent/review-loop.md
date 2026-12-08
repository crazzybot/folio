# Review loop

Sending notes to a coding agent and its answers coming back: the Send
dialog, rounds, the review notes' Markdown, the MCP server's six tools,
agents' presence, stop and message files, the background wait, and the
Claude Code plugin's skills. Design docs:
[review-loop.md](../design/review-loop.md),
[sending-notes.md](../design/sending-notes.md),
[review-notes.md](../design/review-notes.md),
[agent-integration.md](../design/agent-integration.md),
[agent-notes.md](../design/agent-notes.md),
[agent-questions.md](../design/agent-questions.md),
[background-wait.md](../design/background-wait.md),
[send-message.md](../design/send-message.md),
[folio-skills.md](../design/folio-skills.md). The notes themselves are
marks: [marks.md](marks.md).

## Files

| File | Names worth knowing |
|---|---|
| `packages/core/src/reviewNotes.ts` | `formatReviewNotes`, `defaultIntro`, `sendableNote`, `statusRequest`, `shortNoteId`, `reviewPath`, `messageLead` |
| `packages/core/src/sourceMap.ts` | `locateInSource`, `findPassage` |
| `packages/core/src/agents.ts` | `writePresence`, `liveAgents`, `requestStop`, `stopRequested`, `postMessage`, `messagesFor`, `AgentPresence` |
| `packages/core/src/marks.ts` | `send`, `unsend`, `MAX_ROUNDS` |
| `packages/mcp/src/server.ts` | `createServer`, `folio_wait_for_review`, `folio_background_wait`, `folio_reply`, `folio_add_notes` |
| `packages/mcp/src/folio.ts` | `Folio`, `reviewNotes`, `waitForReview`, `waitForSend`, `reply`, `addNotes`, `agentName` |
| `packages/mcp/src/index.ts` | `wait` |
| `desktop/src/main.ts` | `sendList`, `sendMessage`, `endLoopItems`, `liveMenuItems` |
| `desktop/src/agents.ts` | `AgentTracker` |
| `frontend/src/sending.ts` | `stateOf`, `loopKind`, `feedbackSummary`, `agentProgress`, `SendItem` |
| `frontend/src/components/SendNotesDialog.tsx` | `SendNotesDialog` |

Around them: `packages/mcp/src/launcher.ts` (`~/.folio/bin/folio-wait`),
`packages/core/src/agentNews.ts` (the status bar's and notification's
words), `desktop/src/replyAlerts.ts` (Dock badge, notifications),
`frontend/src/agents.ts` (`useAgents`), `frontend/src/threads.ts`
(unread replies), `frontend/src/components/LivePill.tsx`, and the
plugin's skills in `plugins/folio/skills/`, with
`plugins/folio/.mcp.json` starting the server.

## How data flows

```
Send dialog → api.sendNotes → "marks:send" → MarksStore.send per document
  a round { id, via: copy | send, client, sha1 } on each record; open notes → sent
  a message from the dialog → postMessage → ~/.folio/agents/<pid>.message-<id>.json
Copy: formatReviewNotes in the frontend → the clipboard

MCP server (started by the agent, stdio; one per session)
  folio_wait_for_review: writePresence(waiting) → rounds after `since` or a message?
      → reviewNotes: formatReviewNotes (locateInSource for lines) → mark the rounds picked
      → writePresence(working) until the next call
  folio_background_wait → a command line → `folio-mcp wait` exits when notes come
  folio_reply / folio_add_notes → MarksStore (reply, addAgentNotes) → the app's watchMarks
App: AgentTracker reads agents/*.json → Live pill; End Review Loop → requestStop → <pid>.stop
```

## Rules

- **The server never writes documents.** The agent edits files with its
  own tools; the server only changes marks in the data folder.
- **The tool descriptions are the agent's instructions.** Changing what a
  tool does means changing its description in `server.ts`, and the
  plugin's skills that call it (`plugins/folio/skills/*/SKILL.md`).
- **The app and the server only share files.** Presence, stop and message
  files in `~/.folio/agents/`, marks in `~/.folio/marks/`. A new signal
  between them is a new file, written atomically, that an older version
  ignores.
- **Formatting is shared.** The copied text and the server's text both
  come from `formatReviewNotes`, so a change shows in both; it has no Node
  imports.
- **The server has its own version** (`packages/mcp/package.json`), released
  separately from the app. A field it writes into marks must be one the
  released app accepts, and the reverse.
- **Only notes under the server's root** are given to its agent; a
  presence file says where it listens.

## Recipes

**A new MCP tool, or a new argument:**

1. `packages/mcp/src/folio.ts`: the work, on `Folio`, with a test in
   `packages/mcp/test/`.
2. `packages/mcp/src/server.ts`: `registerTool` with its schema and a
   description written as instructions.
3. The skills in `plugins/folio/skills/` that should use it.
4. `npm run build` in `packages/mcp` (CI does too). The server is
   released on its own: see "The MCP server" in `docs/releasing.md`.

**Something new in the review notes' text:** `formatReviewNotes` in
`packages/core/src/reviewNotes.ts`, with its tests in the core; the
frontend's copy and the server pick it up. Check the MCP server's tests,
which pin whole outputs.

**Something new the app tells a waiting agent:** a file in
`packages/core/src/agents.ts` (write, read, take), written by
`desktop/src/main.ts`, read in `waitForReview` and `waitForSend`.

## Traps

- **A send is several writes.** One record per document, then the
  message: the wait settles (`SETTLE_MS`) before reading, so they come
  together. A new piece of a send must be written before the wait can see
  the round.
- **`since` is the loop's cursor.** Rounds after it are new; the
  server returns the next `since`. Getting it wrong skips or repeats notes.
- **Presence is a claim, not a fact.** `isLive` checks the process and the
  deadline; a crashed agent leaves a file behind.
- **Replies on a note whose status change is done** were once dropped by
  `sendableNote`; `frontend/src/sending.test.ts` covers that case, keep it.
- **The plugin's skills are text an agent follows.** A rename of a tool or
  of a UI label they mention breaks them without a failing test.
