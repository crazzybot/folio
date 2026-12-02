# The document toolbar

Status: implemented (2026-11-30).
Builds on [sending-notes.md](sending-notes.md) (the Send dialog) and
[notes-column.md](notes-column.md) (the notes modes).
The toolbar has since moved out of the title bar into a row of its own:
[document-bar.md](document-bar.md).

The toolbar above the document has seven icon buttons, all alike:
**Bookmark**, **Note on this document**, **Send review notes**, **Open in
editor**, **Outline**, **Display options** and **Print**.

- Sending review notes is the main thing a review ends with, and it looks
  like the rest. Its icon is a clipboard, from when the action was Copy.
- The outline has a button of its own, but the notes mode, which changes
  the layout as much, is in the **Display options** menu.
- That menu has grown to 17 rows in five sections. Its icon, a half-filled
  circle, reads as "theme", so the rest of it goes unfound.
- The buttons follow no order: what you do to the document (bookmark,
  note, send, print) is mixed with how you view it (outline, display).

## Decisions

| Question | Decision |
|---|---|
| The order | Document marks, then layout, then display, then Send: **Bookmark**, **Note on this document**, **Open in editor** · **Outline**, **Notes ▾** · **Aa**, **⋯** · **Send** (§1) |
| Send | A labelled button at the right end, the only filled one, with the number of notes not sent yet (§2) |
| What Send does | Always opens the Send dialog. No split button or menu (§2) |
| The notes mode | A toolbar button whose icon is the current mode, opening a three-item menu (§3) |
| The display menu | **Aa**, four sections of one row each. A choice applies and closes the menu, as today (§4) |
| Font size | Four buttons in a row: Small, Medium, Large, Extra large. No new shortcuts: ⌘+ / ⌘− stay the window's zoom (§4) |
| Print | Moves to **⋯** (§5) |
| A narrow window | Send drops its label; the left group folds into **⋯** (§5) |

## 1. Groups

```
relay › docs › adr › 0007-retry-policy.md   🔖 📝 ✎ │ ☰ ▤▾ │ Aa ⋯   [➤ Send 3]
                                            document  layout  display  primary
```

A thin divider separates the groups. The buttons keep their size (26 px)
and their hover, pressed and on styles.

## 2. Send

A button with a paper-plane icon and the word **Send**, at the right end,
8 px from the buttons before it. Its states:

| State | Look |
|---|---|
| Notes not sent yet | Filled with the accent colour, white text, and a count pill: `➤ Send 3` |
| Nothing new to send | Outlined, muted text, no count. Still opens the dialog, to see what was sent |
| No notes on the document | Disabled, outlined, as the icon is today |

The count is the number of notes the dialog selects by default (the unsent
ones). "No notes" is today's `canCopyReview` being false.

Clicking it opens the Send dialog, as the icon does today. The dialog
already focuses its primary button (**Send** with an agent waiting, else
**Copy**), so sending is a click and Return. A split button with Send,
Copy and "choose notes" was considered and dropped: it repeats what the
dialog does, and the dialog shows what goes where before it goes.
⇧⌘C / Ctrl+Shift+C still copies the unsent notes without the dialog.

The `aria-label` keeps starting with "Send review notes"
(`scripts/media/record.mjs` finds the button by it): "Send review notes: 3
not sent yet", "Send review notes: nothing new to send". The paper plane
replaces the clipboard on the Marks view's send buttons too.

## 3. The notes mode

A button right of **Outline**: the current mode's icon and a small ▾. It
opens a menu like the display menu:

- **Inline**: under the passage, in the text.
- **Beside**: in a column; inline on narrow windows.
- **Icons**: a marker in the margin; open it to read.

Each item has the mode's icon, its name and a one-line hint, and a check
on the current one. Picking one applies it and closes the menu. The three
icons:

- Inline: a page with a box between its lines.
- Beside: a page and, right of it, a column of short lines.
- Icons: a page with dots in its right margin.

The button's label names the mode: "Notes: beside the text". The
**Notes** section leaves the display menu.

A segmented control with the three icons in the toolbar was considered:
every mode one click away, but three slots wide, the icons hard to tell
apart without their tooltips, and the first thing to go on a narrow
window.

## 4. The display menu

The button becomes **Aa** (the text, 13 px semibold), labelled "Display
options" as today. The menu keeps its four other sections, each now one
row of buttons:

- **Appearance**: System, Light, Dark.
- **Style**: Default, Book, Compact. Book is set in the book style's
  font.
- **Reading width**: Narrow, Medium, Wide, Full.
- **Font size**: four buttons, each an "A" at its size, labelled Small,
  Medium, Large, Extra large.

It stays a menu: picking a value applies it and closes the menu; a click
outside or Escape closes it too. Arrow keys move within a row and
between rows. Changing two settings means opening it twice, which is rare
and matches today.

The font size has no shortcuts. ⌘+ / ⌘− and ⌘0 are the window's zoom
(the **View** menu), which scales the whole interface, and they stay
that.

## 5. **⋯** and narrow windows

**⋯** (More actions) holds **Print…** (⌘P) on a wide window. The desktop
app also has it in the **File** menu; the demo has no File menu, so the
item stays.

As the window narrows, the left group folds into **⋯**, in this order:
**Bookmark**, **Note on this document**, **Open in editor**, then
**Outline**. Each keeps its icon, its label as a menu item ("Bookmark
document", "Show outline") and its shortcut. **Notes ▾**, **Aa** and
**Send** stay in the toolbar; Send drops its label to the icon and
count. The breadcrumb shortens to the file name before anything folds.

Folding follows the room the path has left, not fixed breakpoints, since
the sidebar and the outline change what's left: the fewest buttons fold
that leave the path 120 px, about a file name, and they unfold with 8 px
to spare, so a window at the edge doesn't flicker. **Send**'s label folds
last. The note's editor opens under **⋯** while its button is folded.

## 6. Accessibility

- **Send**'s count is in its label, not only the pill.
- **Notes ▾** and **Aa** are `aria-haspopup="menu"` with `aria-expanded`;
  their items are `menuitemradio` in labelled groups.
- The filled Send button keeps 4.5:1 for its text in both themes (white on
  `--color-accent`).

## Phases

1. Send: the labelled button, its states and the count; Print to **⋯**.
2. The notes mode in the toolbar; the **Notes** section out of the display
   menu.
3. The display menu: **Aa**, rows of buttons, font sizes.
4. Folding into **⋯** on narrow windows.

Each phase updates the user docs (`docs-site/`) and the CHANGELOG, and the
site's screenshots and demo video are re-recorded once the toolbar
settles.
