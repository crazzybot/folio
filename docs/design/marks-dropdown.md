# The document's marks and the bookmarks, one click away

Status: accepted: nothing built yet.
Builds on [outline-dropdown.md](outline-dropdown.md) (the drop-down and
its keyboard), [marks.md](marks.md) §4 (the Marks view and its filter),
[agent-notes.md](agent-notes.md) (notes that need the user) and
[recent-documents.md](recent-documents.md) (a menu of places to go).

Two everyday moves take more steps than they should.

**The agent's notes in the open document.** The document list shows
that a document has new replies or questions. The reader opens it, then
scrolls through it to find them. The status bar's "2 replies" opens the
next one, but only one at a time, with no list of what's there. The
other way is the Marks view: switch the sidebar to **Marks**, find the
document, unfold it, and maybe filter to the notes that need the user.
That works, but it takes four steps and hides the document list while
the reader is reviewing.

**Bookmarks.** **Bookmark** (`⌘D` / `Ctrl+D`) and the heading bookmarks
are easy to set, and hard to get back to. To see them, the reader
switches to **Marks**, opens the filter menu and picks **Bookmarks**.
Then they switch back to **Documents** to carry on. A bookmark should
work like a browser's, one click to the list.

The outline already solved this kind of problem: a list to jump from,
under a button, that closes once you've picked something. This proposes
the same drop-down for the open document's marks, and a bookmarks menu
for the whole workspace.

## Decisions

