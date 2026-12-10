# The first run

Status: in-progress: phase 1 of 4.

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
3. A **Getting started** page whose steps tick themselves.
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

The live demo always has its sample open, so it never shows the welcome
page.

## Not doing

- A tour of coach marks over the whole UI. Most people skip them, and
  they go stale with each UI change. A page that ticks itself teaches by
  doing.
