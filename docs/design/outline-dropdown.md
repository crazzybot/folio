# The outline as a drop-down

Status: implemented (2026-12-02).
Changes [notes-column.md](notes-column.md) §4 (the outline at the window's
right edge) and [document-bar.md](document-bar.md) §1 (the bar stops at
the outline). Builds on the outline (`Outline.tsx`) and its drawer on
narrow windows (`drawer.ts`).

The outline is a 220 px column at the window's right edge, shown by
default. The notes column (**Beside**, also the default) gets the room
the document list, the outline and the agent panel leave. On a window
too narrow for both, the outline stays and the notes go inline.

That's the wrong way round for a review. Notes are the work; the outline
is for getting around. A reader looks at it to jump to a section, then
goes back to the text, and the column keeps its 220 px the rest of the
time. Under 960 px it's already a drawer that opens over the text, and
nothing is missing there but the "you are here" mark: the column shows
the section being read at a glance.

This proposes the outline as a drop-down from its button, at every
width, which a pin docks as a column for the reader who wants it there,
and the section being read in the path.

## Decisions

| Question | Proposal |
|---|---|
| Where the outline goes | A drop-down under the **Outline** button, over the text and the notes column (§1) |
| Keeping it beside the text | A pin in the drop-down docks it as a column, as today. The **Outline** button unpins it; it opens as a drop-down again. No setting (§2) |
| A pinned outline without room for **Beside** | **Beside** wins: the outline is a drop-down until there's room, and stays pinned (§2) |
| When it closes | Picking a heading, Escape, a click outside it, or the button again (§1) |
| What it shows | The same entries as today: headings by level, the section being read, task counts, bookmarks, highlight counts (§1) |
| The keyboard | `⇧⌘O` / `Ctrl+Shift+O` opens it with the section being read selected; arrows move, Enter jumps (§3) |
| The section being read | In the title bar's path, after the file name: `design › send-message.md › Checks`. Clicking it opens the drop-down (§4) |
| A narrow window | The same drop-down, the bar's full width under 480 px. No pin. The drawer goes (§5) |
| The notes column's room | What the document list and the agent panel leave; a pinned outline docks only if it still fits (§6) |
| The document bar | Spans the document's whole column, up to a pinned outline, the window's right edge or the agent panel (§6) |
| The stored value | `folio.outline` becomes whether the outline is pinned. Shown today reads as pinned (§6) |

## 1. The drop-down

```
[⇤] ← → 🕘  relay › docs › development.md › Checks
                                   🔖 📝 ✎ │ ☰ ▤▾ │ Aa ⋯  [➤ Send 3]
                                   ┌─────────────────────────────┐
  the text …                       │ Developing Folio            │  cards …
                                   │   Running the app           │
                                   │   How it fits together      │
                                   │   Project structure         │
                                   │ ▌ Checks              2 of 5│
                                   │     Test fixtures       🔖  │
                                   │   Third-party licences    3 │
                                   └─────────────────────────────┘
```

- It hangs from the document bar's bottom edge, its left edge under the
  **Outline** button. Where that would run past the window, it's
  right-aligned with the bar instead.
- 320 px wide, a little more than the column was: it no longer takes
  room from anything, and long headings cut less. Its height fits the
  headings, up to 70% of the view; past that it scrolls, with the section
  being read centred, as the column does now.
- Each entry is today's: indented by level, the section being read
  marked, then its task count, bookmark and highlight count. "No headings
  in this document." when there are none.
- Picking a heading closes it and scrolls there. Escape, a click outside
  it, or the button closes it and leaves the view where it was. Scrolling
  the text with the drop-down open keeps it open, with the section being
  read following, as a reader checking where a section ends would want.
- The button is pressed while it's open, as the **Notes ▾** button is
  while its menu is.

## 2. Pinning

A pin button in the drop-down's header, right of "Outline", docks it:

```
┌─────────────────────────────┐
│ OUTLINE                   📌 │
│ Developing Folio            │
│   Running the app           │
```

- Pinned, the outline is the column it is today: 220 px at the window's
  right edge, from the title bar down, the section being read marked as
  the text scrolls. The pin isn't shown in the column: the **Outline**
  button, pressed while it's pinned, is how it goes.
- The **Outline** button (or `⇧⌘O`) on a pinned outline unpins it: the
  column goes, and the next press opens the drop-down.
