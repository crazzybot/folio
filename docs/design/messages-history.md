# Keeping old conversations in Messages

Status: implemented (2026-12-14). Builds on [request-answers.md](request-answers.md)
(**Messages**, its records and its box) and [marks.md](marks.md) §4 (the
Marks view's filter).

**Messages** was built for the moment: ask the agent something, read what
came back, clear it. Used every day, it holds conversations worth going
back to: why something was decided, what the agent found, which commit
followed. Three things stand in the way:

- **They don't last.** Folio removes messages older than 30 days when it
  starts, and **Clear Messages** removes all of the folder's at once,
  without asking.
- **They're long.** Every conversation shows in full. Reaching one from
  yesterday means scrolling through all the answers since.
- **They can't be found.** There's no search, and no way to see only those
  about one document.

In this document, a conversation is a message that starts a thread, with
the agent's answers and the user's replies under it.

## Decisions

| Question | Proposal |
|---|---|
| How long they're kept | Until the user deletes them (§1) |
| **Clear Messages** | Removed. A conversation is deleted whole, one at a time (§1) |
| An archive | None: old conversations stay in the same list, collapsed (§2) |
| Short commands ("create a PR", commits) | Collapsed like the rest, never removed by Folio (§2) |
| Order | By latest activity, under day headings (§3). Decided 2026-12-14: by start, a reply in an old conversation would stay far up the list |
| Only one document's conversations | A filter that stays on the document it was turned on for, whichever document is open (§4). Decided 2026-12-14: following the open document, as the Marks filter does, would hide the conversation being answered |
| What the box replies to | The last conversation, whichever document is open (§5). Decided 2026-12-14: the bar over the box says what it replies to and has **New message**, which is enough to avoid replying by mistake |
| Finding one | A search over messages, answers, documents and commits (§6). Decided 2026-12-14: matches stay collapsed and show the passage that matched |
| By date | No filter: the day headings do it (§3) |
| Very long lists | The latest 50 conversations, then **Show earlier** (§7) |

## 1. Kept until deleted

The app stops removing requests by age. It still removes an agent file
whose request is gone.

**Clear Messages** goes. With everything kept on purpose, one click that
removes it all is a risk with little use.

**Deleting a conversation** removes all of it. Today the **×** removes
only the first message: the user's replies stay, and each shows as a
conversation of its own. The **×** becomes **Delete conversation**, on an
open conversation's first message and on a collapsed one's line. It asks
first when the conversation has more than one message or an answer, since
there's no undo.

As now, deleting a message the agent hasn't read doesn't stop it from
getting it.

**Old messages and new sessions.** A request names its session by process
id, and the system reuses those. Over months, a new session can get the id
of one long gone: its old messages would read **Sent** again, and a reply
would go to an agent that knows nothing of them. So a session counts as a
request's only if its loop started before the request was sent
(`started` in `AgentSession`). A server too old to say when it started is
matched by id alone, as today.

**An older Folio** still removes messages older than 30 days, if it's
started on the same computer.

## 2. Collapsed conversations

An old conversation takes one line, and a click opens it in place:

```
 Saturday 12 December
 ▸ I would like to record the process video…   Done       15:10
 Yesterday
 ▸ create a PR                                 Done       05:24
 ▸ ✓ Committed abc1234: feat: show each…                  17:02
 ▸ I am going to give my honest opinion…  4    Answered   23:58
 Today
 ▾ ┌ You · About messages.md · 13:54 ─────────────────┐
   │ I am thinking about the Messages panel…          │
   └──────────────────────────────────────────────────┘
     Claude Code · 14:02
     I'd collapse old conversations and add search…
```

The line has the message's first words, the number of messages when the
user replied in it, how it ended, and the time of the last activity. A
commit request shows its commit instead, or "Commit this round on feat/x"
until there's one. What it's about is in the line's tooltip: in a narrow
panel, the first words say more.

**Open when Messages opens:**

- the one with the latest message, the user's or the agent's: it's the last
  in the list (§3);
- one with an answer the user hasn't seen;
- one where the agent asks something or is still working, while its
  session is live. After that nobody is waiting, and it collapses with
  "Claude Code asks" or "Taken" on its line;
- the one the box is replying to, or that a card opened the panel on.

**Nothing collapses while the user is reading.** A conversation that's
open stays open until the user collapses it, or closes **Messages** and
opens it again. What the user opened or collapsed isn't kept after that.

**Seen means shown.** Today every answer counts as seen when **Messages**
is open. With collapsed lines and filters, only the answers in an open
conversation do. An answer arriving in a collapsed one opens it.

**Short commands** aren't treated apart. Folio can't tell a typed "create
a PR" from a request that matters, and a wrong guess would lose something.
At one line each they cost little, and a commit's line is a useful mark of
what was done when.

## 3. Order and days

Conversations are ordered by latest activity, the newest at the foot, under
headings for the day: **Today**, **Yesterday**, then the date, with the
year when it isn't this one. Activity is a message from the user, an answer
from the agent, or the commit that followed.

The day a conversation is under, and the time on its collapsed line, are
those of its last activity, not of its start. Opened, each message in it
shows its own time, so the user still sees when it began.

Today they're ordered by when they started. That works for a short list.
But a reply in a conversation from two weeks ago would stay two weeks up,
away from the box and from everything else that's new. By latest activity,
it moves whole to the foot: a question and its answer still stay together.

## 4. Only one document's conversations

The Marks view has **Only the open document**, which follows the reader
from one document to the next. The same rule would be wrong here. A user
answering the agent often opens another document to check something, and
the conversation they're answering would disappear from the list.

So the filter **stays on the document it was turned on for**. With
`messages.md` open, the filter menu offers **Only about messages.md**.
Once on, a bar over the list says so:

```
 Only about messages.md                                  ×
```

Opening another document changes nothing in the list. The menu then offers
that document, to switch to it; **×** shows everything again. The filter
lasts until it's turned off or the folder is closed, and isn't kept when
Folio restarts.

**What it shows:** conversations about the document, and those sent with
notes on it. One about a folder, about the whole workspace or about
nothing in particular, as a commit is, doesn't show.

**What it never hides:**

- a conversation the user is replying to: picked with **Reply…** or
  **Answer…**, or with text in the box. If it's about something else, it
  stays in the list until the user sends or starts a new message;
- one the user has just sent, whatever it's about.

**What needs the user elsewhere is counted, not shown.** When a hidden
conversation has a new answer or a question, the bar adds "1 new answer in
other conversations", and a click on it turns the filter off. The status
bar's line and a notes-column card also turn it off when they open a
conversation it hides.

## 5. What the box replies to

Today the box replies to the conversation at the foot of the list, unless
it's about another document than the one open: then it starts a new message
(request-answers.md §4). So a user who opens another document to check
something, before typing anything, loses the reply they were about to
write.

**Opening another document never changes what the box replies to**, with
the filter or without it. The risk that rule guarded against was "implement
it" reaching the agent with the wrong document. The bar over the box is
enough for that: it says which message the user is replying to, with **New
message** beside it.

The rest of the rule stays. The agent must have had the last word, with its
session still live. The conversation at the foot is now the one with the
latest activity (§3), or with the filter on, the last one the filter shows.
Once the user has typed something, or picked a conversation with **Reply…**
or **Answer…**, a later answer or the filter doesn't change it either.

**About**, for a new message, starts on the open document as today, or on
the filter's document while it's on.

## 6. Search

A search field over the list, beside the filter's button; in the panel's
header when it's docked at the bottom, where the list is short. It looks in the
user's messages, the agent's answers, the names of the documents they're
about, and commits' subjects and ids. Every word has to be in the
conversation, in any order; case doesn't matter.

A match stays collapsed, with the passage that matched under its line. The
passage is where the words stand together as typed, if they do anywhere in
the conversation; else where the most of them are close to each other.
Every word found in it is highlighted. A click opens the conversation
there. Opening every match in full would bring back the long list the
search is meant to avoid.

Search works with the filter: both apply. It never hides a conversation
the user is replying to either (§4). Escape in the field clears it.

## 7. When there are thousands

**The list** shows the latest 50 conversations, with **Show earlier** at
the top for the next 50. Search and the filter look in all of them.

**The files.** To keep **Messages** current, the app reads every request
again, from every folder it was used on, when a message or session file
changes and every 15 seconds. That's a few milliseconds for a hundred
small files, and it grows with each one kept. Instead, it keeps the
requests in memory, and reads again only the files whose time or size
changed. It also lists the mailbox once per check, not once per request.

The app still sends the whole list to its windows when something changes.
Measured with 5,000 generated requests (2026-12-14): a check takes about
95 ms in the background, where reading every file takes about 270 ms, and
copying the list for a window 15 ms. So it stays as it is.

The records don't change: no new fields and nothing to migrate.

## Built

All of it on 2026-12-14, on `feat/messages-history`: the files in
`packages/core/src/requests.ts` and `desktop/src/requests.ts`, the list's
rules in `frontend/src/conversations.ts`, and the panel in
`frontend/src/components/MessagesPanel.tsx`.

## Not doing

- **An archive.** It would be a second place to look, with a rule to
  remember for when things move there.
- **Removing short commands automatically** (§2).
- **A filter by date** (§3).
- **Export.** A conversation that matters is better recorded in a document.

## Platforms

Desktop. The live demo has no agent, so no messages.
