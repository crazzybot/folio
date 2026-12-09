# The document bar

Status: implemented (2026-12-01).
Builds on [document-toolbar.md](document-toolbar.md) (the buttons, their
order and folding) and on the pinned summary of the document's header
(`DocumentHeader.tsx`).

The title bar held everything: the window's navigation, the document's path,
and the eleven buttons of the document toolbar. With the agent panel on the
right, its header lines up with the title bar and reads as more of the same
strip. The path, which takes what the buttons leave, was cut to
`… › design ›` well before the window was narrow.

Two kinds of control shared the row:

- The window's: the document list, Back and Forward, **Recent**, and the
  path of the open document.
- The document's: **Bookmark**, **Note on this document**, **Open in
  editor**, **Outline**, **Notes ▾**, **Aa**, **⋯** and **Send**.

And a second row already appeared once the document was scrolled: the
summary of its header (status, tasks, the note on it, what changed, notes
not found), pinned to the top of the view.

## Decisions

| Question | Decision |
|---|---|
| The title bar | The window's controls and the path only: the document list, Back, Forward, **Recent**, the path (§1) |
| The document's buttons | A bar of their own under the title bar, over the document: the **document bar**. Same buttons, same order, same groups (§1) |
| The pinned summary | Moves into the document bar, left of the buttons, while the header is scrolled past. No second strip over the text (§2) |
| The details | The chevron before the summary opens the whole header in a sheet under the bar, over the text. The bar doesn't move (§3) |
| Where the bar spans | The document's column: not over a pinned outline, which goes from the title bar down (§1). The outline is otherwise a drop-down from the bar ([outline-dropdown.md](outline-dropdown.md)) |
| A narrow window | The buttons fold into **⋯** as before, now to leave the summary its room rather than the path (§4) |
| The agent panel's header | Icon buttons for **Copy**, **Restart** and **Hide** (§5) |

## 1. Two rows

```
[⇤] ← → 🕘  relay › docs › design › send-message.md                              ← title bar (35 px)
                                    🔖 📝 ✎ │ ☰ ▤▾ │ Aa ⋯  [➤ Send 3]   ← document bar (32 px), at the top
▾ ● In review · 3/7 · 📝 · Changed: Decisions  🔖 📝 ✎ │ ☰ ▤▾ │ Aa ⋯  [➤ Send 3]   ← scrolled past the header
```

The title bar keeps its height, its drag area and its inset for the macOS
window buttons. The path has the rest of the row; it still shortens to the
file name when the window is narrow (`Breadcrumb.tsx`).

The document bar is part of the document's column (`MarkdownViewer`),
above the find bar and the text. The outline, when pinned beside the text,
runs from the title bar down, as the document list does; otherwise it's a
drop-down from the bar ([outline-dropdown.md](outline-dropdown.md)). The buttons keep
their size, styles and labels, so `scripts/media/` finds them as before.

With no document open, the bar shows its buttons, disabled where they
need a document, as the title bar did.

The bar costs 32 px of height at the top of a document. Scrolled, it costs
nothing more than before: it is the row the pinned summary took.

## 2. The summary

At the top of a document the left of the bar is empty: the header itself
is in view, under it. Once the header is scrolled past, its summary shows
there, as it was pinned before: the status (opens the note on the
document), the task count, the note's icon, "Changed: …", and "N notes not
found". A spec-kit feature's or OpenSpec change's document starts the
line with the unit's name, which opens the details
([framework-presets.md](framework-presets.md) §2). When the document has
nothing more to show than that line, the line is the header's own
properties strip, as before.

The summary is left-aligned in the bar, not with the text's column: the
buttons are on the right of the same row, and the column would put the
two in each other's way on all but wide windows. It shortens before the
buttons fold ("Changed: …" first, never past "Changed…").

Since the bar is no longer over the text, the text no longer needs the
scroll padding that kept a heading out from under the pinned bar.

## 3. The details

The chevron (▾) at the bar's left edge, before the summary, opens the
details: the document's whole header, as at the top of the document.

```
[⇤] ← → 🕘  relay › docs › design › send-message.md
▴ Document details                             🔖 📝 ✎ │ ☰ ▤▾ │ Aa ⋯  [➤ Send 3]
┌─────────────────────────────────────────────────────────────────────────┐
│        ● In review · 2026-11-30 · Ann, Bo · #plan · 3 more properties    │
│        📝 Your note on the document …                                    │
│        ┌ Changed since you read it: Decisions, Phases ──────────────┐    │
│        ┌ 2 notes not found in the text ─────────────────────────────┐    │
└─────────────────────────────────────────────────────────────────────────┘
                                  the text, under the sheet's shadow
```

- The sheet hangs from the bar's bottom edge, the column's full width,
  over the text. Its content is in the text's column, as in the header,
  and makes room for the notes column as the text does.
- While it's open, the bar's left says **Document details** with the
  chevron up: the sheet shows all the summary did, so the line would only
  repeat it. The buttons on the right don't move.
- It closes with the chevron, Escape, scrolling back to the header, or
  opening a task or a changed section from it, as before.

## 4. A narrow window

The buttons fold into **⋯** in the same order (**Bookmark**, **Note on
this document**, **Open in editor**, **Outline**, then **Send**'s label),
by the room left in the bar rather than in the title bar. The fewest fold
that leave the summary 160 px, about a status and a task count, and they
unfold with 8 px to spare. The room is kept at the top of the document
too, where the summary is empty, so the buttons don't fold and unfold as
the document scrolls.

## 5. The agent panel's header

On the right, the panel's header lines up with the title bar. Its text
buttons (**Copy**, **Restart**, **Hide**) made it read as more of the
title bar's controls. They become icon buttons with tooltips, as the
move button is, and the review loop's command keeps its label. Their
`aria-label`s don't change.

- **Copy**: two sheets; a tick for two seconds once copied.
- **Restart**: a circular arrow.
- **Hide**: a chevron toward the edge the panel is docked at (down at the
  bottom, right on the right).

The panel already has an edge of its own: its header is on the surface
colour, and on the right a border separates it from the documents. With
the text buttons gone, that's enough.

## Phases

1. The title bar and the document bar (§1–4).
2. The agent panel's header (§5).

Each updates the CHANGELOG and the user docs (`docs-site/`). The site's
screenshots and demo video are re-recorded once both are in.
