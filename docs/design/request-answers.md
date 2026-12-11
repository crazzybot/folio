# The agent's answer to a request

Status: draft. Builds on [send-message.md](send-message.md),
[round-summary.md](round-summary.md) and
[agent-questions.md](agent-questions.md).

Folio sends the agent things that aren't notes: a message from the Send
dialog, and **Commit this round**. A reply to a note comes back on the
note; the answer to a request lands only in the agent's terminal. A user
reading in Folio never sees "Committed 4 files, abc123" or "I can't: the
tests fail", and can't tell an answered request from one the agent never
took.

## Decisions

| Question | Decision |
|---|---|
| What gets an answer | Every message the Send dialog sends to a Live session, and **Commit this round** (which is sent the same way). **Copy** has no answer: the text leaves Folio |
| How the agent answers | `folio_reply` with a `messageId`, as it answers a note with `noteId`: one tool, one habit. The answer can be a question, with options, as a reply on a note can |
| Where it's kept | A request record per message in `~/.folio/requests/`, written by the app when it sends, answered by the MCP server. Not in the marks: a message has no document of its own (send-message.md, "Not a mark") |
| The dialogs | Neither waits. **Send** and **This Round…** close as they do now; the answer arrives later and is kept |
| Commits without an answer | Folio watches the repository after **Commit this round**: when `HEAD` moves, the request shows "Committed abc123: <subject>" whether or not the agent answers |
| Not doing | A `folio_report` tool (a second way to say what `folio_reply` says, tied to nothing). Reading the agent's transcript (Claude Code's private format) |

## 1. The request record

The app writes it when **Send** posts a message to one or more sessions,
beside the mailbox files it writes today (`postMessage` in
`packages/core/src/agents.ts`):

```json
{
  "version": 1,
  "id": "1a2b3c4d-…",
  "at": "2026-12-11T15:30:00.000Z",
  "kind": "message",
  "text": "Implement it",
  "about": { "kind": "document", "path": "/Users/me/folio/docs/design/x.md" },
  "root": "/Users/me/folio",
  "to": [{ "pid": 4242, "client": "Claude Code" }],
  "answers": []
}
```

- **`kind`**: `message`, or `commit` for **Commit this round**, which also
  keeps `round: { repository, branch, head }`: the commit `HEAD` was at
  when it was sent.
- **The same id** as the mailbox file: the message the agent takes is
  the request it answers.
- **Two files, one writer each.** The app and the MCP servers are
  separate processes, and the marks store's atomic rename only means the
  last writer wins. So the app writes `<id>.json` (the request, the
  user's `answers`, `committed`, what's been seen) and only the server
  writes `<id>.agent.json`: the agent's answers, and `done`. The thread
  is the two merged by time.
- **Answers** use the marks' `Reply` shape (`markTypes.ts`): author,
  text, time, `kind`, `options`.
- **Kept for 30 days**, then removed by the app at startup. A request is
  a conversation about a moment, not a record of the documents.
- **An older server** ignores the record: the message arrives as today,
  and the request reads "Sent" with no answer. So the server that writes
  answers goes to npm before the app release that shows them, as with
  each mailbox change.

## 2. What the agent reads

The message's line gains its id, as a note's location line has one:

```
Message from the user (message 1a2b3c4d), about /Users/me/folio/docs/design/x.md: Implement it
```

The wait's instructions after it say: when you've done what the message
asks, or can't, answer it with `folio_reply` and `messageId: "1a2b3c4d"`,
in a sentence or two; a question with options when you need the user to
choose. A message that asks to stop the loop needs no answer.

**Commit this round**'s text ends with "Then answer this message with
`folio_reply`: what you committed, in one line" in place of "Then say in
one line what you committed".

`folio_reply` takes `messageId` (8 hex digits, the first of the id, as
`noteId`) instead of `noteId` or `path`. `passage` doesn't apply.
`addressed: true` sets `done`; left out, the request stays open.

The skills (`review-loop`, `draft`, `plan`, `implement`, `build`) say the
same as the wait's instructions, in one line each.

## 3. Where the user sees it

**Announced** as a reply to a note is (agentNews.ts, agent-questions.md):
the status bar's line ("Claude Code answered your message", or "asked
a question"), and a system notification when Folio is in the background.
A click opens the request.

**Kept** in one place for all requests: **Messages**, a list in the
Marks view beside the notes, newest first. Each row is a request: the
message, what it's about, who it went to, its state, and its answers as
a thread, with option buttons on a question. Its states:

| State | Reads |
|---|---|
| Sent, not taken | **Sent**: the mailbox file is still there |
| Taken, no answer | **Taken by Claude Code** |
| Answered | The answer, and **Done** when the agent set `addressed` |
| A question | **Claude Code asks**, with its options; counts in "N questions" |
| Commit seen | **Committed abc123: <subject>**, with or without an answer |
| The session ended first | **Not taken**: the loop ended before the agent read it |

And where the request started:

- **This Round…** shows the last commit request's state under its
  buttons: "Asked Claude Code to commit · Committed abc123", so the
  dialog opened again after the commit says what happened.
- **A document's notes column**: a request about the document shows a
  one-line card at the top, "You asked: Implement it · Claude Code: Done",
  which opens it in **Messages**.

## 4. Answering the agent's question

A question on a request ("The tests fail. Commit anyway?") waits for
the user like a question on a note. The user picks an option or writes
an answer in the request's thread. Folio sends it to the same session as
a message that names the request ("About message 1a2b3c4d: Commit anyway"),
through the mailbox, so the agent gets it in its loop.

## 5. Commit this round, watched

After **Commit this round** is sent, the app compares the repository's
`HEAD` with the one in `round.head` when the git state changes (it
already watches it for the branch menu). A new commit on that branch
writes `committed: { sha, subject }` into the request. The request then
reads as committed even if the agent forgets to answer, or answers in
the terminal only.

## Phases

1. The request record, `messageId` on `folio_reply`, the id on the
   message's line and the wait's instructions; `@crazzybot/folio-mcp`
   to npm first.
2. **Messages** in the Marks view, the status bar line and the
   notification; the card in the notes column; the plugin's skills.
3. **Commit this round** as a `commit` request, its state in **This
   Round…**, and the `HEAD` watch.
4. Answering the agent's question (§4).

## Platforms

Desktop. The live demo has no agent, so no requests.
