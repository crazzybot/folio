# Notes column: inline, beside, or icons

Status: implemented (2026-11-29; crowded notes, 2026-12-24).
Builds on [inline-notes.md](inline-notes.md) (its "Later" section),
[agent-integration.md](agent-integration.md) (threads) and
[note-lifecycle.md](note-lifecycle.md) (state icons).

Notes are shown two ways today, under **Notes: In margin | Inline**:

- **Inline**: the note's text under its passage, and one line for its
  replies ("↳ 3 replies · latest from Claude Code, 10:02").
- **In margin**: only a state icon in the right margin, level with the
  passage. The text is read by hovering or clicking.

Both fall short in a review loop. Inline shows the first message, which is
the one the user already knows: they wrote it, or it's the agent's question
they already read. What changed is the latest reply. In margin shows
nothing until hovered, while a wide window has hundreds of pixels to its
right of the text doing nothing.

This proposes three modes: **Inline** (kept, showing the latest message),
**Beside** (a notes column right of the text, new), and **Icons** (today's
**In margin**, renamed).

## Decisions

| Question | Proposal |
|---|---|
| The modes | **Notes: Inline \| Beside \| Icons**, in the header's display options menu |
| The default | **Beside** on a window wide enough for it, else **Inline** |
| What inline shows | The latest message of the thread, with a line naming the first one and how many there are (§1) |
| What a card in the column shows | The same as an inline note: the latest message and the thread's summary (§2) |
| When a card shows the whole thread | When it's selected: its passage or card clicked. Not on hover (§3) |
| Where the column goes | Right of the text, the text and column centred together as one unit; a pinned outline stays at the window's right edge, right of the column (§4; the outline is a drop-down otherwise, [outline-dropdown.md](outline-dropdown.md)) |
| A window too narrow | **Beside** shows notes inline, and goes back to the column once there's room. The choice stays **Beside**, and the menu says so: its item reads **Beside** with "Inline on narrow windows" under it (§4) |
| The column's width | Fixed, 300 px |
| Margin icons in **Beside** | Not shown: each card carries the state icon |
| Replying and the other actions | In the card, once selected: everything the popover does today. The popover isn't opened in **Beside** (§3) |
| The stored value | `folio.notePlace`: `inline`, `beside`, `icons`. The old `margin` reads as `icons` |

## 1. Inline: the latest message

```
  We will store events in Postgres, one table per aggregate.
  │ Claude Code · 10:02                                           ✓
  │ A single table makes replays slower past ~10M events; the
  │ per-aggregate split keeps each stream's reads local. I've…
  │ ↳ On "Why not a single events table?" · 4 messages
```

- A note with no replies looks as today: its text, its state icon.
- A thread with replies shows its **latest message**, with its author and
  time, clamped to three lines. Under it, one line: the start of the first
  message and how many there are. Hovering that line shows the first
  message in full, as the reply line's title does today.
- The **New** label stays on the summary line while replies are unread.
- An agent's question answered by the user shows the user's answer: it's
  the latest. The question is in the summary line.

## 2. Beside: the notes column

```
 ┌──────────── text ────────────┐  ┌──── notes ────┐
 We will store events in           │ ✓ Claude Code  │
 Postgres, one table per           │ A single table │
 aggregate.                        │ makes replays… │
                                   │ ↳ 4 messages   │
 Snapshots are taken every         │ ↗ You          │
 100 events.                       │ Where does 100 │
                                   │ come from?     │
                                   └────────────────┘
```

- A card for each highlight with a note, level with the first line of its
  passage. A card holds what an inline note does (§1): the latest message,
  clamped to three lines, and the summary line.
- **Collisions**: when cards would overlap, the later ones move down, in
  the order of their passages. A card is never moved above its passage,
  and never far below it: where there are too many, some collapse to a
  line or an icon (**Crowded notes**, below).
- The card's left edge has the highlight's colour, as an inline note's
  rule does.
- Hovering a passage lights its card; hovering a card underlines its
  passage. Same rules as inline (inline-notes.md §5).