- The pin is kept, across documents and restarts, in `folio.outline`:
  pinning is a choice about the window, not one document.
- The notes column takes its room before a pinned outline does: on a
  window too narrow for both with **Beside** chosen, the outline is shown
  as the drop-down, as under 960 px, and docks again once the window
  has room for both. The pin is kept; the drop-down's pin shows it
  pinned, and clicking it unpins. A line under the drop-down's heading
  says why it isn't a column: "Pinned: a column once there's room beside
  the notes. Widen the window, or hide the document list." Without it,
  the pin looked like it did nothing (decided 2026-12-02). Under 960 px
  the line reads "Pinned: a column on a wider window." With **Inline** or **Icons**, the
  pinned column has the room.

## 3. The keyboard

`⇧⌘O` / `Ctrl+Shift+O` opens the drop-down with the section being read
selected, as VS Code's "Go to Symbol" does; it's free in Folio. Up and
Down move the selection, Home and End go to the first and last heading,
Enter jumps and closes. Pressed again, the shortcut closes it, or unpins a pinned outline.

Typing doesn't filter the headings (decided 2026-12-02): the drop-down is
a list to move through, not a search field.

In the desktop app it's also **View → Outline**, next to **View → Notes**.

## 4. The section being read

The column's other job was showing where you are. The path in the title
bar does that now: after the file name, the heading of the section being
read, in the path's muted colour.

```
[⇤] ← → 🕘  relay › docs › development.md › Checks
```

- It's the deepest heading at or above the top of the view, as the
  outline highlights (`MarkdownViewer`'s "Effect 6"). At the top of the
  document, above the first heading, there's none.
- Clicking it opens the drop-down, as the button does.
- A narrow path shortens the folders first, as now, then the heading
  (ellipsis, never under 80 px), then drops it; the file name stays last
  to go.
- The path is the window's, and the section is the document's; VS Code's
  breadcrumbs put them in one row the same way, and it's the row with
  room. The document bar was considered (decided 2026-12-02): once the
  document is scrolled, its left holds the header's summary (status,
  tasks, the note, "Changed: …"), and a heading beside it would fold the
  buttons on medium windows or cut the summary short.

The path shows the section whether or not the outline is pinned: the
column marks it too, but the path is where it's always found.

Tracking the section now runs whenever a document is open, not only while
the outline is shown: one `requestAnimationFrame` per scroll, as it is
with the column shown today.

## 5. A narrow window

The drop-down is the same under 960 px; the drawer that slid in from the
right goes (`OUTLINE_DRAWER_WIDTH`, the outline's half of `drawer.ts`).
Under 480 px (the live demo on a phone) it spans the document bar's full
width, so headings aren't cut to a few letters.

There's no pin under 960 px: there's no room for the column. A pinned
outline shows as the drop-down there, and is a column again once the
window is wide enough.

When **Outline** has folded into **⋯** (document-bar.md §4), the menu item
opens the drop-down under **⋯**.

## 6. What else changes

- **The notes column** gets the room the document list and the agent
  panel leave; a pinned outline gets what's left after it. That's 220 px
  more than today, so **Beside** stays beside on windows about 220 px
  narrower. notes-column.md §4 is updated: the outline is at the window's
  right edge only when pinned.
- **The document bar** spans the document's column, up to a pinned
  outline, the window's right edge or the agent panel docked there.
  document-bar.md §1 is updated.
- **`folio.outline`**, whether the column was shown, now says whether the
  outline is pinned, and a reader with no saved choice starts unpinned
  (decided 2026-12-02). The column was shown by default and the default
  wasn't saved, so most readers get the drop-down; only one who turned
  the column off and on again keeps it, as pinned. Nothing to migrate.
- **Settings** (`docs-site/reference/settings.md`): the outline's entry
  says it's kept pinned or not.
- **The media scripts** set `folio.outline` to `true`, so they record a
  pinned outline, as now. Whether the site should show the drop-down
  instead is for the next re-recording.
- **The user docs**: getting-started (the outline on the right, its
  drawer), reading (the document bar, the shortcut), marking-up ("Hiding
  the outline … makes room"), new-to-a-project, and the shortcuts page.

## Phases

1. The drop-down, the pin, the shortcut and the menu item; the drawer
   goes; the notes column and the document bar take the room (§1–3,
   §5, §6).
2. The section being read in the path (§4).

Each updates the CHANGELOG and the user docs. The site's media are
re-recorded once both are in.