| Question | Proposal |
|---|---|
| Where the document's marks go | A **Marks** drop-down under its own button in the document bar, beside **Outline** (§1). Decided 2026-12-08: a button of its own can show the count; a tab in the outline or rows under its headings would hide it |
| What it lists | The open document's notes, highlights and heading bookmarks, in text order, under their section headings (§1) |
| Notes that need the reader | First, in a **Needs you** group above the rest (the Marks view's **Needs your attention**), with the count on the button (§2) |
| Filtering | None: no chips and no text filter. **Needs you** comes first, and the list is one document's (§2). Decided 2026-12-08 |
| Picking one | Scrolls to the mark and opens its thread, as the status bar's reply link does, and closes the drop-down (§3) |
| The keyboard | `⇧⌘M` / `Ctrl+Shift+M` for the marks, `⇧⌘B` / `Ctrl+Shift+B` for the bookmarks; arrows, Enter; the same as the outline. The live demo has the buttons only (§3, §4). Decided 2026-12-08 |
| Pinning | None: the Marks view is the docked list (§3). Decided 2026-12-08 |
| The bookmarks | A **Bookmarks** menu from a button beside **Recent** in the title bar, for the whole workspace (§4). Decided 2026-12-08: not a section of Recent, and not a chip in the Marks view, which would still mean switching the sidebar |
| The Marks view | Stays as it is: the review of the whole workspace, with its filters (§5) |

## 1. The marks drop-down

```
[⇤] ← → 🕘 🔖  relay › docs › adr › 0007-retry-policy.md
                     🔖 📝 ✎ │ ☰ ◉2▾ ▤▾ │ Aa ⋯  [➤ Send 3]
                          ┌──────────────────────────────────┐
                          │ MARKS                            │
                          │ NEEDS YOU                        │
                          │ ? Retry budget                   │
                          │   "Should the budget reset…"     │
                          │ ↩ Backoff                        │
                          │   Changed it to jitter, ok?      │
                          │ ──────────────────────────────── │
                          │ Context                          │
                          │   ▌"the client retries forever"  │
                          │     ✎ Is this still true?        │
                          │ 🔖 Decision                       │
                          │ Consequences                     │
                          │   ▌"a 30 s ceiling"              │
                          └──────────────────────────────────┘
```

- A button right of **Outline**: a marks icon (a highlighter stroke)
  and, when notes need the reader, their count, in the colour the
  document list uses for them. With no marks on the document it's
  disabled and says why: "No marks in this document."
- The drop-down is the outline's: same width (320 px), same place under
  its button, same height rule (up to 70% of the view, scrolling past
  it), same closing (Escape, a click outside it, the button).
- Rows are grouped under the heading of the section they're in, in text
  order, as the Marks view lists them under a document. A section with
  no marks isn't listed. A row is the mark's icon (its state, as the
  notes column shows it: a question, a new reply, a note, a highlight),
  the first line of its quote, and the first line of the last message in
  its thread, cut to one line each.
- Heading bookmarks are rows too, under their own heading. The
  document's own bookmark isn't: it's the **Bookmark** button, which is
  already pressed.
- Resolved notes are left out, as the counts leave them out. The Marks
  view still has them.

## 2. Notes that need the reader

The reason to open the drop-down is usually the agent's notes, so
they come first:

- **Needs you** is the Marks view's **Needs your attention** filter
  ([agent-notes.md](agent-notes.md)) for this document: every note the
  agent spoke last on (`answeredBy`), whether or not the reader has seen
  it, until they reply or resolve it. They're listed above the sections,
  in text order, and again in their section below. When there are none,
  the group isn't shown.
- The button's count is that group's size, so the document bar shows
  how many notes are waiting without being opened. The document list's
  pill counts open questions only, so the two can differ: a reply that
  says what changed needs the reader to check it, but asks nothing.
- No filters (decided 2026-12-08). Chips for **Needs you** or notes
  only were considered: with **Needs you** already first, they'd only
  add to the header. The list is one document's marks, short enough to
  read, and a text filter would clash with the arrow keys as it would
  in the outline (outline-dropdown.md §3). The Marks view keeps its
  filter menu for the whole workspace.

## 3. Using it

- Clicking a row closes the drop-down, scrolls the mark into view and
  opens its thread, the highlight's popover, or the note in the notes
  column with **Beside**. It's what the status bar's reply link does
  today (`App.tsx`, "Agents' new replies"), for any mark. Opening a
  reply marks it seen, as there.
- A heading bookmark's row scrolls to the heading, as the outline does.
- `⇧⌘M` / `Ctrl+Shift+M` opens it with the first row selected (the first
  of **Needs you** when there are any). Up and Down move, Home and End go
  to the ends, Enter opens, and the shortcut again closes it. In the
  desktop app it's also **View → Marks in This Document**. The browser
  keeps `Ctrl+Shift+M` for its profile menu, so the live demo has the
  button only, as it does for Recent (decided 2026-12-08).
- No pin. A reader who wants the marks docked beside the text has the
  Marks view, and a second column would compete with **Beside** for the
  room the outline drop-down just gave back (decided 2026-12-08).
- On a narrow window it folds into **⋯** after **Outline**
  (document-toolbar.md §5), and opens under **⋯** as the outline does.

## 4. Bookmarks

```
[⇤] ← → 🕘 🔖  relay › docs › adr › 0007-retry-policy.md
          ┌────────────────────────────────────┐
          │ BOOKMARKS                          │
          │ 🔖 Setup guide          docs/guides │
          │      Install                       │
          │      Troubleshooting               │
          │ 🔖 Retry policy           docs/adr  │
          │    Release process        docs     │
          │      Changelog                     │
          └────────────────────────────────────┘
```

- A bookmark button beside **Recent** (🕘) in the title bar. Both are
  places to go, not things to do to the open document, so they sit
  together, left of the path. The **Bookmark** button in the document bar
  stays the way to set one.
- The menu lists every bookmark in the workspace (or the focused
  folder, as the list does): bookmarked documents by title and folder,
  with their bookmarked headings indented under them, in document tree
  order, as the Marks view groups them. A document with only heading
  bookmarks is a plain row, without the 🔖.
- Clicking a document opens it at the top; clicking a heading opens it
  there. ✕ on a row removes the bookmark (←/→ to reach it), as Recent
  removes an entry.
- With none, the menu says how to make one: "No bookmarks yet. Press
  ⌘D to bookmark a document, or the 🔖 by a heading."
- The keyboard: `⇧⌘B` / `Ctrl+Shift+B`, free in Folio, and **Go →
  Bookmarks…** in the desktop app, next to **Recent Documents…**. The
  browser keeps `Ctrl+Shift+B` for its bookmarks bar, so the live demo
  has the button only.

## 5. What stays

- **The Marks view** is still the review of the whole workspace: every
  document's marks, the filter menu, missing documents, sending. The
  drop-down is a quick way to the open document's marks, not a
  replacement.
- **The outline** keeps its bookmark icons and highlight counts per
  section: they show where the marks are while reading the outline.
- **The status bar's reply link** stays: it goes to the next reply
  anywhere in the workspace, the drop-down only covers this document.

## 6. What else changes

- **The document bar** gets one more button in its layout group; the
  folding order (document-toolbar.md §5) adds **Marks** after
  **Outline**.
- **The title bar** gets the bookmarks button. On a narrow window the
  path shortens first, as now.
- **The media scripts** find the document bar's buttons by `aria-label`
  (`scripts/media/*.mjs`): the new buttons get labels of their own, and
  none of the existing ones change.
- **The user docs**: reading (the document bar, the bookmarks menu),
  marking-up (finding your notes), review-loop (the notes that need
  you), and the shortcuts page.

## Phases

1. The marks drop-down, its button and count, the shortcut and the menu
   item (§1 to §3).
2. The bookmarks menu (§4).

Each updates the CHANGELOG and the user docs.
