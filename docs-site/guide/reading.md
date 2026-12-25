# Reading a folder of docs

## The document list

Documents are grouped by folder; the toggle in the sidebar header switches
grouping on and off. Numbered documents such as `0015-hmac.md` show their
number before the title. Well-known documents (`README.md`, `AGENTS.md`,
`CLAUDE.md`, `CHANGELOG.md` and the like, or any name in capitals such as
`SPEC.md`) show their name before the title, so an `AGENTS.md` and a
`CLAUDE.md` with the same title are told apart. A title that only repeats the
name, such as `# Changelog`, is shown alone. Hover a document to see its full
title, location, status, tags and marks.

**Sort documents**, beside the grouping toggle, orders the documents by
**Title**, **Modified** (the file changed last first), **File name** (the
default) or **Status** (draft, proposed, accepted and on through the
lifecycle). Folders stay in name order, and a spec-kit feature or an
OpenSpec change keeps its files in their usual order. Search results are
ordered by how well they match. Folio remembers your choice.

In the desktop app, right-click a document to open it in your editor (the
menu names it, such as **Open in Visual Studio Code**) or **Reveal in
Finder** (**Show in Folder** on Windows and Linux). A folder's menu has
**Reveal in Finder** too, and **Open Folder as Workspace**.

**Back** and **Forward** (`⌘[` / `⌘]`, `Alt+Left` / `Alt+Right`) return to
where you were in the document, however you left it: the document list, a
link, a mark or a search result. The place is kept by its text, so notes
shown inline, a narrower window or the document changing above it don't
lose it. Opening a document from the list or a link starts at its top, or
at the section the link points to.

**Bookmarks**, beside **Recent**, lists every bookmark in the workspace (or
the focused folder): bookmarked documents by title and folder, with their
bookmarked headings under them. Click one to open the document at the top,
or at the heading. **✕** removes a bookmark. In the desktop app it's also
`⇧⌘B` / `Ctrl+Shift+B` (**Go → Bookmarks…**).

To go back to a document you read earlier, open **Recent**: the clock
beside **Back** and **Forward**, or `⌃Tab` / `Ctrl+Tab` (**Go → Recent
Documents…**). It lists the last 15 documents you read, newest first, with
each one's status icon, folder and file name, the section you were in and when you last
read it, and opens each one where you left it. A document
joins the list once it has been on screen for 3 seconds, as it does to count
as read, so documents you only clicked through stay out. A dot means it
changed since you read it. Press `⌃Tab` again to move down the list, and
`Enter` to open; **✕** removes a document from the list. The list is kept for
each workspace, and Folio reopens the last document where you were.

The title bar holds the window's controls and the open document's path.
The document's own buttons are in the **document bar** under it:
**Bookmark**, **Note on this document**, **Open in editor**, **Outline**,
**Marks**, the notes mode, **Aa**, **⋯** and **Send**. Once you scroll down, the
document's status and tasks show on the bar's left.

## The project's files

**Files**, beside **Documents** in the sidebar, shows the workspace's
folders and files as they are on disk, so you can see the project a
document describes. A document opens as it does from **Documents**, and a folder you
open or close in one list is open or closed in the other. Other files open
to read, and Folio never changes them:

- **Code and text** with line numbers and colours. `⌘F` / `Ctrl+F` finds
  text in the file. Text over 1 MB isn't shown.
- **Images** as pictures.
- **Other files**, such as PDFs, show their size, with **Open in default
  app** for kinds that are safe to open.

In the desktop app, **Open in** your editor opens the file there;
**Copy Path** copies where it is.

Type in **Find a file…** to find files by name or folder: `core scan` finds
`packages/core/src/scanner.ts`.

