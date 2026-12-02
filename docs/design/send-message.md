# A message in the Send dialog

Status: implemented. Builds on [sending-notes.md](sending-notes.md) §3 and
[review-loop.md](review-loop.md).

With the agent waiting on Folio, the user still goes back to the terminal
to say "all questions are answered, go on to the implementation" or "stop
the loop". A **Message** box in the Send dialog lets them say it from
Folio, with the notes or on its own.

A note on the document as a whole already goes first, but it's kept,
belongs to one document and waits for a reply. The message is said once,
to the whole batch, and is the only way to send something when no note
is picked.

## The dialog

```
│ ▸ Sent before (2) · not included                                 │
│ ──────────────────────────────────────────────────────────────── │
│ Message                                                          │
│ ┌──────────────────────────────────────────────────────────────┐ │
│ │ All questions are answered: go on to the implementation.     │ │
│ └──────────────────────────────────────────────────────────────┘ │
│ ☑ Don't send these notes again   2 notes + message  [Copy] [Send]│
```

- **The box.** Under the list, above the footer, in both tabs: two lines,
  growing with the text. Markdown, as a note is.
- **Sending.** **Send** and **Copy** work with a note picked or a message
  typed. The footer says "2 notes + message", or "Message only". **Copy**
  puts the message at the top of the copied text, as **Send** does.
- **Opening it with no notes.** The header's **Send** is disabled while
  the document has nothing to send, unless an agent is Live on it: then
  it opens the dialog for a message alone, with the box focused.
- **Don't send these notes again** applies to notes only: hidden when
  the list has no notes, disabled while none is ticked.
- **The draft.** The dialog keeps the text until it's sent, also when
  closed and opened again; it's not stored on disk.
- **Text tab.** Shows the message where the agent gets it, first.

## In the text

The message comes first, before the notes, since it frames them:

```
Message from the user: All questions are answered: go on to the implementation.

Review notes on spec.md. Each quote is from the document, …
```

Sent alone, it goes without the opening line (`defaultIntro`): there's
nothing to revise.

## To the agent

**Copy** needs nothing more: the message is in the text. **Send** has to
reach the session, and a message has no document to record a round on.

- **A mailbox per session** (the stop file's pattern). The app writes the
  message to `~/.folio/agents/<pid>.message-<id>.json` for each session
  **Send** goes to, beside its presence and stop files: `{ id, at, text }`.
  One file per message, so a second message before the agent takes the
  first never races with it; the wait gives them in order. Only sessions
  the app shows as Live get one.
- **The wait takes it.** `folio_wait_for_review` returns on a message as on
  a round of notes, and removes the file. With notes in the same send, it
  waits for both (the settle it already does) and returns them together.
  The background wait ([background-wait.md](background-wait.md)) wakes on
  a message too, and the agent fetches it as it fetches notes.
- **A `message` field** in the result beside `text`, so the skill tells a
  message from a round of notes.
- **Not a mark.** It has no passage and nothing to reply to, so it isn't
  kept in the marks. Once taken, it's gone; when the loop ends first, the
  session's server removes it.
- **No Undo.** As with notes sent to an agent, the agent has it within a
  second.
- **A new server first.** Taking a message is the wait's job, so it needs
  `@crazzybot/folio-mcp` 0.7.0. An older server's presence looks the same
  to the app, and it never takes a message: one sent alone waits unread
  until the loop ends, though notes still arrive. So 0.7.0 goes to npm
  before the app release that adds the box.

## The skill

`/folio:review-loop` says what to do with it; `/folio:draft` and
`/folio:implement` wait as it does. The wait's own instructions say the
same, for agents without the plugin:

- On a message alone, does what it says, with no replies to write.
- On a message with notes, reads the message first: it frames the notes.
- A message that asks to stop ends the loop, as one typed in the terminal
  does.

## Later

Buttons for the common ones (**Continue**, **Stop**), once the box has
been used for a while.
