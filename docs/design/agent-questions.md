# Questions from the agent: one name, one mark

Status: implemented.
Builds on [agent-notes.md](agent-notes.md) (the agent's own notes),
[agent-integration.md](agent-integration.md) (new replies) and
[note-lifecycle.md](note-lifecycle.md) (states and icons).

An agent's notes are counted in four places, and each counts something
else under the same words. With 7 questions and 2 comments, none opened:

| Where | Shows | Counts |
|---|---|---|
| Documents list | **?7** pill, "9 highlights" in the hover card | Questions waiting on an answer (`isOpenQuestion`) |
| Status bar | "Claude Code asked 9 questions" | Agent notes not opened yet, comments included (`isNewAgentNote`) |
| Marks view | **New question** on all 9 | The same: not opened yet, whatever the kind |
| The document | The **answered** icon on the 7, **addressed** on the 2 | The note's state: a question looks like any note the agent answered |

So a comment is called a question, and once opened, a question the user
hasn't answered looks like everything else in the document. The **?7** is
right, but nothing else in the app shows which 7 it means.

## Three words

Each idea gets one word, used the same way everywhere.

- **Question**: the agent waits on the user's answer. It's a question or
  decision note the agent spoke last on, or any note whose latest agent
  reply asks: it has options, or `kind: "question"` (see
  [Replies that ask](#replies-that-ask)). It stays a question until the
  user replies, picks an option or resolves it. Decisions count as
  questions: a pick is an answer.
- **New**: the user hasn't opened it yet. Worded by what's new: **New
  question**, **New decision**, **New comment**, **New reply**. Opening the
  note clears it, as today; a question stays a question.
- **Comment**: the agent's information, nothing to answer. Never counted
  as a question.

## One mark

A question has its own icon: a solid note bubble in the accent colour with
a **?** cut out of it. It's the strongest icon on the page: the agent can't
go on until the user answers, while **answered** only asks them to read. It takes the
place of the **answered** icon on those notes only; a user's note the
agent answered without asking keeps **answered**. The new-dot goes on top as on
any icon.

The **?** is the one the Documents pill already uses, so the pill, the
mark in the margin and the row in the Marks view look alike.

In code: `NoteIconKind` gets `question`, and `loopKind` returns it when
`isOpenQuestion`; `needsYou` includes it.

## Replies that ask

The agent knows when it asks, so it says so, as `folio_add_notes` does
with `kind`; Folio doesn't guess from the words. `folio_reply` takes
`kind`:

- `question`: the reply asks something, to answer in words.
- `decision`: implied by `options`, which it already takes.
- absent: an answer, as today.

`kind` is stored on the agent's reply, as `options` are, and not together
with `addressed`: a reply that asks leaves the note waiting on the user.
`isOpenQuestion` reads the latest agent message's kind: the note's own
while the agent hasn't replied, else its latest reply's. The tool's
description asks for `kind: "question"` whenever the reply ends on
something the user must answer.

## Each place

**Documents list.** The **?7** pill stays. The hover card gets a line
with the icon: "7 questions for you".

**Status bar.** Says what's new, by kind, and never calls a comment a
question:

- "Claude Code asked 7 questions"
- "Claude Code asked 7 questions and left 2 comments"
- "Claude Code replied to 3 notes and asked 2 questions"
- "Claude Code left 2 comments"

The pill holds the first count. A click opens the next new note in
document order, as today.

**Marks view.** A question's row has the **?** icon. The label under it
names what's new by kind (**New question**, **New comment**). The
document's summary line counts questions apart: "7 questions · 2
addressed", rather than "7 answered".

**The document.** The margin marker has the **?** icon. The inline note
starts with the icon and "Question from Claude Code:", as a comment starts
with "Comment from Claude Code:". The popover's state row says **Waiting
on your answer** with **Resolve**, in place of "Question from Claude Code",
which the thread's first message already says.

**Dock and notification** (desktop). The same wording as the status bar
(`replyAlerts.ts` and `repliesParts` share it). The Dock badge counts new
notes, as today.

## What doesn't change

- The data, but for `kind` on an agent's reply. Whether a note is a
  question is worked out from the kind of the agent's latest message, its
  state and who spoke last.
- The states (note-lifecycle.md). A question is still `sent` and
  **answered** in the loop's terms; only its icon and label differ.
- **Needs your attention** in the Marks view's filter: it lists every note
  the agent spoke last on, questions or not.