- **Document note** ([document-notes.md](document-notes.md)): stays
  above the text, under the document's status, in every mode: it sits by
  the status it asks to change, and one place for it is simpler to keep
  right than two.
- **Passages Folio can't place** (closed `<details>`, diagram, math):
  their card is level with the block, as the margin icon is today.
- **Table notes**: level with the cell's row, labelled with the column as
  inline notes are.
- Private notes have a card, without a state icon.

### Crowded notes

Decided 2026-12-24. Until then a long run of notes pushed the column down
without a limit, as in Google Docs. That failed with notes whose passage is
gone: they all stay on one heading ([placing-notes.md](placing-notes.md)),
and twenty of them pushed every card after them, and the form of a new
note, out of view.

- A card may be up to about one card's height (130 px) below its passage,
  so two notes on one passage are both cards. Past that, notes above it
  collapse, first to one line: the state icon and the start of the
  message. So of two notes on neighbouring lines of a paragraph, both can
  still be read. When lines aren't enough, they collapse to their icons, in a
  row that wraps, level with the first one's passage. Icons near each other
  share a row.
- **What collapses first**: addressed or resolved notes whose passage is
  gone, then the other addressed or resolved ones, then the rest. Questions
  waiting on the user and notes with something new are last. All of one kind
  are lines before the first of them is an icon.
- Notes whose passage is gone have a row of their own, labelled **Passage
  changed**, so it's clear why they're on that heading. They have no lines:
  the row's label says what a line couldn't.
- An icon works as a margin icon does: hovering shows the note, a click
  opens its card. The card takes the place of a line, or of an icon alone in
  its row, as it does a closed card's. An icon among others, or in a labelled
  row, stays there, so the others don't move under the pointer, and the card
  opens under the row, never over it.
- **The open card is level with its passage**, a new note's form too, or
  up to one line under it, so a note on the row of text before stays above it
  as a line. Cards above that reach further collapse; the ones below move down,
  however far. Closing it puts them back. A row of other notes with no
  room left above the card goes under it.

Considered: moving the cards above up, as Google Docs does (twenty notes
end up beside other text, or above the document); one card for all the
notes of a heading (no help for many notes in one paragraph); a pile that
scrolls (scrolling inside scrolling, and it hides which notes need the
user); only scrolling to the form (the passage goes out of view).

## 3. Showing the whole thread

A card shows one message. The whole thread shows when the card is
**selected**: clicking its passage or the card. A selected card grows in
place to the full thread with the reply field, the cards under it move
down, and the column scrolls with the document. **Esc**, or clicking
elsewhere, collapses it.

Not on hover of the passage: the pointer rests on text all the time while
reading and selecting (inline-notes.md decided the same for tooltips), and
a card growing and pushing the column down under a moving pointer would
make the column jump while reading.

A thread longer than the window scrolls inside the card, with the latest
message in view.

In **Beside**, the popover doesn't open: the selected card is the popover,
in the column instead of over the text. It holds everything the popover
does today:

- the highlight's colour, and **Remove highlight**;
- the note: **Edit note**, with **Save** and, with an agent in the loop,
  **Send**; **Esc** cancels the edit, not the selection;
