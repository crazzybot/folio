# Relay

Relay delivers webhooks for the Courier platform: it queues events, signs
them and retries until the receiver accepts them.

This is **Folio's sample project**, a copy of your own: change anything.
Its documents were written the way coding agents write them: confident,
complete-looking and worth a careful read. A coding agent has already
answered some notes on them and left questions for you: the status bar
shows them.

Answer a question, highlight a claim you doubt and add a note, then click
**Send** to send your notes to the agent. Open the agent panel with
**View → Toggle Agent Panel**, and ask Claude Code to `/folio:review`: it
revises the documents and answers each note.

## Where to start

- [[delivery-queue|Offline delivery queue]]: the spec under review
- [[rate-limits|Per-tenant rate limits]] and [[signed-payloads|Signed payloads]]
- Decisions so far: [[0001-postgres-for-the-queue|ADR 0001]],
  [[0002-at-least-once-delivery|ADR 0002]], [[0003-hmac-signatures|ADR 0003]],
  [[0005-exponential-backoff|ADR 0005]] (replacing [[0004-retry-on-a-fixed-schedule|ADR 0004]])
- Background: [[queue-options|Research: queue options]]
- When something goes wrong: [[replay-events|Runbook: replay events]]

## Layout

| Folder           | What's in it                            |
|------------------|-----------------------------------------|
| `docs/specs`     | Feature specs, one per change           |
| `docs/adr`       | Architecture decision records           |
| `docs/research`  | Comparisons and spikes behind decisions |
| `docs/runbooks`  | Step-by-step operational procedures     |
| `openspec`       | Changes in OpenSpec's layout: proposals, designs, tasks |
