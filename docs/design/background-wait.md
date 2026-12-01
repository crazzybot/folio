# Background wait: the review loop without polling

Status: implemented. Builds on [review-loop.md](review-loop.md).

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
   ~/.folio/bin/folio-wait --root <root> --session 4242 --since 2026-11-27T18:48:02.000Z
   ```

   The launcher is described under [Permissions](#permissions). When the
   server can't write it, the command is `node <server's folio-mcp.mjs>
   wait …` instead.

2. The agent runs it with Bash in the background, tells the user once that
   it's waiting for notes, and ends its turn. The terminal is free.
3. The command waits as `folio_wait_for_review` does today: it watches the
   marks folder, and checks again every 10 s. It prints nothing while it
   waits.
4. The user presses **Send** in Folio. The command sees the round, prints
   one line and exits:

   > Notes sent from Folio. Get them with folio_wait_for_review, since:
   > "2026-11-27T18:48:02.000Z", then address them and start the
   > background wait again.

5. Claude Code wakes the agent with that output. The agent calls
   `folio_wait_for_review` with that `since`, which returns the notes at
   once and marks the round picked, as today. It addresses them, replies,
   and goes back to step 1 with the new `since`.

If the user asks for something meanwhile, the agent does it; the command
keeps running, and nothing needs restarting. If notes arrive while the
agent is busy, Claude Code delivers the command's exit after the current
turn.

Nothing is removed. `/folio:review-loop` stays, and changes how it waits
(see [The skill](#the-skill)). `folio_wait_for_review` stays too: it
fetches the notes in step 5, and it's the wait itself for clients without
background commands.

`folio_background_wait` is a tool of its own, not a `background: true`
option on `folio_wait_for_review`. Its result is a command to run, not
notes, and its description tells the agent to use it only when it can run
commands in the background; one tool returning either would be easier to
call the wrong way.

## The command

`folio-mcp wait` is a second entry point in the package the server already
ships, so it's always the same version as the server that printed it, and
needs no `npx` lookup.

| Exit | Prints |
|---|---|
| Notes sent | The line above, with the `since` to fetch them with |
| **End Review Loop**, folder closed, Folio quit | The same stop text as the tool: don't wait again, tell the user in one line |
| The session's server is gone | Nothing to wake: exits quietly |
| After 8 hours | "Still no notes": call `folio_background_wait` again with the same since |

It wakes only on rounds no session has picked yet, so a round sent in the
same second as `since`, which the agent already has, doesn't wake it
again. It doesn't print the notes. Fetching them through the tool keeps one
format, the **picked** state and the session's presence in one place, the
server.

## Permissions

Each round runs a Bash command, and unless it's allowed, Claude Code asks
every time, which is worse than the empty waits. The user allows it once,
in setup, with one permission rule.

A rule can't name the script itself: its path is under the `npx` cache
and changes with the version, and `node`'s path changes with Node. So the
server keeps a launcher at a path that doesn't change,
`~/.folio/bin/folio-wait`, rewritten on start to run its own `node` and
script, and the command it returns starts with it:

```
~/.folio/bin/folio-wait --root <root> --session 4242 --since 2026-11-27T18:48:02.000Z
```

The launcher is a two-line shell script, with the paths of the server
that wrote it:

```sh
#!/bin/sh
exec '/Users/me/.nvm/versions/node/v24.4.1/bin/node' '/Users/me/.npm/_npx/…/folio-mcp.mjs' wait "$@"
```

The server writes it when it starts, and only when its text differs from
what's there: to a temporary file, made executable, then renamed over the
old one, so a wait starting at that moment never runs half a file. Claude
Code runs Bash commands with Git Bash on Windows, so the same script works
there.

Several servers can run at once (two sessions, two versions). The last
one to start wins, and an older server's wait then runs the newer
script. So `wait` keeps its flags across versions: a new flag is
optional, and an unknown one is ignored rather than an error. With
`--data-dir` set, the launcher goes in that folder's `bin/` instead, and
the rule below doesn't cover it.

The user adds it once, by hand, when setting up Claude Code. Folio's own
**Settings → Coding agents** panel shows that setup: the commands to copy
and run in Claude Code (`/plugin install …`), and it would show this rule
beside them. Folio never writes it, on launch or at any other time: it
doesn't touch the agent's settings. The rule goes in
`~/.claude/settings.json`, for every project:

```json
{
  "permissions": {
    "allow": ["Bash(~/.folio/bin/folio-wait *)"]
  }
}
```

Or with `/permissions` → **Allow** → `Bash(~/.folio/bin/folio-wait *)`.
Without the rule the loop still works; Claude Code asks once a round.

### From download to the first loop

The rule is one step of the path a new user takes to a review loop. Each
step should be found from the one before it, without reading the docs:

1. Install Folio (copy it to **Applications**) and open it.
2. Open a folder, and highlight a passage: the popover shows **Save**.
3. Open the Claude Code panel. Today that's a small icon at the bottom
   right of the window, easy to miss.
4. Install the Folio plugin in Claude Code (`/plugin install …`).
5. Allow the wait command: the rule above.
6. Write a spec with `/folio:draft`: when it's written, the agent waits
   for the review as `/folio:review-loop` does.
7. Highlight and comment, and send the notes.

Steps 3 to 5 are the ones to make easier to find. The design below is
its own change, after this one; this doc only adds step 5.

### First run

**The opener.** The status bar's button always shows a word beside its
icon: **Claude Code**. Its `aria-label` stays `Agent Panel (⌘J)`, which
the demo recording uses.

**The setup strip.** At the top of the panel, under its header, while
setup isn't done: three steps, each ticked when Folio finds it done.

| Step | Ticked when | Offers |
|---|---|---|
| Claude Code | The session starts (the panel already says how to install it when the shell can't find `claude`) | — |
| Folio plugin | `~/.claude/plugins/installed_plugins.json` lists `folio@folio` | **Copy** the two `/plugin` commands, to paste in the panel |
| No prompt each round (optional) | `~/.claude/settings.json` allows `Bash(~/.folio/bin/folio-wait *)` | **Copy** the rule, and the line "Paste it in /permissions → Allow" |

When the first two are ticked, the strip becomes the panel's offer of
today, `/folio:draft` or `/folio:review-loop` to copy, and the strip goes.
It can't be dismissed before then: it shows until the plugin is installed.

- Folio reads those two files, never writes them, and checks again when
  the panel opens and when the session restarts. To test before building
  the strip: whether Claude Code uses a plugin installed in the running
  session. If it only uses it from the next one, the step says "Restart
  the session" until it is; if not, that line goes.
- It copies, never types: the panel's rule that only the user's keys go in
  the session stays.
- **Settings → Coding agents** shows the same three steps, ticked the same
  way.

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
- `until` in the presence file: the command sets it two minutes ahead and
  renews it every minute, so the app's rule (a wait past `until` by more
  than a minute is stopped) still holds, and a killed command stops
  showing within three minutes.
- Stopped by the agent (the user asked to stop the loop), the command
  removes the presence file and exits without a line.

The agent panel's header shows the same state (the pill **Waiting for your
notes**), found the same way: the presence file names the server's pid,
which runs under the panel's session. Its tooltip says Esc stops the wait,
which is no longer so: the agent's turn has ended, and Esc doesn't reach
the background command. So the pill becomes a button, **Stop review
loop**: its dot still says waiting or working (and its tooltip), and a
click does what **End Review Loop** does for the panel's session, with
either wait. One control, naming no folder: the header has little room,
on the right especially, and the panel has only the one session.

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

## Releasing it

The plugin is served from `main`, so its skill must not reach users
before the server it calls. One pull request carries all three parts,
with MCP server 0.6.0 and plugin 0.6.0:

1. Publish MCP server 0.6.0 to npm from the pull request's branch. Its
   new tool and command only add, so today's skill is unaffected.
2. Merge the pull request: the plugin's new `/folio:review-loop` reaches
   users with `/plugin marketplace update folio`.
3. The desktop app's next release brings the panel's **Stop review loop**
   and the user guide. Stop works with either wait.

## Trying it from a branch

To try it, give Claude Code the branch's server beside the plugin's, and
start a new session in the repository:

1. `cd packages/mcp && npm install && npm run build`.
2. From the repository root:
   `claude mcp add folio-dev -- node "$PWD/packages/mcp/dist/folio-mcp.mjs"`
   (local scope: this folder, this machine).
3. In the new session, ask: "Run a review loop with folio-dev, following
   `plugins/folio/skills/review-loop/SKILL.md`". The installed plugin's
   skill is still the old one; this points the agent at the branch's.
4. To skip the prompt each round, allow the launcher once: the rule
   under [Permissions](#permissions).
5. In Folio: **Live** shows while the command waits. Type to the agent
   meanwhile; send notes and see it wake; try **End Review Loop**, and
   ending the session (the command exits within 10 s).
6. Afterwards: `claude mcp remove folio-dev`.

## Later: a message in the Send dialog

With the agent waiting on Folio, the user still goes back to the terminal
to say "all questions are answered, go on to the implementation" or "stop
the loop". A **Message** box in the Send dialog lets them say it from
Folio, with the notes or on its own. Its own change, after this one, in
the dialog ([sending-notes.md](sending-notes.md) §3), the formatter, the
MCP payload and the skill.

A note on the document as a whole already goes first, but it's kept,
belongs to one document and waits for a reply. The message is said once,
to the whole batch, and is the only way to send something when no note
is picked.

- **Sending.** **Send** and **Copy** work with a note picked or a message
  typed. The footer says "1 note + message", or "Message only".
- **In the text.** The message comes first, before the notes, since it
  frames them. Sent alone, it goes without the opening line
  (`defaultIntro`): there's nothing to revise.
- **To the agent.** A `message` field in the payload beside `text`, so the
  skill tells a message from a round of notes. On a message alone, the
  skill does what it says, with no replies to write; a message that asks
  to stop ends the loop, as one typed in the terminal does.
- **Not a mark.** It has no passage and nothing to reply to, so it isn't
  stored; at most the dialog keeps the draft until it's sent.
- **Don't send these notes again** applies to notes only: hidden on a
  message alone.
- Later, maybe: buttons for the common ones (**Continue**, **Stop**),
  once the box has been used for a while.
