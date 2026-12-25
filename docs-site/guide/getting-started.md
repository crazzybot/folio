# Getting started

This page takes you through Folio's whole flow once: open a folder, open
or write a document, answer the agent's questions and ask your own, and
send your notes back. Then [Where to start](#where-to-start) picks the way
in that fits what you want to do.

## Install

Download Folio from the [download page](https://crazzybot.github.io/folio/download.html)
or from [GitHub Releases](https://github.com/crazzybot/folio/releases/latest).

| Platform | File | Notes |
|---|---|---|
| macOS (Apple Silicon) | `Folio-<version>-arm64.dmg` | Signed and notarized |
| macOS (Intel) | `Folio-<version>.dmg` | Signed and notarized |
| Windows | `Folio-Setup-<version>.exe` | Not code-signed yet: SmartScreen shows a warning, choose **More info → Run anyway** |
| Linux | `Folio-<version>.AppImage` | `chmod +x` it, then run it |

Folio checks for updates at launch. To check by hand, use **Folio → Check
for Updates…** on macOS, or **Help → Check for Updates…** on Windows and
Linux.

After an update, Folio shows **What's new** once: the changes in each
version since the one you had. **Help → What's New in Folio** shows it
again.

## The flow

A coding agent writes your specs, plans and decisions; you review them in
Folio. You read each document, mark what's wrong or unclear, and answer the
agent's questions next to the text they're about. Your notes go back to the
agent, it revises the documents, and you read the revision. Every step is
in the documents, so the next session knows what you decided.

```
 open a folder ──► open or write a document ──► notes and questions ──► Send
                              ▲                                            │
                              └──────────── the agent revises ◄────────────┘
```

### 1. Open a folder

1. Choose **File → Open Folder…** (`⌘O` / `Ctrl+O`). The first time
   Folio opens, click **Open a Folder…** on the **Welcome to Folio** page.
2. Pick the folder that holds your documents: a project's `docs/` folder,
   or the whole repository. For a new project, choose **File → New
   Project…** (or **Start a New Project…** on the welcome page), type its
   name and choose where it goes, then click **Create**. Folio makes the
   empty folder, opens it and shows the agent panel.
3. Folio lists every Markdown file in it, sub-folders included, and opens
   its `README.md` if it has one (else the first document in the list).

<!-- TODO: screenshot of a freshly opened workspace, with the parts labelled -->

To see a review in progress first, click **Try It on a Sample…** on the
welcome page (or **Help → Try It on a Sample…**) and choose where the
sample goes, `~/Documents` by default. Folio copies a small project there,
with notes a coding agent answered and questions it left for you, and
opens it. It's your copy: try notes, replies and **Send** on it, or open
it with Claude Code.

To work with an agent, open the agent panel with **View → Toggle Agent
Panel** (`⌘J` / `Ctrl+J`): Claude Code starts in the folder. The panel
lists the steps to install Folio's plugin, with a **Copy** button for each
command. See [Connect the agent](./review-loop#connect-the-agent), also for
Cursor, Codex and other agents.

### 2. Open a document, or have the agent write one

- **A document you have.** Click it in the list on the left. Search titles
  and headings in the box above the list, or the full text with `⇧⌘F` /
  `Ctrl+Shift+F`.
- **A new one.** Ask the agent for it in the panel.
  `/folio:draft a spec for the export feature in docs/specs/` writes the
  documents first, for you to agree on before any code. `/folio:build` with
  what to build builds it and writes the specs and ADRs as it goes. The new
  documents show up in the list as the agent saves them.

### 3. Answer the agent's questions, and ask your own

- **The agent's questions** are notes on the passages they're about, with a
  blue **?** in the margin. Click one, then **Reply** with your answer, or
  pick one of its options. See
  [Questions from the agent](./review-loop#questions-from-the-agent).
- **Your own notes.** Select text and choose **Add note**: a question, a
  correction, anything the agent should change. To decide on the whole
  document, such as `accepted`, use the
  [note on the whole document](./marking-up#a-note-on-the-whole-document).

### 4. Send your notes

**Send** at the right of the document bar opens the Send dialog, with the
notes not sent yet ticked. With the agent waiting in a review loop (start
it with `/folio:review-loop` in the panel), **Send** hands them straight to
it. Otherwise **Copy** them and paste them into the agent, or run
`/folio:review` there.

The agent revises the documents and answers each note next to its passage:
what it changed, why not, or a question back. Read the revision, reply
where you need to, and send again. See
[Reviewing specs with a coding agent](./review-loop).

## Where to start

### Review the specs and ADRs you already have

Your project has documents, written by you or by an agent, and you want to
read them and have the agent fix what's wrong.

1. Open the project's folder, and [focus on](./reading#focus-on-a-folder)
   `docs/` if the repository is large.
2. Run `/folio:review-loop` in the agent panel.
3. Read, add notes, give each document a status, and **Send**.

See [Reviewing specs with a coding agent](./review-loop).

### Start a new project

You have an idea and an empty folder, and you want the agent to build it
through its documents.

1. Open the empty folder and the agent panel.
2. Run `/folio:build` with the idea, such as
   `/folio:build a small browser game: a lighthouse keeper guides ships past the reefs`.
3. Read the specs it writes while it builds, try the result, and change it
   with notes on the specs.

See [Build first](./build-first) and
[From spec to prototype](./prototype).

### Design a change before it's built

You want to agree on a design first: a stored format, a public interface,
a migration, or anything your team signs off on before code.

1. Run `/folio:draft` with what to write, such as
   `/folio:draft a spec and the ADRs for the export feature`.
2. Answer its questions in the documents, and accept each one when it's
   right.
3. Run `/folio:plan`, review the plan, then `/folio:implement`.

See [Draft, plan, implement](./draft-plan-implement).

### Get to know a project's docs

You're new to a project, or back after a while, and want to read your way
in. No agent needed.

See [Getting to know a project's docs](./new-to-a-project).

## Open files and folders from your system

A folder you open becomes the workspace. A Markdown file opens in place
when it's in the current workspace; otherwise its folder becomes the
workspace.

- **Finder or Explorer:** right-click a `.md` file (or, on macOS, a folder)
  and choose **Open With → Folio**. You can also make Folio the default app
  for Markdown files.
- **Drag and drop:** drop a file or folder onto Folio's window, or onto its
  Dock icon.
- **Command line:** on macOS, choose **Folio → Install 'folio' Command in
  PATH…** once. Then run `folio .`, `folio docs/` or `folio README.md`. On
  Windows and Linux, pass the path to Folio's executable. If Folio is
  already open, the path opens in its window.

The open folder's name is at the left of the status bar, beside its git
branch. Click it to open another folder, reveal this one in Finder (Show in
Folder on Windows and Linux), copy its path, or switch to a recent folder.

## Find your way around

- **Sidebar, left:** the document list, with a search box above it, the
  **Files** tab with the project's folders and files, and the **Marks** tab
  with every highlight, note and bookmark.
- **Document, centre:** the open document, with its status and tags above it.
- **Outline:** the open document's headings, in a drop-down from the
  **Outline** button in the document bar (`⇧⌘O` / `Ctrl+Shift+O`). The
  section you're reading is highlighted, and named at the end of the path
  in the title bar. Click the pin in the outline's header to keep it as a
  column on the right.
- **Agent panel:** Claude Code, below or beside your documents (`⌘J` /
  `Ctrl+J`).

In a window narrower than 768px, the document list slides in from the
left when you open it.

## More

- [Reading a folder of docs](./reading): search, filters and focusing on one
  folder.
- [Highlights, notes and bookmarks](./marking-up): marking what you read.
- [Settings](../reference/settings): skipped folders, your editor, custom
  CSS.
