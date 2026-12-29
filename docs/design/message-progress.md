# What the agent is doing, in Messages

Status: implemented (2026-12-29), both phases.

Builds on [request-answers.md](request-answers.md) (**Messages**, its
records and `folio_reply`) and [review-loop.md](review-loop.md).

A message that starts a long task reads "Taken by Claude Code" until the
final answer, which can be many minutes later. Nothing moves, so the user
can't tell work from a stopped agent, and opens the terminal to find out.
A note's popover already does better: dots move while the agent works.
This design brings the dots to **Messages**, and beside them one short
line from the agent saying what it's doing now.

```
You: Re-run the analysis
  ● ● ●  Checking the code against each gap · 1 min ago
```

## Decisions

| Question | Decision |
|---|---|
| What shows with no word from the agent | The moving dots and "Claude Code is working on it", as in a note's popover. It needs nothing from the agent, so it works with every version of the server and for every message |
| Who writes the line | The agent, in its own words, with a tool call. Folio doesn't read its terminal or its transcript |
| How it's sent | A new tool, `folio_progress`, with `messageId` and `text` |
| How long | One line, 200 characters at most, shown as plain text |
| How many are kept | Only the latest: each replaces the one before, and the answer removes it. **Messages** stays a record of what was asked and answered |
| How often | At the start of a task that takes more than a minute or so, then when the agent moves to another part of it. Not for every step or file: each line is a tool call that interrupts the work a little |
| Does it notify | No. No status bar line, no system notification, no dot on the **Messages** tab: nothing in it needs the user |
| Which work | Messages, **Commit this round** included. Notes sent without a message keep their dots, for now: a note is usually quick, and with many in a round the agent would have to say which one each line is about |

## 1. The dots

Under the user's message, in place of "Taken by Claude Code":

| State | Reads |
|---|---|
| Sent, not taken | A slow pulse and **Sent** |
| Taken, the agent working | Moving dots and **Claude Code is working on it**, or the agent's line |
| Taken, but its loop ended or it went back to waiting | **Claude Code stopped before it answered**, with no dots |
| Answered, a question, not taken | As today |

The third row matters as much as the second: dots that move for an agent
that's gone would be worse than none. Folio knows from the session's
presence. A note checks only that the loop is still there; a message also
checks that the agent hasn't gone back to waiting.

One case stays wrong: a turn stopped with Esc in the terminal says nothing
to Folio, so the dots move until the agent waits again, its process ends,
or 30 minutes pass. The age of the agent's line (§2) is the hint then.

With the system's **Reduce motion** on, the dots don't move, as in a note.

A collapsed conversation, the document's card in the notes column and
**This Round…** show the same text, without the dots. The card and **This
Round…** give the clock's time for the agent's line ("10:02"), not "1 min
ago": they aren't redrawn as time passes.

## 2. The agent's line

```
folio_progress { messageId: "1a2b3c4d", text: "Running the desktop tests" }
```

- **When it shows.** In place of "Claude Code is working on it", with how
  long ago it was said. An old line then looks old: "Running the tests ·
  12 min ago" says something may be stuck.
- **After the answer.** An answer or a question removes the line. A
  `folio_progress` that comes after one is refused, with a sentence telling
  the agent the message is already answered.
- **What it isn't.** It doesn't answer the message, and a question never
  goes in it: the tool's description says to use `folio_reply` for both.
- **Plain text.** No Markdown, links or images. Line breaks become spaces,
  and longer text is refused, so the agent shortens it.

**Why a tool of its own**, and not `folio_reply` with `progress: true`:
`folio_reply` means "answered" everywhere, in its description, in the
skills and in older servers. An agent that forgot the flag would close the
message with "Running the tests".

**Why not automatic.** Claude Code's hooks could report each tool call
("Bash", "Edit x.ts") with no effort from the agent. That is the noise of
the terminal again, works in one agent only, and says what is run, not
what it's for.

## 3. What tells the agent to do it

- **The wait's instructions** after a message gain a sentence: "If it
  takes more than a minute or so, say what you're doing with
  `folio_progress`, in a few words, when you start and when you move to
  another part." This reaches every agent, with or without the plugin.
- **The `review-loop` skill** says the same. The other skills wait as it
  does.

An agent may still forget. The dots then show alone, which is why they
come first.

The cost is a tool call of a few dozen tokens each time. The tool's answer
is one word, so it adds little to the agent's context.

## 4. What's stored

In `<id>.agent.json`, one optional field, written by the Folio server:

```json
"progress": { "text": "Running the desktop tests", "at": "2026-12-28T06:10:00.000Z" }
```

- `folio_progress` replaces it, and `answerRequest` removes it.
- It's checked when read, like the rest of the file: a string of at most
  200 characters, and a time.
- **An older app** doesn't know the field and shows "Taken by Claude Code",
  as today. The record's `VERSION` doesn't change.
- **An older MCP server** has no such tool and never asks for it: the dots
  show alone.
- **An older Folio server**, still running when the agent's tools are newer,
  doesn't have the route: the tool tells the agent to carry on without it.

`folio_progress` also refreshes the session's presence. Today a session
that works for more than 30 minutes without a word counts as stopped; one
that reports progress keeps its place. A session that's waiting stays so.

A session says it's working just before it takes the message, not after:
taken by a session that still waits would read as stopped for a moment.

Changes to one agent file are made one at a time, so an answer sent at the
same moment as progress isn't lost.

## 5. Where it changes

| Part | Change |
|---|---|
| `packages/core/src/requestTypes.ts`, `requests.ts` | The `progress` field, its check, `setProgress`; `answerRequest` drops it |
| `packages/mcp/src/` | The tool (`server.ts`, `schemas.ts`), the session's method and route (`folio.ts`, `remote.ts`, `serve/sessions.ts`), the wait's instructions |
| `frontend/src/requests.ts`, `MessagesPanel.tsx` | The state from the request and its session; the dots, shared with `NoteThread.tsx` (`AgentProgressLine.tsx`) |
| `plugins/folio/skills/review-loop/SKILL.md` | The sentence in §3 |
| Docs | `docs-site/guide/review-loop.md` (**Messages**), `packages/mcp/README.md`, the changelog |

A browser tab gets it with the app: both draw the same page. The live demo
has no agent, so no messages.

## Phases

1. **The dots** (§1): the frontend only. Useful by itself, with the agents
   people already have.
2. **The agent's line** (§2 to §4): the core, the server, the frontend and
   the skill. `@crazzybot/folio-mcp` goes to npm before the plugin that
   names the tool.

## Tests

- **Core:** progress is replaced, removed by an answer and by a question,
  refused after either; a malformed field is dropped.
- **Server:** the tool through a session; an unknown message; text over 200
  characters.
- **Frontend:** the text for each state, with a session working, waiting
  and gone.
- **By hand:** a long task in the desktop app and in a browser tab, and the
  agent stopped with Esc halfway.

## Not doing

- **The list of steps, folded above the answer.** It would show how the
  agent got there, but **Messages** is quieter with only the latest line.
- **A percentage or a step count.** The agent doesn't know how much is
  left. When a plan has tasks, its count in the document already shows
  them.
- **The terminal's output in Messages.** It's one tab away, and the quiet
  is why **Messages** is pleasant to use.
- **"The agent is waiting for your permission."** Folio can't learn that
  from the agent itself, which is stopped at that moment. It needs a hook,
  and a design of its own.
