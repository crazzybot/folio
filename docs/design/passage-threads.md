# Several threads on one passage

Status: implemented (2026-11-30). Builds on [marks.md](marks.md),
[inline-notes.md](inline-notes.md) and [agent-notes.md](agent-notes.md).

A passage could only have one note: selecting highlighted text opens its
highlight rather than making another. Agents' notes don't go through that
check, so a passage the agent comments on twice has two highlights on the
same text. The inline notes and the notes column showed both, but the
margin icons sat on top of each other and a click on the passage opened
only the newest, so the older threads couldn't be reached from the text.
And the user had no way to start a second, unrelated conversation about a
passage that already had one.

## Decisions

| Question | Decision |
|---|---|
| What counts as one passage | Highlights found at exactly the same text. Highlights that only overlap stay separate |
| Opening a passage | The popover shows one thread at a time, with **‹ 2 of 3 ›** to move between them (§1) |
| Which thread opens | From the passage, its margin icon or a selection: the newest thread not resolved, else the newest. From an inline note, a card or the Marks view: that note's thread |
| Margin icon | One per passage, with the number of threads, in the state that needs the user most (§2) |
| A new thread | **New thread** (+) in the popover, beside the pager, shown on every highlight that has a note (§3) |
| Colour | Belongs to the passage: picking one recolours all its threads |
| Remove | Removes the open thread only; the others stay on the passage |
| Agent notes on a passage with a thread | A thread of their own, as before. Not folded into the existing thread |

## 1. The pager

In the popover's top row, after the swatches and actions: **‹**, "2 of 3",
**›**. Only shown when the passage has two or more threads. Threads are in
the order they were made, oldest first. Moving to another thread keeps a
note being written, as closing the popover does. The popover stays where
it is, except in the notes column, where it's in the thread's card: there
the view scrolls as little as shows all of it, or to its top when it's
taller than the view. Only when moving between threads or starting one,
never as the user scrolls.

## 2. The margin icon

Threads on one passage would put their icons at the same spot, one
hiding the others. The passage gets one icon, with a small count when it
has two or more threads. Its icon is the state that needs the user most:
a question, then answered, unsent, sent, addressed, resolved, private.
Its tooltip lists the threads' first lines.

Notes kept on a heading after their passage went
([placing-notes.md](placing-notes.md)) already sit one under another, and
stay that way.

## 3. A new thread

**+** next to the pager (alone when there's one thread) makes another
highlight on the same text, in the passage's colour, and opens its note
editor. Closed with nothing written, it's taken away again, so no bare
highlight is left on the passage.

Selecting highlighted text still opens the passage's popover rather than
making a highlight: a second thread is always asked for, never made by
accident.

For the agent, each thread is a note of its own with the same quote, as
two agent notes on one passage already were.
