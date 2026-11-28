# Background wait: the review loop without polling

Status: draft. Builds on [review-loop.md](review-loop.md).

In a review loop the agent calls `folio_wait_for_review` again and again,
60 s at a time. Most calls come back empty: in the sessions so far, about
two empty waits for every round with notes. Each one wakes the agent, adds
to the conversation and costs tokens, and the session is busy the whole
time: a message the user types waits for the call to return.

Claude Code can run a shell command in the background and wake the agent
when it exits. A wait that runs as such a command costs nothing while it
waits, and leaves the session free: the user talks to the agent as usual,
and notes arrive whenever they're sent.

## How a round goes

1. The skill calls `folio_background_wait(since?)`. The server returns a
   command line to run, with its own session in it:

   ```
   node <server's folio-mcp.mjs> wait --root <root> --session 4242 --since 2026-11-27T18:48:02.000Z
   ```

2. The agent runs it with Bash in the background, tells the user once that
   it's waiting for notes, and ends its turn. The terminal is free.
3. The command waits as `folio_wait_for_review` does today: it watches the
   marks folder, and checks again every 10 s. It prints nothing while it
   waits.
4. The user presses **Send** in Folio. The command sees the round, prints
   one line and exits:

   > Notes sent from Folio on 2 documents. Get them with
   > folio_wait_for_review, since: "2026-11-27T18:48:02.000Z".

5. Claude Code wakes the agent with that output. The agent calls
   `folio_wait_for_review` with that `since`, which returns the notes at
   once and marks the round picked, as today. It addresses them, replies,
   and goes back to step 1 with the new `since`.

If the user asks for something meanwhile, the agent does it; the command
keeps running, and nothing needs restarting. If notes arrive while the
agent is busy, Claude Code delivers the command's exit after the current
turn.

## The command

`folio-mcp wait` is a second entry point in the package the server already
ships, so it's always the same version as the server that printed it, and
needs no `npx` lookup.

| Exit | Prints |
|---|---|
| Notes sent | The line above, with the `since` to fetch them with |
| **End Review Loop**, folder closed, Folio quit | The same stop text as the tool: don't wait again, tell the user in one line |
| The session's server is gone | Nothing to wake: exits quietly |
| After 8 hours | "Still no notes: run the wait again with the same since" |

It doesn't print the notes. Fetching them through the tool keeps one
format, the **picked** state and the session's presence in one place, the
server.

## Presence and stopping

The app knows a session by its presence file, named by the server's
process id. The command writes that same file (`--session` is the
server's pid) with `state: "waiting"`, and the server writes `working`
when it returns the notes. To the app it's one session, as today: **Live**
pulses while the command waits, and **Send** goes to it.

- **End Review Loop** writes the stop file for that pid; the command sees
  it, removes both files and exits with "ended".
- The command checks every 10 s that the server's process still runs. When
  the session ends, Claude Code stops the server, and the command exits
  instead of showing a waiting session nobody will wake.
- `until` in the presence file: the command renews it every minute, so the
  app's rule (a wait past `until` by more than a minute is stopped) still
  holds.

## The skill

`/folio:review-loop` uses the background wait in Claude Code:

1. `folio_background_wait`, run its command in the background, say once
   that it's waiting and that the session stays free.
2. On the command's exit: fetch with `folio_wait_for_review(since)`,
   address the notes, reply, then step 1 with the new `since`.
3. On a request from the user: do it. The wait is still running.
4. Stop when the user says so (stop the background command), or the
   command exits with a stop text.

Without background commands (other agents, or Bash denied), the skill
falls back to the 60 s waits of today.

## What it changes

| | Today | Background wait |
|---|---|---|
| Empty wakes per hour with no notes | 60 | 0 |
| A message typed between rounds | Waits for the current call, up to 60 s | Goes straight in |
| A request between rounds | Ends the wait; the agent waits again after | Doesn't touch the wait |
| Calls per round | Every empty wait, then the round | Start the command, one fetch |
| Clients | Any MCP client | Claude Code (background Bash); others keep polling |

## Open questions

- **Permission prompts.** Each round runs a Bash command. Unless it's
  allowed, Claude Code asks every time, which is worse than the empty
  waits. The command's path is under the `npx` cache and changes with the
  version, so a permission rule can't name it; the skill's
  `allowed-tools` would need a stable form (`npx -y @crazzybot/folio-mcp
  wait …`, at the cost of a lookup each round).
- **One tool or two.** `folio_background_wait` could instead be an option
  on `folio_wait_for_review` (`background: true` returns the command).
- **The embedded panel.** The panel's session is Claude Code too, so it
  gets the same loop; its header could show the waiting state from
  presence, as the pill does.