Files git ignores are dimmed. [Skipped folders](../reference/settings#skipped-folders),
caches and temporary files are left out, and so are build folders such as
`dist` when git ignores them. A file that may hold passwords or keys, such
as `.env`, shows its content only when you click **Show**.

## The outline

**Outline** in the document bar (`⇧⌘O` / `Ctrl+Shift+O`, or **View →
Outline** in the desktop app) opens the document's headings in a drop-down
over the text. The section you're reading is highlighted, with its tasks,
bookmark and highlights counted beside each heading. Click a heading to go
there, or move with `↑` `↓` `Home` `End` and press `Enter`. `Esc` or a
click elsewhere closes it; scrolling the text doesn't.

The path in the title bar ends with the section you're reading:
`development.md › Checks`. Click it to open the outline.

To keep the outline in view, click the pin in its header: it becomes a
column on the right, and stays pinned for every document. **Outline** then
unpins it. The notes column comes first: when the window has no room for
both, the outline is shown as the drop-down until there is. Under 960px
the outline is always a drop-down.

## The document's marks

**Marks** in the document bar, beside **Outline**, lists the open
document's notes, highlights and bookmarked headings in a drop-down, under
the heading of the section each is in. A blue bar marks the notes the
agent wrote last on, which wait on you, and their number shows on the
button. Click one to go there with its conversation open, or move with `↑` `↓` `Home`
`End` and press `Enter`. In the desktop app it's also `⇧⌘M` /
`Ctrl+Shift+M` (**View → Marks in This Document**). Resolved notes aren't
listed; the **Marks** view still has them.

## Statuses and tags

Folio reads a document's status from front matter `status:`, or a `Status:`
line or `## Status` section at its start. The status replaces the document's
icon in the list. Folio knows these statuses, in this order:

| Status | Means | Also read as |
|---|---|---|
| `draft` | Still being written | `wip` |
| `proposed` | Ready, waiting for a decision | `review`, `open`, `pending` |
| `accepted` | Decided, no work done yet | `approved`, `agreed` |
| `in-progress` | Some of the work done | `implementing`, `partial`, `in progress` |
| `implemented` | All of the work done | `done`, `complete`, `completed`, `final`, `shipped` |
| `deferred` | Put off for now | `on hold`, `postponed`, `paused` |
| `rejected` | Turned down or withdrawn | `declined`, `withdrawn` |
| `deprecated` | No longer applies | `obsolete` |
| `superseded` | Replaced by another document | `replaced` |

The status is the first word; anything after it is shown as written:

```markdown
Status: in-progress: phases 1 and 2 of 4.
Status: superseded by [ADR-0005](0005-kafka.md).
```

Other statuses are shown with an empty circle. Rejected, deprecated and
superseded documents are dimmed.

The funnel button in the sidebar header filters the list by status and tags.
The filters are remembered for each workspace.

## Front matter

The line above the document shows its status, date, decision makers and
tags. The rest of its front matter is a click away: **4 more properties** at
the end of that line opens a table of every field, in the order they're
written. A document whose front matter has none of those fields shows just
**3 properties**.

- **Table** shows each field and its value. Lists are shown as items, and
  values Folio can't read as text (a nested map, a multi-line string) are
  shown as written. A web address is a link.
- **YAML** shows the front matter exactly as it is in the file.

The values can be selected and copied. Folio remembers whether the
properties are open, and which view, for every document. In a document with
a status or tasks, they show in the document bar as you scroll down. When
the header has more than fits on the line, the arrow at the bar's left opens
the whole header under it.

## Task lists

A document with task lists (`- [ ]` and `- [x]`) shows how many are done
beside its status: a ring and **3 of 8 tasks**. Click it for a list of the
tasks, each with its checkbox and first words, under its section's heading;
choose one to go to it. The list opens on the first open task, so `Return`
takes you to where the work is. With every task done, the count turns green, and the list ends with **This Round…** ([This round](#this-round)). The hover card in
the document list says the same, and the outline shows each section's count
at the end of its heading: **Phase 2 · 3 of 5**, its subsections' tasks
included.

The count updates as the file changes, so you can watch an agent work down a
plan. Folio only counts the tasks: the checkboxes can't be ticked in Folio,
and it doesn't change the document's status when they're all done.

<!-- TODO: front matter example, and how "Superseded by" links work -->

## New and changed documents

Folio watches the folder while it's open: save a document in your editor,
or let the agent save it, and Folio shows the change in place, keeping your
scroll position. New, renamed and deleted files show up in the list right
away. Folio remembers the folder, and **File → Open Recent** lists the
last 10.

Folio remembers which version of each document you last read. A dot after a
document's title means it changed since you read it; a ring means it's new.
Collapsed folders show how many unread documents they hold, and the
**Documents** tab shows the total. Hover a document to see since when:
"Changed since you read it on 3 Nov", or "New since you last looked". **Unread** in the filter menu
lists only those documents.

A document counts as read once it has been on screen for 3 seconds, with the
window in front. The first time you open a workspace, everything in it
counts as read, so the list doesn't start out all new. A version you've read
before counts as read when it comes back, so switching git branches doesn't
mark documents unread.

A changed document opens with a card above it, under its status: since
when, how the status changed if it did ("Status: proposed → accepted"),
how many sections changed, and which ones, each a link to its
section. Added sections are marked "(new)", and removed ones are struck
through. It stays until you open another document, even once the document
counts as read. **Mark as Read** is there while it's unread; ✕ closes it.

Once you scroll past the header, a summary line shows in the document bar,
left of its buttons: the status, the task count, an icon if you left a note on the
document, the sections that changed, and how many of your notes aren't found
in the text any more. Click the status or the note icon to open your note on
the document. When the header has more to show, such as tags, people or
changed sections, click the arrow at the bar's left to see the whole header
under the bar; click it again or press `Esc` to close it. When it has nothing more,
the line is the header's own and has no arrow.

In the desktop app, right-click a document for **Mark as Read** or **Mark as
Unread** (back to the version you read before), or a folder for **Mark All
as Read**. Folio keeps the versions you read in `~/.folio`, compressed, to
compare with.

## Git branches

In the desktop app, when the workspace is in a git repository, the status
bar shows the open document's branch, and the branch it's compared with:
`feature/x → main`. When the workspace holds several repositories, it starts
with the repository's name (`api · feature/x → main`), since the open
document may not be in the repository the list shows.

Click the branch for the repository's worktrees (choose one to open it as
the workspace), **Copy Branch Name**, and **Compare With**, the branch yours
is compared with. Folio picks `origin`'s default branch, else `main` or
`master`; choose another there, and Folio remembers it for the repository.
For a repository inside the workspace, right-click its folder for **Compare
With** too.

Documents changed on your branch show a letter after their title: **A** for
added, **M** for modified. The letter is in italics when the document has
changes that aren't committed yet. Hover a document to see what changed it
("Modified on feature/x since main"), the last commit that touched it, and
"with Claude" when Claude co-wrote it. A folder's hover card names its
branch and what it's compared with.

In a workspace of several repositories, a folder that holds one shows a
branch icon when that repository isn't on its base branch, and a worktree
icon when it's a linked worktree.

The filter menu lists only the changed documents. When the list shows one
repository, the filter says what it compares with: **Changed since main**,
or **Uncommitted changes** on the base branch itself.

### This round

Click the branch and choose **This Round…** to see what isn't committed
yet, before you commit it. Once every task in a document is done, its task
list ends with **This Round…** too: the tasks ticked since the last commit, the
documents changed, the questions you answered and the documents you
approved, and the code as counts only ("14 files changed, +420 −95").
Click a document to open it. **Open in Visual Studio Code** (your editor)
opens the repository, where you read the code itself.

**Commit this round** asks Claude Code to commit it, when it's in a review
loop on the workspace: Claude writes the message from the plan and your
decisions, and commits. Without an agent waiting, **Copy Request** puts
the same request on the clipboard, to paste into a session.

Folio watches the repository after **Commit this round**. When the
commit comes, the request shows "Committed abc123" in
[Messages](./review-loop.md#messages), even if the agent doesn't answer
there. Open **This Round…** again and the line above its buttons says
what happened, such as "Asked Claude Code to commit · Committed abc123".

Folio only reads git; it never changes anything in the repository. The
agent makes the commit.

## Focus on a folder

To read only part of a large workspace, click the focus button on a folder
row (it appears on hover), or a folder in the breadcrumb. The list, search,
the Marks view and document count narrow to that folder. Clear it with ✕ on the folder bar,
or Escape in the list.

## Search

- **Titles, filenames and headings:** type in the search box. A matching
  heading opens the document at that section.
- **Full text:** click the page icon in the search box (`⇧⌘F` /
  `Ctrl+Shift+F`). Matching lines appear under each document.
- **Within the open document:** `⌘F` / `Ctrl+F`.

## Colours in code

A colour written as inline code, such as `` `#0b1622` ``,
`` `rgb(11 22 34)` ``, `` `hsl(210 50% 40%)` ``, `` `oklch(0.7 0.15 200)` ``
or a CSS name like `` `rebeccapurple` ``, gets a small chip of that colour
before it. A palette table reads as colours at a glance.

Hover over the value, or move to it with `Tab`, to open its card:

- a large swatch, with a checkerboard behind it when the colour is
  see-through;
- the colour as **Hex**, **RGB**, **HSL** and **OKLCH**, each with
  **Copy**;
- its contrast ratio as text on the page, and behind the page's text, with
  the WCAG level it meets.

From the keyboard, `Enter` moves into the card and `Esc` closes it.

Only the whole code span counts: `` `#ffd27a is the accent` `` gets no
chip, nor does a colour in plain text or in a code block. Short numbers
like `` `#226` `` are left alone, as they're more often an issue than a
colour. The chips aren't part of the text: highlights, notes and Find see
the document as written.

To turn them off, set **Smart values** to **Off** in the **Aa** menu.

## Display options

The **Aa** menu in the document bar sets the appearance (System, Light, Dark), the
document style (Default, Book, Compact), reading width, font size and
**Smart values** (colour chips in code), each a row of buttons. Picking one
applies it and closes the menu.

On a narrow window, the document bar's bookmark, note, editor and outline
buttons move into its **⋯** menu, one by one, so the summary line keeps its
room.
**Send** keeps its place and shows the number of notes without its label.

The font size changes only the document. To scale the whole window, use
**View → Zoom In** and **Zoom Out** (`⌘+` / `Ctrl++` and `⌘−` / `Ctrl+-`)
in the desktop app.
