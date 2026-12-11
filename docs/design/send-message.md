# A message in the Send dialog

Status: implemented; a message on its own, and its **About** chip, have
since moved to **Messages** ([request-answers.md](request-answers.md)
§4): the dialog's box goes with notes only. Builds on [sending-notes.md](sending-notes.md) §3 and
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
- **Sending.** **Send** and **Copy** work with a note picked. The footer
  says "2 notes + message". **Copy** puts the message at the top of the
  copied text, as **Send** does.
- **With notes only.** The box, labelled **Message with these notes**,
  shows while a note is ticked: it frames the notes, in the same round.
  A message on its own, with what it's about, is written in **Messages**
  (request-answers.md §4), and the header's **Send** is disabled while
  the document has nothing to send. (It used to open the dialog for a
  message alone; the chat, which shows the answer, replaced that.)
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

## What the message is about

A message goes as typed. Sent from a document's **Send**, "Implement it"
reaches the agent without saying which document "it" is: the dialog knew,
the agent doesn't. Other messages are about the whole workspace ("stop
the loop", "go on to phase 2"), and naming a document there would mislead.

### The chip

Moved to **Messages** (request-answers.md §4), where a message on its
own is written; the dialog's message frames the notes, which say which
documents they're about. As it was in the dialog:

```
│ Message                                   About: marks-dropdown.md ▾ │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ Implement it                                                     │ │
│ └──────────────────────────────────────────────────────────────────┘ │
```

- **Where.** On the **Message** label's line, at its right: it names what
  the message is about, and is read with it.
- **A drop-down**, not just **×** to drop the context: a message sent
  from a document can be about its folder or the whole workspace.
- **The default** is where the dialog was opened from:

  | Opened from | About |
  |---|---|
  | A document's **Send** (header) | That document |
  | The Marks view, with a folder focused | That folder |
  | The Marks view, with no folder focused | Nothing: the agent's whole root |

- **The choices**, by name in the list: the document's file name (only
  when the dialog shows one document), the folder as `docs/design/` (the
  focused one; with none focused, the documents' own folder, when it's
  below the agent's root; not the folders above it, to keep the list to
  three), and **whole workspace**, which is the agent's root. With
  nothing named, the chip reads **About: whole workspace**.
- **Include them** (send-other-documents.md) adds other documents' notes.
  A chip still on the document then moves to the nearest folder that
  holds them all (offered in the drop-down in place of the document's
  own), or the whole workspace when that's the agent's root: the notes say which documents they're
  about, and one document named over them all would mislead. A choice the
  user made stays.
- **Kept with the draft.** The choice the user made (document, folder or
  workspace) is kept with the message's draft, and applies to the
  dialog's own document or folder when it opens elsewhere; it goes back
  to the default once sent.
- **Only with a message.** The chip is dimmed while the box is empty: it
  says nothing about the notes.

### In the text

The context goes on the message's line, with the path the notes give the
agent (absolute in the desktop app, `reviewPath`):

```
Message from the user, about /Users/me/folio/docs/design/marks-dropdown.md: Implement it
Message from the user, about the documents in /Users/me/folio/docs/design/: Go on with these.
Message from the user: Stop the loop.
```

**Copy** and the **Text** tab show the same line: `formatReviewNotes`
takes the context with the message.

### In the message file

The message file gets an `about` field, written by the app and formatted
by the server:

```json
{ "id": "…", "at": "…", "text": "Implement it",
  "about": { "kind": "document", "path": "/Users/me/folio/docs/design/marks-dropdown.md" } }
```

- **`kind`** is `document` or `folder`; no `about` is the whole root.
- **Copy has no file.** It puts text on the clipboard, formatted in the
  app by the same `formatReviewNotes`: the context goes as the message's
  line above, the only form an agent reading pasted text can get. The
  field is for **Send**, where the server formats the line.
- **What the agent reads.** The wait's result is text, so the agent
  never sees a field: the server puts the context on the message's line,
  and its instructions after the notes name it again ("It's about the
  document …: read it first if you don't have it in mind"). With several
  messages, those name the latest one's.
- **Several messages** taken in one wait each keep their own line and
  context, as they're joined now.
- **An older server** ignores the field: the message arrives without its
  context, as it does today. So `@crazzybot/folio-mcp` 0.9.0, which reads
  it, goes to npm before the app release that sends it.

### The skill

`/folio:review-loop` reads a message with a context as being about that
document or folder: it reads it first when it doesn't have it in mind.
The plugin goes to 0.8.4 for it; agents without the plugin get the same
from the wait's instructions.

## Later

Buttons for the common ones (**Continue**, **Stop**), once the box has
been used for a while.
