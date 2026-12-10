# The first run

Status: implemented: phases 1, 2 and 4; phase 3 deferred.

Folio opened with the system's folder dialog and nothing else. Cancel it,
and the window said **No documents yet**, which is about a folder that
isn't open. Nothing said what Folio is for or what to do next, and the
review loop, which is what Folio is for, showed up only once the user
found the agent panel. This design is what a new user meets: a welcome
page with the ways in, then a page that teaches the review loop by doing
it.

## Phases

1. The welcome page, with **Open a Folder…** and **Start a New
   Project…**; **File → New Project…**.
2. **Try It on a Sample**: a sample project with an agent's notes on it.
3. Deferred: a **Getting started** page whose steps tick themselves.
   Folio has nowhere yet to keep a page it generates, so phases 2 and 4
   come first. Until then, the welcome page links to **Getting started**
   in the online docs.
4. Empty places that teach: no notes, **Send** disabled, the agent panel
   before its first session.

## 1. The welcome page

While no folder is open, the document area shows the welcome page
(`Welcome.tsx`) instead of the empty state, which is about an open folder
with no documents (empty-workspace.md). Folio no longer opens the folder
dialog by itself at the first launch: the page offers it, beside the
other ways in.

**Welcome to Folio**, one line on what it is, then the ways in, each with
a line on what happens next:

- **Open a Folder…**: a folder of specs, ADRs or notes. Folio opens it
  and shows its documents. The dialog of **File → Open Folder…**.
- **Start a New Project…**: name it and choose where it goes. Folio makes
  its folder and shows the agent panel, to ask Claude Code for its first
  document (the empty state's **Start with Claude Code**).

**Start a New Project…** is also **File → New Project…**. It's the
system's save dialog, titled for a new project, with a **Project name**
field and a **Create** button, not the folder dialog of **Open Folder…**,
which can also make a folder but then is the same action. Folio makes the
folder itself, not recursively, so a name that already exists is refused
with a message pointing to **Open Folder…**: it only ever makes a new,
empty folder, and the read-only rule, which covers the documents in a
workspace, still holds. The folder opens like any other, the agent panel
shows, and its empty state offers **Start with Claude Code**.

Below the ways in, **New to Folio? Read Getting started** opens the
user docs' Getting started guide in the browser.

The live demo always has its sample open, so it never shows the welcome
page.

## 2. Try It on a Sample

The app ships the live demo's `relay` project and its seeded notes, and
**Try It on a Sample** copies them to a folder the user chooses. The
folder dialog opens on `~/Documents`. Asking puts the sample where the
user will find it again and open it with Claude Code. It's a new folder
the user asked for, not one of their documents, so Folio writing it
keeps the read-only rule, as **New Project…** does.

It's on the welcome page, as **Try It on a Sample…**, and in **Help →
Try It on a Sample…**, so it's there once a folder is open too. The
save dialog names the folder (**Folio Sample** by default, or **Folio
Sample 2**… if that's taken); a name that exists is refused, as for a
new project.

What's shipped and copied (`packages/core/src/sample.ts`):

- **The files**: `demo/relay` as it is, dotfiles included, since the
  scanner reads OpenSpec's `.openspec.yaml`. The demo bundle's copy of the
  workspace leaves them out, so it isn't used.
- **The README**: the app's own, `demo/sample/README.md`, copied over
  the demo's, which is about the browser demo (copy the notes from the
  clipboard button). It says what the agent left, and how to answer it:
  **Send**, and `/folio:review` in the agent panel. Its only seed mark is
  a bookmark on the whole document, so it holds whatever the text.
- **The marks**: the demo bundle's `bundle.json` (`npm run demo:bundle`,
  now part of the desktop build), whose seed marks are already checked
  against the documents. Each document's marks are written for its copy
  with `MarksStore.seed`, and the version read before the round with
  `ReadsStore.seed`, so ADR 0003 shows as changed since it was read.
- Both go in the app's resources (`sample/`, electron-builder's
  `extraResources`), outside the asar, so they can be copied as files.

The notes sent in the seeded round are waiting, as in the demo: run
`/folio:review` in the sample with Claude Code, and it answers them for
real.

## 4. Empty places that teach

Where there's nothing yet, the place says how to start, in one line.
Most of them already did; this phase fills the gaps.

| Place | What it says |
|---|---|
| The **Marks** list, nothing marked anywhere | **No bookmarks or highlights yet.** Select text to highlight it, or press ⌘D to bookmark the document (as before) |
| The **Marks** list, nothing in this document | **No marks in this document.** Select text to highlight it or leave a note |
| The document's marks button, disabled | Its tooltip: **No marks in this document: select text to highlight it or leave a note** |
| **Send**, disabled | Its tooltip: highlight a passage, or add a note on the document, first (as before) |
| **Claude Code** in the status bar, before the panel opens | Its tooltip: **Open the agent panel: Claude Code, which answers the notes you send** |

The agent panel starts Claude Code as soon as it opens, so its "before
the first session" is the button that opens it. Inside, the setup strip
already says what's left before a review loop (background-wait.md,
"First run"), so the tooltip is all it gets: no intro line in the panel.
The labels the demo recording uses (`aria-label`) don't
change: only tooltips and the hint lines do.

## Not doing

- A tour of coach marks over the whole UI. Most people skip them, and
  they go stale with each UI change. A page that ticks itself teaches by
  doing.