- the thread, its replies (deleting one's own) and the **Reply** field,
  with **Save** and **Send** as in the popover;
- an agent's decision: its options, picked with a click;
- the state: resolve, reopen, keep private.

The controls are the popover's own components (`NoteThread` and the rest),
so the two can't drift apart. In **Inline** and **Icons** the popover stays
as today.

**Writing a new note** (decided 2026-11-29) happens in the column too: the
highlight gets a card as soon as its note is being written, level with its
passage, holding the form; the cards under it move down. **Save** makes it
an ordinary card; **Esc** on an empty note leaves a plain highlight, and
the card goes. A highlight without a note keeps the small colour bubble
beside the text: there's nothing to put in a card.

## 4. Layout and width

- The column is 300 px wide, with 40 px between it and the text: room for
  the **Add a note** button beside a block, which would cover the cards
  at less. Not
  resizable: the cards' layout is simpler with one width, and 300 px fits
  three lines of a short message.
- The column scrolls with the document: it's inside the document's
  scrolling area. A pinned outline (220 px) stays outside it, at the
  window's right edge, so from left to right: document list, text, notes
  column, outline. The outline is otherwise a drop-down over the text
  ([outline-dropdown.md](outline-dropdown.md)).
- The text keeps its reading width (720, 880 or 1200 px), and the text and
  the column are centred together. When the window is too narrow for both,
  the text narrows first, down to 560 px; under that, notes are shown
  inline.
- With **Reading width: Full** the text takes what the column leaves.
- The room for the column is what the document list and the agent panel
  leave. A pinned outline docks only where the column still fits beside
  it; else it's shown as the drop-down (outline-dropdown.md §2).
- The agent panel docked on the right ([agent-panel-position.md](agent-panel-position.md))
  takes its width first: the column fits in what's left, or falls back
  to inline.
- The menu says what **Beside** does on a narrow window before it
  happens: the item reads **Beside**, with "Inline on narrow windows" in
  smaller text under it. While it's falling back, that line reads "Shown
  inline: widen the window". A label like "Beside on wide windows" was
  considered; it's long for a menu item and still doesn't say what
  happens otherwise.
- Inline notes make the document longer, so the same scroll position
  shows another part of it. When notes are shown another way (the menu,
  or a resize that brings the column or takes it away), and on any resize,
  the text at the middle of the view stays there (`viewAnchor.ts`). That
  text is noted as the reader scrolls, since the layout has already changed
  by the time React or the resize tells of it; a scroll that comes with a
  resize is the text reflowing and doesn't move it.

## 5. Icons

Today's **In margin**, renamed: the state icons in the right margin, the
text read by hovering an icon or clicking the highlight. For reading a
document without notes in the way, while still seeing where they are.

## 6. Rendering

- The column is outside the article, so it can't change the text that
  highlights anchor to (`textModel.ts`), and needs no `data-marks-skip`
  tricks.
- Cards are positioned from the highlights' live ranges, as the margin
  icons are (`MarksLayer`), and laid out again on a resize, a layout change
  of the article (a `ResizeObserver`), a mark change, or a reading-width or
  font-size change.
- Measuring is two passes: render the cards, read their heights, then
  place them. Heights change when a card is selected; only the cards under
  it move.
- Hundreds of cards are a few hundred elements: fine without virtualising.
  Measure with the inline-notes benchmark documents before deciding.
- **Printing and export** follow the mode, as they do today: **Inline**
  and **Beside** print the notes inline (a page has no room for the
  column); **Icons** prints the document without notes, as **In margin**
  does now. So printing without notes is choosing **Icons** first.
- **Switching** keeps the passage at the top of the view in place, as
  switching to inline does.
- **The live demo** at phone width has no room for the column: **Beside**
  shows inline there.

## 7. UI

- **Notes: Inline | Beside | Icons** in the display options menu.
- **View → Notes** on desktop, a submenu with the three modes. `⌥⌘N` /
  `Ctrl+Alt+N` goes to the next mode, in that order.
- `scripts/media/` finds the menu by its labels: the recording's
  **In margin** becomes **Icons**.
- The user docs' page on notes, and the README's line on inline notes,
  change with it.

## Phases

1. Inline shows the latest message (§1). Small, and useful on its own.
   Done: `latestMessage` (threads.ts), shown by `inlineNotes.ts`.
2. The three modes and the stored value; **Beside** shows inline until 3
   ships, so the menu doesn't change twice.
   Done: `NOTE_PLACES` and `nextNotePlace` (readerPrefs.ts), the menu's
   hint, **View → Notes** on desktop.
3. The column: cards, collisions, hover linking, the width rules and the
   fallback (§2, §4).
   Done: `NotesColumn` (cards), placed by
   `MarksLayer` (`layoutNotes` in `frontend/src/notesLayout.ts` since crowded
   notes collapse); the
   room and the fallback in `MarkdownViewer`. Clicking a card opens the
   popover until phase 4.
4. Selecting a card: the full thread and the reply field in place of the
   popover (§3).
   Done: the popover's own markup, put in the selected card
   (`popoverInCard` in `MarksLayer`); cards stack again as it grows.
