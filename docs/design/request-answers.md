# The agent's answer to a request

Status: implemented (2026-12-11), all three phases, on `feat/request-answers`. Builds on [send-message.md](send-message.md),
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
| Where the user sees it | Decided 2026-12-11: **Messages**, read as a chat with the agent: each message sent from **Send** or **This Round…**, and the agent's answers under it. A box at its foot sends another message, so the user can answer or follow up without opening **Send** (§3, §4). Changed the same day, after trying it: **Messages** is a tab of the agent panel, beside the agent's terminal, not a panel of its own (§3) |
| The dialogs | Neither waits. **Send** and **This Round…** close as they do now; the answer arrives later and is kept |
| Commits without an answer | Decided 2026-12-11: answers by id (A) and the commit watch (C) together. Folio watches the repository after **Commit this round**: when `HEAD` moves, the request shows "Committed abc123: <subject>" whether or not the agent answers |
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
  "workspace": "/Users/me/folio",
  "to": [{ "pid": 4242, "client": "Claude Code" }],
  "notes": { "count": 4, "documents": ["docs/design/x.md"] }
}
```

- **`workspace`**: the folder open in Folio when it was sent. **Messages**
  shows the open folder's requests.
- **`notes`**: how many notes went with the message, and their documents,
  for the chat's "4 notes on x.md". Absent for a message alone.

- **`kind`**: `message`, or `commit` for **Commit this round**, which also
  keeps `round: { repository, branch, head }`: the commit `HEAD` was at
  when it was sent.
- **The same id** as the mailbox file: the message the agent takes is
  the request it answers. A message to several sessions has one id, and
  one mailbox file each with it.
- **Two files, one writer each.** The app and the MCP servers are
  separate processes, and the marks store's atomic rename only means the
  last writer wins. So the app writes `<id>.json` (the request,
  `committed`, and `seen`: when the user last saw its answers) and only
  the server writes `<id>.agent.json`: `taken` and `takenBy` when its
  wait gives the message to the agent, the agent's answers, and `done`.
- **The user's answer is a request of its own** (decided while building,
  2026-12-11), with `inReplyTo`: the request it answers, and `choice`
  when it picks an option. It goes through the mailbox like any message,
  so it needs an id the agent can answer, and the chat shows it under
  the request it answers. Kept in the first request's file, it would
  have no id of its own.
- **Answers** use the marks' `Reply` shape (`markTypes.ts`): author,
  text, time, `kind`, `options`.
- **Kept for 30 days**, then removed by the app at startup. A request is
  a conversation about a moment, not a record of the documents.
- **Cleared by the user** sooner, from the **Messages** panel: **Remove**
  on a request, or **Clear Messages** in the panel's header for all of
  this folder's requests. The app removes both files. A message still
  in the mailbox is left there, so the agent still gets it; its answer
  then has no request to go under, and the server drops it (it writes
  `<id>.agent.json` only beside an `<id>.json`).
- **An older server** ignores the record: the message arrives as today,
  and the request reads "Sent" with no answer while the session is live
  (it took the message without saying so).
- **An older app** writes no record: the server gives the message no id,
  and `folio_reply` with a `messageId` it doesn't know says to answer in
  the terminal. So the server that writes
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

The `review-loop` skill says the same as the wait's instructions. The
others (`draft`, `plan`, `implement`, `build`) wait "as
`/folio:review-loop` does", so they follow it without a line of their
own.

A message that answers a request names it: "Message from the user
(message 9f8e7d6c), answering message 1a2b3c4d: Commit anyway".

## 3. Where the user sees it

**Announced** as a reply to a note is (agentNews.ts, agent-questions.md):
the status bar's line ("Claude Code answered your message", or "asked
a question"), and a system notification when Folio is in the background.
A click opens the request.

**Kept** in **Messages**: a chat with the agent, oldest at the top and
the newest at the foot, as a chat reads. It shows what was asked through
Folio and what came back, whichever terminal the agent runs in.

**Messages is a tab of the agent panel** (decided 2026-12-11, after
trying it as a panel of its own). The panel has two tabs in its header:
the agent (its terminal, "Claude Code · folio") and **Messages**. Both
are a conversation with the agent, and side by side they took two
columns from the documents and showed each answer twice. As a tab, it
docks where the panel docks, at its size, and its edge resizes the
panel. A dialog was the other choice: it suits **Send** and **This
Round…**, which are done and closed, but answers come minutes later,
and the user reads them beside the document they're about.

- **Behind the tab, the session runs on.** **Messages** is drawn by the
  document page in the room the panel keeps; the terminal's view is
  hidden, not ended.
- **Messages alone starts no session.** A user whose agent runs in
  another terminal opens **Messages** and never starts one in Folio;
  the agent's tab starts it, as opening the panel does.
- **Opening it.** The speech bubble in the status bar opens the panel on
  **Messages**, and **Claude Code** on the terminal; each hides the
  panel when its tab already shows. ⌘J / Ctrl+J opens the tab used
  last. The announcement, the notification, a notes-column card and
  **This Round…** open **Messages**.
- **Where it scrolls.** A card or **This Round…** scrolls the chat to its
  request once. After that a new message or answer scrolls into view, as
  it does otherwise: at the foot, or in its thread further up. Opened
  again by its tab, **Messages** starts at the newest.
- **News on the other tab.** An answer or a question arriving while the
  terminal shows doesn't switch tabs: the user may be typing in it, and
  the answer is in the terminal too. The **Messages** tab gets a dot,
  and the status bar's line announces it.

Each request is a bubble from the user: the message, what it's about
(a link to the document, or "4 notes on x.md" when it went with notes
from **Send**, or "Commit this round on feat/x"), and who it went to.
A commit request shows only "Commit this round on feat/x": its text is
the agent's instructions, written by the app, not by the user.
Under it, its state and the agent's answers, with option buttons and
**Answer…** on a question. A request's **×** removes it. Its states:

| State | Reads |
|---|---|
| Sent, not taken | **Sent**: the mailbox file is still there |
| Taken, no answer | **Taken by Claude Code** |
| Answered | The answer, and **Done** when the agent set `addressed` |
| A question | **Claude Code asks**, with its options; counts in "N questions" |
| Commit seen | **Committed abc123: <subject>**, with or without an answer |
| The session ended first | **Not taken**: the loop ended before the agent read it |

And where the request started, a pointer into the panel:

- **This Round…** shows the last commit request's state above its
  buttons: "Asked Claude Code to commit · Committed abc123", so the
  dialog opened again after the commit says what happened.
- **A document's notes column**: a request about the document shows a
  one-line card at the top, "Claude Code: Done · You asked: Implement it",
  which opens it in **Messages**.

## 4. Writing again from Messages

A box at the panel's foot writes to the agent. It answers the thread the
user is reading, or sends a new message, as **Send** does with no
notes: a new request, at the foot of the chat, which goes to
the session the last request went to. With more than one session live,
a menu under the box picks it, by agent and folder. No
session in a loop: the box is disabled, saying so ("No agent is
waiting"), since the message would never be read.

**About**, over the box, says what a new message is about, as the Send
dialog's chip did (send-message.md, "What the message is about"): the
document open beside the panel, each folder holding it below the
recipient's root, nearest first, and **whole workspace**. It starts on
the document, and keeps the user's choice while it's offered. An answer
keeps its request's. This replaced the Send dialog's message on its
own: the dialog's box now shows only with notes ticked, since a message
that frames notes has to go in the same round as them, and **Copy**
has no agent to send a message to.

**The box replies by default** (decided 2026-12-13). It first started a new
message unless the user clicked **Answer…** or **Reply…**. But whoever
reads an answer types under it, and found only after sending that the
message had left its thread. So the box answers the thread at the foot
of the chat, or the one a notes-column card opened the panel on, when:

- the agent had the last word there: while it works, what the user types
  is something else;
- a session it went to is still live;
- the thread isn't about another document than the one open. A reply keeps
  its request's **About**, so "implement it" would reach the agent with
  the wrong document. A thread about a folder covers the documents in it,
  one that went with notes the documents they're on, and one about nothing
  in particular (a commit) any.

Otherwise it starts a new message. A bar over the box says which thread
it answers ("Replying to: …", or "Answering: …" for a question), in the
place of **About**, with **New message** to start one instead, until the
agent's next answer. A line beside the thread ties it to the bar, wherever
it is in the chat, and the thread has no **Reply…** or **Answer…**, which
would do nothing; after **New message** they're back, as the way to return. What the box is for doesn't change while there's
text in it, unless the user changes it: an answer may come, or another
document be opened, as they type. Two other choices were left: always
replying, which sends the wrong document, and two send buttons, where
`⌘↩` still needs a default.

Another thread is answered with **Answer…** on its question, or **Reply…**
on any other answer, which point the box at it (Escape points it back);
a question with options also with a click on one. So a follow-up ("and the
tests too") stays in its thread. The answer goes to the sessions the question came
from while they're live, and names the request it answers
("answering message 1a2b3c4d", §2). It shows under that request in the
chat, not at the foot, so a question and its answer stay together. It
goes through the mailbox, so the agent gets it in its loop.

**Only the new message is sent**, never the chat before it. The agent
already has the conversation in its own session; the chat is the
user's record of it, and its requests are mostly unrelated (a commit,
a batch of notes, a question about a document). A message from the box
carries its text and, when it answers a request, that request's id, so
the agent knows which question it answers without being told it again.

## 5. Commit this round, watched

After **Commit this round** is sent, the app compares the repository's
`HEAD` with the one in `round.head` when the git state changes (it
already watches it for the branch menu). A new commit on that branch
writes `committed: { sha, subject }` into the request. The request then
reads as committed even if the agent forgets to answer, or answers in
the terminal only.

**Both land on the same request.** The agent commits first and answers
after, so `committed` is usually there before its answer. The request's
thread shows them in time order, one under the other:

```
You: Commit this round on feat/x
  ✓ Committed abc123: feat: the first run           (from git, 16:02)
  Claude Code: Committed 4 files on feat/x. Done.   (its answer, 16:02)
```

The answer is found by the message id it gives, not by when it comes, so
an answer that arrives after the commit (or after a second commit, or
the next day) still goes under its own request. Only the first commit
after the request is attached: a later one belongs to the next round.
The status bar announces each, but once per request: when the answer
follows the commit within a few seconds, it says "Claude Code committed
abc123" once rather than twice.

## Phases

1. The request record, `messageId` on `folio_reply`, the id on the
   message's line and the wait's instructions; `@crazzybot/folio-mcp`
   to npm first.
2. The **Messages** panel with its box for writing and answering (§4),
   the status bar line and the notification; the card in the notes
   column; the plugin's skills. The box comes with the panel: a chat
   that can't be answered would leave the agent's questions waiting.
3. **Commit this round** as a `commit` request, its state in **This
   Round…**, and the `HEAD` watch.

## Platforms

Desktop. The live demo has no agent, so no requests.
