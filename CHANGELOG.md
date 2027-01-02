# Changelog

Notable changes to Folio. Versions follow [Semantic Versioning](https://semver.org);
the desktop app and frontend share one version number.

Changes go under **Unreleased** as they're merged; `node scripts/release.mjs`
turns them into the next release's section.

## [Unreleased]

### Added

- **What the agent is doing, in Messages.** While an agent works on a
  message, dots move under it, as on a note, with a short line from the
  agent on what it's doing now ("Running the desktop tests · 1 min ago").
  If the agent stops without answering, the message says so. The agent's
  line needs `@crazzybot/folio-mcp` 0.16.0 or later; the dots work with
  any version.

### Changed

- **Resolved notes leave the document.** A resolved note and its highlight
  are hidden once you close the conversation, so the text shows only the
  notes you're not done with. Click one in the **Marks** view to see it
  again, or turn on **Show Resolved Notes** in the notes menu to see them
  all.

### Fixed

- **Stored data with a large data folder.** **Settings → Stored data** no
  longer says "Folio couldn't read its data folder" when listing it takes
  more than two seconds, and moving or removing a large folder no longer
  gives up while Folio is still working on it.

## [0.24.0] — 2026-12-25

### Added

- **A Files tab.** Beside **Documents**, the sidebar shows the project's
  folders and files as they are on disk, with the same folders open as in
  **Documents**. Documents open as usual; code and
  text open read-only, with line numbers and colours, and images as
  pictures. Find a file by name with the search box. Files git ignores are
  dimmed, builds and caches are hidden, and a file that may hold secrets,
  such as `.env`, shows its content only when you click **Show**.
- **Screenshots on notes.** Paste or drop a screenshot into a note, a
  reply, the note on a document or a message, up to 5 on each. They're
  numbered, so your text can point at one ("Image 2"), and the agent sees
  them with your text under the same numbers. They're kept in `~/.folio`
  with your notes. Agents need `@crazzybot/folio-mcp` 0.15.0 or
  later to be shown the images under these numbers.

### Changed

- With notes **Beside** the text, a card stays by its passage however many
  notes are above it: where there are too many, some collapse to one line,
  then to a row of icons, those already addressed first. Notes whose passage is gone are
  labelled **Passage changed**. An open card, or a new note, stays
  by its passage, or right under its row of icons, and in view.

## [0.23.0] — 2026-12-22

### Added

- **Folio in a browser tab.** `/folio:open` in Claude Code opens the
  project in the Folio app when it's installed, and otherwise in a browser
  tab served by the Folio MCP server: the documents, notes, Messages and
  Settings, with no app to install. `/folio:open --browser` opens a tab
  even with the app installed. `npx @crazzybot/folio-mcp serve --sample`
  opens the sample project in a tab.

### Changed

- The macOS download is about a fifth smaller (121 → 95 MB): the DMG is
  compressed with LZMA.
- When a newer Folio is installed than the Folio server running, the app
  and browser tabs say so, with **Restart Folio Server**. If the server
  is too old for the app, the window offers the same button.
- The settings Folio's app and its MCP server share (skipped folders,
  depth, frameworks, the review notes' instructions, the theme and the
  editor) are kept in `~/.folio/settings.json`, copied once from the
  app's own file. **Open settings.json** in Settings opens that file.
- A coding agent's Folio tools go through the Folio server, which starts
  on the agent's first call and keeps its notes, replies and waits. The
  tools and the background wait's command don't change.
- The desktop app starts the Folio server too, from its own copy, and
  stays connected to it while it runs: `/folio:open` in an agent opens
  the project in the running app through it. The app's documents, notes
  and Messages come from the server, so the app and a browser tab on the
  same folder show the same things at once. A server the app started
  stops when the app quits. If the server can't start,
  the window says why, with **Try Again**.
- **Compare With** in the branch menu is kept by the Folio server, so a
  browser tab compares with the same branch; the choices you made before
  carry over.

### Fixed

- Open tasks could show as done after a document changed while it was open,
  when a list of done tasks above them got shorter.
- A change to your notes made by an agent, or by another Folio window,
  could sometimes not show until the next one.
- A document marked read or unread in a browser tab shows so in the app at
  once, and the other way round, rather than after a reload.

## [0.22.0] — 2026-12-15

### Added

- **Settings → Coding agents → Start the agent panel's Claude Code in the
  review loop**: each new session in the panel waits for your notes from
  the start. Off by default.

### Changed

- **Start review loop** in the agent panel's header starts the review loop
  on one click, in place of copying `/folio:review-loop` and pasting it.
  Claude Code restarts on the same conversation with the command as its
  first prompt. Folio asks first once there's something the restart
  would stop or discard.

### Fixed

- An agent's note on a numbered heading, such as `### 1. Ideas`, is placed on
  that heading, not kept aside as not found in the text.
- Closing a highlight's popover no longer opens it again while the text is
  still selected. A selection that goes past a highlight stays selected, so
  you can copy it.

## [0.21.0] — 2026-12-14

### Added

- Search in **Messages**: your messages, the agent's answers, document
  names and commits. Each match shows the passage found.
- **Messages** can show only the conversations about one document, with the
  filter button beside the search. It stays on that document when you open
  another.
- **Settings → Stored data** shows what Folio keeps in `~/.folio`, folder
  by folder: notes, read history and messages. Remove what you don't need,
  for a whole folder or only its deleted documents. It goes to the Trash, or
  is deleted for good if you choose that.
- A folder you moved or renamed can get its notes, read history and messages
  back: **Locate…** in **Settings → Stored data**.

### Changed

- **Messages** are kept until you delete them, not for 30 days. Old
  conversations are collapsed to a line each, under the day of their last
  message, and a reply in an old one moves it to the bottom.
- Deleting in **Messages** removes the whole conversation, your replies
  included, and asks first when there are answers or replies in it.
- The box in **Messages** keeps replying to the same conversation when you
  open another document.

### Removed

- **Clear Messages**: delete conversations one at a time instead.

## [0.20.0] — 2026-12-13

### Added

- Links in messages open. In a note, a reply or **Messages**, a link to a
  document goes to it in Folio: to a heading, a note, or the lines it
  names. Code an agent names by line, such as `src/board.ts:41`, opens
  there in your editor. Only files in the workspace, and only on a click;
  web links still don't open.
- Paths in documents open too. A path in inline code, such as
  `docs/design.md` or `src/board.ts:41`, opens the document in Folio, or
  the file in your editor. So do links to source files, such as
  `[board](../src/board.ts#L41)`, which didn't open before. An icon marks
  those that open in your editor.

### Changed

- **Open in Editor** opens the document at the section you're reading, in
  VS Code, Cursor, Windsurf, VSCodium, Zed, Sublime Text, BBEdit and
  JetBrains IDEs. On Windows, VS Code and its forks may ask once before
  they open a file from Folio.
- On Windows, **Open in Editor** no longer runs an editor command that is a
  script (`.cmd` or `.bat`), such as JetBrains Toolbox's `idea`: set the
  editor's `.exe` in **Settings**. VS Code, Cursor, Windsurf and VSCodium
  aren't affected.
- The box in **Messages** replies to the agent's last answer, so typing
  under it stays in its thread. **New message** above the box starts
  another, as Folio does by itself when you're reading another document.
- **Recent** is easier to scan: each document has its icon, as in the
  Documents list, and when you last read it, with its folder, file
  name and section on a second line and a thin line between documents.

### Fixed

- With several agents waiting on the same folder, **Send** gives your
  notes to one of them, not to all. A menu beside **Send**, in the Send
  dialog and the note editors, picks which; it starts on the last one you
  used. Agents in the same folder show where they run (**agent panel**,
  **iTerm**, **VS Code**) and since when, there and in the **Live** menu.
  Needs Folio MCP server 0.12.0.
- In **Messages**, **About** is above the box, so the menu of agents
  beside **Send** has room for their names.
- An open note stays where it is on screen when the agent's answers or
  edits change the text around it, also after you drag it. It used to jump
  up or down, or out of view when its passage was rewritten.
- **Messages** scrolls to each new message and answer. After you opened it
  on a message from **This Round…** or a notes card, it went back to that
  message every time.

## [0.19.0] — 2026-12-12

### Added

- **Sort documents** in the sidebar header orders the Documents list by
  title, by when the file was modified, by file name, or by status.
- After an update, Folio shows what's new once: the changes in each
  version since the one you had, from the release notes. **Help → What's
  New in Folio** shows the current version's again.
- **Messages** shows the messages you send an agent from Folio, and its
  answers, as a chat: the agent answers in Folio, not only in its
  terminal. After **Commit this round**, Folio shows the commit when it
  comes. Answer the agent's questions, or write again, from the box at
  the bottom. It's a tab of the agent panel, beside **Claude Code**:
  open it from the speech bubble in the status bar. Needs Folio MCP
  server 0.11.0.

### Changed

- A message on its own is written in **Messages**, with **About**: the
  document you're reading, one of its folders, or the whole workspace.
  The Send dialog's **Message** box shows only with notes ticked, and
  the header's **Send** is disabled on a document with no notes.

## [0.18.0] — 2026-12-10

### Added

- Folio reads spec-kit and OpenSpec folders. A spec-kit feature or an
  OpenSpec change is one row in the Documents list, with its state
  ("Waiting for review", "In progress") and its tasks done, and its
  files listed under it in order. A document's header names its part and
  links to the others; scrolled down, the document bar keeps the unit's
  name, which opens them. **Waiting for review** in the filter menu lists
  what waits, and is chosen when such a workspace opens. Turn it off in
  **Settings → Workspace**.
- **Approve** at the end of a feature's or change's line in the document
  header asks the agent for the framework's next step: plan, tasks,
  implement, converge, apply or archive. The Folio plugin's skills run
  it with the project's command, or the framework's
  (`/speckit.implement`). Folio doesn't write a status. Needs Folio
  MCP server 0.10.0: an older one doesn't see the approval.
- A folder with no documents says **No documents yet** instead of a blank
  page. Under **Start with Claude Code**, click `/folio:draft` (specs
  first) or `/folio:build` (build, with the specs as it goes): Folio
  copies it and opens the agent panel, for you to finish the request.
  With version 0.8.6 of Folio's plugin, both write a new project's first
  document before anything else, so it shows in Folio right away.
- The first launch shows **Welcome to Folio** instead of the folder
  dialog, with **Open a Folder…** and **Start a New Project…**. **File →
  New Project…** asks for the project's name and where it goes, makes its
  empty folder and opens it with the agent panel and **Start with Claude
  Code**. **New to Folio? Read Getting started** opens the user guide.
- **Try It on a Sample…** on the welcome page, and **Help → Try It on a
  Sample…**, copy a small sample project to a folder you choose, with
  notes a coding agent answered and questions it left for you, and open
  it.
- Empty places say how to start: the **Marks** list and the disabled
  marks button say to select text to leave a note, and the **Claude Code**
  button says what the agent panel is for.
- While the agent panel's session runs in a folder (**Open Agent Here**),
  the folder's name in the panel's header is a menu: pick the workspace to
  start the session there again. A note on a document outside the agent's
  folder has no **Send**: it now says where the agent takes notes from,
  with **Open Agent in Workspace**.
- With the agent panel on the right, the review loop has a row of its own
  under the panel's header, saying whether Claude is waiting for your
  notes or working on them.
- **This Round…** in the branch menu, and in a document's task list once
  every task is done, shows what isn't committed yet: the tasks ticked
  since the last commit, the documents changed, your decisions, and the
  code as counts only. **Commit this round** asks the
  agent in the review loop to commit it, with a message written from the
  plan and the decisions; without one, **Copy Request**.

### Changed

- The **Claude Code** button and **View → Toggle Agent Panel** start the
  agent in the workspace, also when a folder is focused. Focusing a folder
  only filters the documents; **Open Agent Here** starts the agent in a
  folder.

## [0.17.0] — 2026-12-08

### Added

- **Marks** in the document bar lists the open document's notes,
  highlights and bookmarked headings by section. A blue bar marks the
  notes the agent wrote last on, and their number shows on the
  button. Click one to go there with its conversation open. In the
  desktop app: `⇧⌘M` / `Ctrl+Shift+M`.
- **Bookmarks** in the title bar, beside **Recent**, lists every
  bookmarked document and heading, and opens each one. In the desktop
  app: `⇧⌘B` / `Ctrl+Shift+B`.
- The Send dialog's **Message** says what it's about: **About** beside it
  names the open document, its folder or the whole workspace, and the
  agent gets the message with that path ("Message from the user, about
  …"). It starts on the document the dialog was opened for, or the
  focused folder from the **Marks** view. Needs Folio MCP server 0.9.0.
- Colours in inline code, such as `#0b1622`, `rgb()`, `hsl()`, `oklch()`
  or `rebeccapurple`, get a chip of that colour. Hover over one, or `Tab`
  to it, for a card with the colour as hex, RGB, HSL and OKLCH, each with
  **Copy**, and its contrast on the page. **Aa** → **Smart values** turns
  them off.

### Changed

- `/folio:build` in Folio's Claude Code plugin writes the specs and ADRs
  first, with the decisions it has taken and its notes on them, so you
  can read and answer them while it builds.
- The **Only me** lock on a note is now called **Not for the agent**, which
  says what it does: the note is never sent to the agent.

### Fixed

- **Not for the agent** shows while you write a new note, so it can be
  kept from the agent before it's saved.
- `Esc` no longer throws away a note or reply you're writing: it keeps it,
  as **×** and a click elsewhere do. Closing the note while you write a
  reply, or an answer to the agent's choice, keeps that too. The same goes
  for the note on a document.
- An agent's note on a passage copied from the start of a list item, with
  its number, bullet or checkbox, is now placed on that passage instead of
  under **Not found in the current text**.
- Your reply on a document's note now reaches the agent when the note has
  no comment and its status change is already made. Before, it was marked
  sent but the agent got nothing.

## [0.16.0] — 2026-12-04

### Added

- The **Documents** list marks documents with something new from the
  agent: a reply, question or comment you haven't opened. Their rows show
  a blue speech bubble, and so do collapsed folders that hold them. The
  hover card says how many notes, such as "Something new from the agent on
  2 notes".
- The **Send review notes** dialog, opened from a document, says when
  other documents have notes you haven't sent, such as answers to the
  agent's questions: "1 answer and 1 note in 2 other documents aren't
  included". **Include them** adds them to the list.
- While Claude Code in the agent panel is working on notes you sent,
  Folio asks before ending its session: on **Restart**, **Open Agent
  Here** in another folder, opening another folder, closing the window,
  quitting or restarting to update. **Cancel** keeps it working.
- `/folio:plan` in Folio's Claude Code plugin turns accepted specs into a
  plan with task lists, for `/folio:implement` to work through: in the
  spec as a last **Plan** section, or in `plans/` when the change spans
  several specs. In a project that uses spec-kit or OpenSpec, it writes
  their tasks file instead.
- `/folio:build` in Folio's Claude Code plugin builds a change and writes
  its specs and ADRs as it goes: each decision with its reason and what
  it was chosen over. It asks only what blocks it, puts at most five
  notes on the passages, and keeps the rules you settled. When you ask
  for a change, the agent builds first for new work, UI and most
  changes, and drafts first with `/folio:draft`, `/folio:plan` and
  `/folio:implement` for a change that's expensive to reverse, such as a
  stored format or a public interface. It says which way it took.

### Changed

- `/folio:review` and `/folio:review-loop` change the code with the
  document when a note is about something already built.
  `/folio:implement` shrinks a finished plan to a few lines on what was
  built, and builds a spec that has no plan when you ask it to.

- `/folio:draft` names the next step once every document it wrote is
  accepted, and `/folio:implement` ticks each task right after it's done
  and sets the plan's and specs' status to `in-progress`, then
  `implemented`.
- Opening a folder for the first time shows its `README.md`, when it has
  one, rather than the first document in the list. With **Focus on
  Folder**, the focused folder's `README.md` opens first.

### Fixed

- The task list under a document's task count no longer goes under the
  agent panel on the right; it moves left to stay in view.

## [0.15.1] — 2026-12-02

### Changed

- The outline is a drop-down from its button in the document bar, over
  the text, so the notes column keeps its room. Pick a heading to go
  there; `↑` `↓` move through them, `⇧⌘O` / `Ctrl+Shift+O` or **View →
  Outline** open it. The pin in its header keeps it as a column beside
  the text; when the window is too narrow for the column and the notes
  beside the text, the notes keep their room and the outline is a
  drop-down until there's room again. A pinned outline stays pinned.
- The title bar's path ends with the section you're reading:
  `development.md › Checks`. Click it to open the outline.

## [0.15.0] — 2026-12-01

### Added

- The status bar's agent panel button now reads **Claude Code**. Until
  Folio's plugin is installed, the panel lists the setup steps under its
  header, ticking each one as it's done, with **Copy** buttons for the
  plugin's commands and the permission rule. **Settings → Coding agents**
  shows the same steps.
- A **Recent** menu beside **Back** and **Forward** (`⌃Tab` /
  `Ctrl+Tab`, or **Go → Recent Documents…**) lists the last 15 documents
  you read, with the section you were in. Choose one to go back to where
  you left it. Folio also reopens the last document where you were.
- When a document's status changed since you read it, the changes card
  says so: "Status: proposed → accepted".
- A **Message** box in the **Send review notes** dialog: tell the agent
  what to do next, such as "all questions are answered, go on to the
  implementation" or "stop the loop", with your notes or on its own.
  **Send** gives it to the agent waiting; **Copy** puts it at the top of
  the copied text.
- A document with task lists shows how many tasks are done beside its
  status: **3 of 8 tasks**, with a ring that fills as they're ticked.
  Clicking it lists the tasks, ticked or not, under their headings;
  choose one to go to it. The hover card shows the count
  too, and the outline shows each section's. It updates as the file
  changes, so you can follow an agent working down a plan.

### Changed

- The document's buttons moved from the title bar to a **document bar**
  under it, so the title bar keeps room for the document's path. Once you
  scroll down, the status line that stayed at the top of the view shows on
  the bar's left, and its arrow opens the whole header under the bar.
- The agent panel's **Copy**, **Restart** and **Hide** are icon buttons,
  with their names in tooltips, so its header no longer reads as part of
  the title bar.
- In Claude Code, `/folio:review-loop` waits for your notes in the
  background: the session stays free while you review, and your notes wake
  the agent when you send them. Allow `Bash(~/.folio/bin/folio-wait *)` in
  `/permissions` once so Claude Code doesn't ask each round. Other agents
  keep waiting a minute at a time.
- The agent panel's header shows **Stop review loop** while Claude is in a
  review loop: click it to end the loop.
- The summary line pinned to the top of a document as you scroll: the
  status and the note icon open your note on the document, and the arrow
  shows only when the header has more to show than the line.

### Fixed

- **Back** returns to where you were in the document, however you left
  it: from the document list, a mark, a reply or a link. Before, it
  went to the top unless you had followed a link in the document. The
  place is kept by its text, so notes shown inline or a resized window
  don't move it.
- The messages in a note's conversation can be selected and copied
  in the popover and the document note panel, as in the notes column.

## [0.14.0] — 2026-11-30

### Added

- A passage can have several notes. Its popover shows one at a time, with
  **‹ 2 of 3 ›** to move between them, and **+** starts a new conversation
  on the same text. The margin icon shows how many notes a passage has;
  before, notes an agent left on the same passage hid each other there.

- Notes can be shown beside the text: each note is a card in a column to
  the right of the document, level with its passage. Click a card to open
  the whole conversation in it, with everything the popover has; a new note
  is written in a card too. Choose **Beside**, **Inline** or **Icons** with
  the notes button in the header, or press `⌥⌘N` / `Ctrl+Alt+N` to go to the next
  one. **Beside** is the default, and shows notes inline when the window is
  too narrow for the column. **Icons** is what **In margin** was.

### Changed

- **Send** is a labelled button at the right end of the document's header,
  filled and showing how many notes aren't sent yet. It opens the Send
  dialog, as the clipboard button did. **Print…** moved to the header's
  **⋯** menu; `⌘P` / `Ctrl+P` still prints.
- Where notes are shown has its own button in the header, right of the
  outline button, showing the current mode. It's no longer in the display
  menu.
- The display menu is **Aa** in the header, with each setting a row of
  buttons: appearance, style, reading width and font size.
- On a narrow window, the header's buttons move into its **⋯** menu one by
  one instead of squeezing the file name.
- A note with replies, inline or in a card, shows the latest message rather
  than your first one, with a line naming the first message and how many
  there are.
- Note icons are bigger and bolder, so a note's state can be told at a
  glance. A question waiting on your answer is a solid blue bubble with a
  **?**, the strongest icon on the page. A note you haven't sent is solid
  in the text colour, no longer blue: blue now means the agent wants
  something from you.
- The note on the whole document works as a highlight's note does:
  **Remove note** is a bin at the top of the note, apart from **Save** and
  **Send**, and **Save** and **Send** are hidden under an answered thread
  until there's something to save or send.

- The **Marks** view shows the filters you picked as chips under the
  filter box, as the **Documents** list does: × on a chip removes it,
  **Clear** removes them all.

### Fixed

- The **Marks** view hides resolved notes on a whole document unless
  **Resolved** is picked, as it does a highlight's. A resolved status change
  stayed listed once the document had the new status. So did a resolved
  note you kept to yourself.
- Resizing the agent panel on the right no longer makes the page flicker.
- In the dark theme, a note's popover and the open card beside the text
  stand out from the page: they're lighter than it, with a clearer border
  and shadow. **Reply**, **Resolve** and the other actions in them are
  easier to read.
  With notes **Beside**, the notes column kept opening and closing while
  you dragged.
- Switching notes between **Inline**, **Beside** and **Icons** keeps the
  text you were reading in the middle of the view. So does resizing the
  window, which can switch **Beside** to inline and back. The document
  used to jump to another place, as notes make it longer or shorter.
- In the dark theme, a note's popover and the open card beside the text
  stand out from the page: they're lighter than it, with a clearer border
  and shadow. **Reply**, **Resolve** and the other actions in them are
  easier to read.

### Fixed

- A note, reply or answer you saved without sending can now be sent as it
  is, with an agent Live on the document. It opens in its editor with
  **Send** ready, and the note's "Not sent" row has **Send** too. **Save**
  waits for a change.

## [0.13.0] — 2026-11-28

### Added

- Folio's Claude Code plugin has `/folio:implement`: the agent works
  through a plan's tasks and ticks each one in the plan as it's done. The
  questions that come up go on the task or the spec passage they're about,
  with the lines of code they concern, so you can answer them in Folio
  without opening the files.
- The whole front matter of a document can be seen. Click **Properties** at
  the end of the line above the document to open a table of every field
  (owner, ticket, links…), or switch to **YAML** to see it as written. A
  document whose front matter has no status, date or tags shows the button
  on its own.
- The status bar names the open folder, beside its git branch. Click the
  name to open another folder, reveal it in Finder, copy its path, or switch
  to a recent folder. The document's path is no longer repeated in the
  status bar: the breadcrumb shows it.
- Clicking a highlight in the **Marks** view opens its popover, as
  clicking it in the document does. While the popover is open, its passage
  is underlined, so you can tell it from the highlights around it.
- A highlight's popover, and the note on a document, can be dragged out of
  the way of the text: by the popover's top row, or the note's title.
- Collapsed folders in the **Documents** list show how many of the agent's
  questions wait on you inside them, in a blue pill (such as **?2**), so you
  can find them with the tree collapsed. A folder's hover card counts them
  too, and so does the bar of the folder you focus on.
- **Needs your attention** in the **Marks** view's filter lists the notes
  that wait on you: the agent's questions, decisions and comments, and its
  answers to your notes, that you haven't answered or resolved yet. Unlike
  the **New question** label, a note stays in the list after you open it.

### Changed

- The agent's questions waiting on your answer have their own **?** icon,
  in the margin, the inline note and the **Marks** view, and their popover
  says **Waiting on your answer**. A document's hover card says "2
  questions for you". The status bar and the desktop notification name
  what's new by kind ("Claude Code asked 7 questions and left 2
  comments"), and the **Marks** view labels a new note **New question**,
  **New decision** or **New comment**: a comment is no longer called a
  question. An agent marks a reply that asks you something with
  `folio_reply`'s new `kind: "question"`.
- In `/folio:review-loop`, asking the agent for something else no longer
  ends the loop. Type a message while it waits, or press Esc and type one:
  the agent does what you asked, then waits for your notes again. A message
  typed while it waits reaches it within a minute.
- Expanded folders no longer show their unread count: the documents below
  them already show which are unread.
- The filter's **From** section picks **You** or **The agent** (it was
  **The agent's notes**), so you can also list only your own notes.

### Fixed

- With a folder focused, the status bar's "Claude Code replied to 3 notes"
  counts only the notes in that folder. When only other folders have new
  replies, it says "in other folders", and a click on it, or on the reply
  notification, shows all documents before opening the note.
- Moving the pointer over a highlight's popover no longer makes the
  highlights under it flicker.
- With inline notes shown (`⌥⌘N` / `Ctrl+Alt+N`), opening a note with a
  new question or reply no longer scrolls the document, which could move
  the popover out of view.
- Notes sent to an agent in a review loop on several documents at once all
  reach it. Before, Folio's MCP server gave the agent only the first
  document's notes; the others waited until you asked again.
- A status you ask for in the note on a document reaches the agent as your
  decision, in your word. Before, an agent could read it as its own idea:
  in a project whose rules leave approving documents to a person, it
  declined the change, or wrote `approved` for `accepted`. This needs
  Folio's MCP server 0.5.2 or later and the Claude Code plugin 0.4.1 or
  later.
- While the document doesn't have the status you asked for, the note says
  so under the **Status** list ("Asked for **Accepted** · the document is
  **Draft**"), and **Send** sends the request again once the agent has
  answered. Before, the list showed your request beside a status marked
  **(current)**, and **Send** stayed off.

## [0.12.1] — 2026-11-25

### Added

- The agent panel can dock on the right, beside your documents, as well as
  at the bottom: choose **View → Agent Panel Position**, or use the button
  in the panel's header. Drag its left edge to resize it. In a window too
  narrow for it, the panel shows at the bottom until the window is wider.
- The agent panel keeps its size between runs, at the bottom and on the
  right.

## [0.12.0] — 2026-11-24

### Added

- **Questions from the agent:** a coding agent can put its questions on the
  passages they're about, as notes, with Folio's MCP server
  (`folio_add_notes`). A decision shows its options as buttons: pick one
  or not, write a reply if you like, and **Save** or **Send** it. The
  agent can also ask you to choose in a reply, on any note.
- Folio's Claude Code plugin has `/folio:draft`: the agent writes the
  documents you ask for and puts every open question on its passage, then
  waits for your review. `/folio:review` and `/folio:review-loop` ask their
  questions the same way.
- New questions from the agent show in the status bar ("Claude Code asked
  3 questions": click to open each in turn), on the Dock icon and in a
  notification. The **Documents** list counts the questions waiting on you,
  and the **Marks** view's filter has **The agent's notes**.

### Changed

- **Save** on a reply, or on your answer to a decision, closes the note, as
  **Save** on a note does. **Send** keeps it open for the agent's answer.

### Fixed

- The window no longer goes blank when the agent replies to a note whose
  popover is open, as after **Send** in a review loop.

## [0.11.0] — 2026-11-23

### Added

- **Agent panel:** Claude Code in a terminal below your documents, started
  in the workspace. Open it with **View → Toggle Agent Panel** (⌘J /
  Ctrl+J) or the status bar's terminal button, or start it in one folder
  with **Open Agent Here** in the folder's menu. Hiding the panel keeps the
  session running; **Restart** starts a new one.
- The agent panel offers the review loop's command (`/folio:review-loop`)
  to copy and paste into the session; Folio never types into it. Its
  header then shows when Claude is waiting for your notes or working on
  them. On Windows, this needs Folio's MCP server 0.4.2 or later.
- When Claude Code isn't installed, or your shell can't find `claude`, the
  agent panel says so and links to its install guide.

### Changed

- **Send** (was **Save and Send**) keeps a note's popover open, with the
  note on the document, as in a chat: it shows the note waiting for the
  agent, then the agent working on it, and its reply as soon as it comes.
  With an agent Live, **Send** is the main button and **Save** keeps the
  note for the next round.
- A note's popover and the note on the document have a **×** to close
  them, as a click elsewhere does.
- **Live** has one place: the status bar's pill shows every agent waiting
  for your notes, whatever the sidebar shows, and its menu ends each loop,
  or all of them. A folder an agent works in gets a green dot instead of a
  pill of its own.
- The status bar is a little taller (28 px), with 16 px icons on its
  buttons, as in VS Code.
- The highlight counts in the **Documents** list and the outline leave out
  resolved notes, as the **Marks** view does. A document's hover card
  still mentions them.

### Fixed

- **Resolve**, **Unresolve** and **Mark not sent** in a highlight's popover
  now close it, as they do on the document's note.
- The find bar (⌘F / Ctrl+F) is no longer hidden under the document's
  summary pinned to the top of the view.
- When you answer the agent's question and it records your answer in the
  document, it now marks the note **Addressed**, and its reply says what
  it changed. It no longer says "resolved", which only you do in Folio.
- Interrupting the agent while it waits for your notes (Esc in Claude Code)
  now ends the review loop in Folio at once: the **Live** pill goes away,
  instead of staying for up to five minutes. Needs Folio's MCP server
  0.4.1 or later.
- With a folder focused, the Marks view's **Missing documents** lists only
  that folder's, like the rest of the view. A line under them says how
  many are in other folders, with **Show All Documents**.

## [0.10.0] — 2026-11-19

### Added

- **Notes stay in their section.** When an edit rewrites or removes the
  passage a note is on, the note moves beside the heading of the section
  the passage was in, instead of going under **Not found in the current
  text**. Its popover shows the old passage struck through. Review notes
  tell the agent which section such a note is in.
- **The agent can say what replaced a passage.** `folio_reply` takes the
  new text as `passage`. Folio highlights it in place of the old one and
  shows the old text under **Before the edit** in the note's popover.

### Changed

- **What changed stays in sight.** Above a document, under its status, your
  note on it, the sections that changed since you read it, and the notes no
  longer found in its text each have a card. Notes not found are listed
  one per line, with the start of each note. Once you scroll past it, a summary line stays
  at the top of the view: the status, your note's icon, the changed
  sections and how many notes weren't found. Click the arrow at its end to
  see the whole header there.
- A resolved note on the document is no longer shown above it. It stays in
  the **Marks** view. **Clear request** is gone: a status you asked for and
  the document now has is no longer sent anyway.
- The note-on-the-document button is a page with a speech bubble, so it no
  longer looks like the **Send review notes** button beside it.
- New replies stand out in the status bar: in "Claude Code replied to 3
  notes", the count is a blue pill.
- Once a document has the status your note asked for, its header no longer
  says "✓ Now accepted": the status has a **New** label until you open the
  note.
- **Clearer note actions.** **Reply** shows only under the agent's answer;
  until it answers, you edit your note or your latest reply. To take up an
  addressed or answered note again, reply: **Reopen** is gone, and so is
  **Mark not sent** on an answered note. **Unresolve** puts a resolved note
  back where it was, **Addressed** for example, instead of making it **Not
  sent**.

### Fixed

- Quitting Folio ends the review loop: an agent waiting for your notes stops
  and tells you Folio was closed. Opening a workspace that doesn't hold the
  agent's folder ends it too. Before, the agent kept waiting for notes that
  could no longer come.
- In the note on a document, the **Status** list no longer starts with "No
  change (now accepted)". The document's own status is in its place,
  marked **(current)**: pick it to leave the status as it is.
- Editing a sent note makes it **Not sent** again, so the new wording goes
  with the next round. Before, it stayed **Sent**, and an agent that already
  had it never saw the change. The same goes for the comment or the status
  asked for in the note on a document.

- Clicking the note on a document in the **Marks** view goes to the top of
  the document and opens the note.
- New replies to the note on a document show a dot on its icon above the
  text, and on the note button in the header.

## [0.9.1] — 2026-11-18

### Changed

- **Clearer statuses.** Folio knows three more statuses: `draft`,
  `in-progress` and `deferred`. `implemented` has its own icon, so it's no
  longer shown as `accepted`. `proposed` is now a circle with a dot, and the
  half-filled circle means `in-progress`. Common other words, such as
  `approved`, `done` or `on hold`, take the matching icon and are shown as
  written.

## [0.9.0] — 2026-11-16

### Added

- **Notes on deleted passages.** When a highlighted passage is no longer in
  the document, for example because your agent removed it as you asked, the
  highlight is listed above the text under **Not found in the current
  text**. Click it to read the conversation, reply, resolve or remove it.
  Clicking it in the **Marks** view, or the status bar's **… replied to**
  link, opens it there too. Before, its replies couldn't be read.

### Fixed

- **Notes the agent answered.** When your agent replies to a note without
  changing the document, with a question or why it left the text as it
  was, the note now shows **Answered by Claude Code**, with **Resolve**.
  Before, it said **Not sent**, and the next round sent it to the agent
  again. Your reply sends it again, as before.

## [0.8.0] — 2026-11-15

### Added

- **Review loop with your agent.** Ask your agent to wait for your review
  (`/folio:review-loop` in Claude Code) and it waits for notes from Folio.
  In the **Send review notes** dialog, **Send** hands the ticked notes
  straight to it; there's nothing to paste. The agent addresses them,
  replies to each in Folio, then waits for the next round. Folio's MCP
  server has a new tool for this, `folio_wait_for_review`. It only takes
  notes on documents in the folder the agent works in.

- **Live** (desktop). A green **Live** pill shows where an agent is
  waiting for your notes: on its folder in the document list, on a
  focused folder, or in the status bar when it works on the whole
  workspace. The **Send review notes** dialog shows it too, and names the
  agent the notes go to; **Copy** is still there for pasting elsewhere.
  **End Review Loop**, in the folder's context menu or on the status bar's
  pill, tells the agent to stop waiting.

- **Picked up.** Once the agent takes notes you sent, they show it: "Sent ·
  Claude Code has it" in the note's popover and on the note on the
  document, and "Claude Code is working on it" in the Marks view. Until
  then they're still waiting for the agent.

- **Save and Send** (desktop). With an agent Live on the document, the
  note editor and the reply box have **Save and Send** (`⇧⌘↩` /
  `Ctrl+Shift+Enter`): that one note goes to the agent at once, without the
  **Send review notes** dialog.

- **Know when the agent replied** (desktop). While you're in another app,
  a system notification says when an agent answers your notes ("Claude
  Code replied to 4 notes"); click it to come back to Folio with the first
  of those notes open. The Dock icon shows how many notes have replies you
  haven't read yet. In the status bar, **Claude Code replied to …** opens
  the next one: a highlight's note with its thread, or the note on the
  document.

- **Edit or delete your reply.** Your latest reply to a note has an
  **Edit** link until someone answers it. The note opens again, so the new
  wording goes with the next round. Until it's sent, it has **Delete** too:
  the note goes back to how it was before, **Addressed** for example.

### Changed

- **A note with replies reads as one conversation.** The note is the
  thread's first message and scrolls with the replies, instead of staying
  on top. What was answered can't be edited: only your latest reply, until
  someone answers it.
- **Conversations open at the latest message**, and scroll down when a
  reply comes in.
- **The note on the document works like a highlight's note.** Its dialog
  is wider, and **Only me** is a lock at the bottom, beside where the note
  is in the review loop (**Not sent**, **Sent**, **Addressed**,
  **Resolved**). Highlights show **Not sent** too. **Save** waits until
  you change something; **Save and Send** until there's something to send.
  The reply box's button says **Save** whether an agent is Live or not.
- **Replies show their formatting.** Messages in a note's thread render
  their Markdown (bold, lists, code, quotes), each in its own box. Links
  and images aren't opened or loaded.

### Fixed

- The **Send review notes** dialog gives a note's replies too, so the agent
  gets the whole thread after you answer it, not just the first comment.
  In the **List** view, a note with replies says so under it, such as
  "↳ 3 replies · latest from Claude Code, 10:02".

- A task list item with more than one paragraph, or a code block, shows its
  content stacked under the checkbox. Before, each part was squeezed into a
  narrow column side by side.

## [0.7.0] — 2026-11-14

### Added

- **Changed on this branch** (desktop). Documents changed on your git
  branch show **A** (added) or **M** (modified) after their title, in
  italics when the change isn't all committed. **Changed on this branch**
  in the filter menu lists only those. A document's hover card shows the
  last commit that touched it, and "with Claude" when Claude co-wrote it.
  The branch menu's **Compare With** chooses the branch yours is compared
  with, remembered for each repository; a nested repository's folder has it
  in its context menu too. The status bar, the hover cards and the filter
  name that branch ("feature/x → main", "Changed since main"), and the
  status bar names the repository when the workspace holds several.

- **Open and reveal files from the document list** (desktop). Right-click
  a document for **Open in Editor**, named after your editor (**Open in
  Visual Studio Code**), and **Reveal in Finder** (**Show in Folder** on
  Windows and Linux). Right-click a folder for **Reveal in Finder** too.

- **What changed since you read it.** A changed document opens with a
  banner above it: since when, and which sections changed, were added or
  were removed, each a link to its section. **Mark as Read** is there while
  it's unread, and the banner stays until you open another document. Folio
  keeps the version you last read (in `~/.folio/snapshots`, compressed) to
  compare with, and deletes versions nothing points at any more when it
  starts.
- **New and changed documents.** A dot after a document's title shows it
  changed since you read it, and a ring shows it's new. Folders show how
  many unread documents they hold, and the **Documents** tab shows the
  total. **Unread** in the filter menu lists only those. A document counts
  as read once it has been on screen for 3 seconds. In the desktop app,
  right-click a document for **Mark as Read** or **Mark as Unread**, or a
  folder for **Mark All as Read**. The first time you open a workspace,
  everything in it counts as read. A version you've read before counts as
  read when it comes back, so switching git branches doesn't mark
  documents unread.
- **Git branches and worktrees** (desktop). The status bar shows the branch
  of the open document's repository, or the commit when it's detached, and
  a worktree icon in a linked worktree. Click it for the repository's
  worktrees, to open one as the workspace, and **Copy Branch Name**. In a
  workspace of several repositories, a folder that holds one shows a branch
  icon when that repository is off its main branch, and a folder's hover
  card names the branch it's on. Folio only reads git; it never changes
  anything.
- **Marks of documents on another branch** are kept apart. After switching
  branches, a document that exists only on another branch is listed under
  **On other branches** in the Marks view, not **Missing documents**: its
  marks aren't moved or matched to another document, and they're back when
  you switch back. Folio's MCP server leaves them alone too.
- **Replies under inline notes.** With notes shown in the text (`⌥⌘N` /
  `Ctrl+Alt+N`), a note with replies has a line under it: how many, and
  who wrote the latest and when, with a **New** label when there are
  replies you haven't read. Click it to read the thread.
- **Images open in the whole window**, like Mermaid diagrams: hover an
  image and click its expand button, or double-click it, to zoom and pan.
  The title bar shows the document's title and the image's alt text.
  Small images, such as badges, and images inside links don't open.

### Changed

- In a note's replies, the author's name (**You**, **Claude Code**) is
  bold, so each turn of the conversation stands out.

- A folder's hover card shows its branch as a pill, with a worktree icon
  in a linked worktree. A document's hover card sets its change on the
  branch apart, with the **A** or **M** badge in the list's colours.

- **Settings → Review notes** is kept in `settings.json` in the desktop app
  (`reviewIntroOn`, `reviewIntro`), so Folio's MCP server starts the notes
  it gives an agent the same way. What you set in an earlier version is
  moved there.

### Fixed

- Headings with the same text (an **Added** under each release) are told
  apart: the outline highlights only the one you're reading, and clicking
  one goes to it. As on GitHub, repeats get numbered anchors (`#added-1`).

## [0.6.0] — 2026-11-13

### Added

- **Well-known documents** (`README.md`, `AGENTS.md`, `CLAUDE.md`,
  `CHANGELOG.md`…, or any name in capitals like `SPEC.md`) show their name
  before the title in the document list, so an `AGENTS.md` and a `CLAUDE.md`
  with the same title are told apart. A title that only repeats the name
  (`# Changelog`) is shown alone.
- **Replies on notes.** A note's popover, and the note on a document, show
  its replies: a coding agent's, through Folio's MCP server, and your own.
  **Reply** answers it; the note is open again, to go with the next round.
  Replies you haven't read put a dot on the note's margin icon and a
  **New reply** label in the Marks view, and the status bar says "Claude
  Code replied to 3 notes"; click it to go to each in turn.
- **Claude Code plugin.** `/plugin marketplace add crazzybot/folio`, then
  `/plugin install folio@folio`, sets up Folio's MCP server in Claude Code
  and adds **/folio:review**: the agent gets your review notes, revises the
  documents, and answers each note in Folio.
- **Settings → Coding agents** in the desktop app: the two lines that
  install the Claude Code plugin, and the MCP settings for Cursor, Codex and
  other agents, each with a **Copy** button.

## [0.5.0] — 2026-11-12

### Added

- **Sending notes.** Copy review notes opens the **Send dialog**: the notes
  as a list to tick, grouped by document, with the exact Markdown in its
  **Text** tab. Notes not sent yet are ticked; with **Don't send these notes
  again** (on by default) copied notes become **sent** and aren't ticked next
  time, so a second round doesn't repeat the first. Sent notes are offered
  under **Sent before**; **Undo** in the status bar takes a send back.
  `⇧⌘C` / `Ctrl+Shift+C` copies the open document's unsent notes.
- **Private marks.** A highlight without a note stays yours and is never
  sent; **Only me** keeps a note out too, and **Send to agent** sends a bare
  highlight. On a document's note, Only me keeps the comment back (a status
  change is still sent).
- **Note states** in the popover (**Mark not sent**, **Resolve**, **Reopen**)
  and in the margin icon's shape: unsent, sent (with a dashed underline on
  the passage), addressed, resolved (lighter paint), private. The Marks view
  sums up each document ("2 unsent · 1 sent").
- **One filter menu in the Marks view**, like the document list's: show
  bookmarks or highlights and notes (in place of the **Notes only** switch,
  which also hid highlights without a note), and notes by state (resolved
  ones hidden unless picked). The document list's filter and Group by folder
  moved beside its search box, as in the Marks view.
- **Only the open document** in the Marks view's filter menu: the list
  follows the document you open, named in a bar above the filter with ✕ to
  show every document's marks again.

### Removed

- **The self-hosted browser version** (the Python backend and the Docker
  setup). Folio is the desktop app, plus the live demo on the website.
  Self-hosting stays available at the `v0.4.0` tag, and its marks (the
  `marks/` folder in its data volume) can be copied into `~/.folio/marks/`
  to keep them in the desktop app.

## [0.4.0] — 2026-11-09

### Added

- **Document status, dates, decision makers and tags**, read from front
  matter (`status:`, `date:`, `decision-makers:` / `deciders:`, `tags:`) or
  from a `Status:` line or `## Status` section at the start of a document,
  as ADR templates write them. A document's status replaces its icon in the
  list (accepted or implemented, proposed, rejected, deprecated, superseded
  or other), and rejected, deprecated and superseded titles are dimmed. A
  line above the document shows them all, and "Superseded by ADR-0005"
  links to that document. (#80)
- **Filter by status and tags**: the funnel button in the sidebar header
  lists the statuses and tags in the workspace or focused folder, with
  counts. Chosen filters show as removable chips under the search box,
  narrow the list, search and the document count, and are remembered per
  workspace. (#80)
- **Numbered documents** (`0015-hmac.md`, `ADR-015-hmac.md`) show their
  number before the title, and a title that repeats it (`ADR 0015: …`) is
  shown without it. (#80)
- **Hover cards** in the document list and the Marks view: a document's full
  title, location, status, date, decision makers, tags and marks; a
  folder's document count; a highlight's passage and note in full. Arrow
  keys show them too. (#80)
- **Notes on a document as a whole**: the note button beside the bookmark,
  or clicking the document's status, opens an editor for an overall comment
  and a status to ask for (`accepted`, `rejected` or any word). The note
  shows above the document, with "✓ Now accepted" once the document has
  that status, and first under the document in the Marks view. Folio still
  never edits the document: **Copy review notes** starts with the status
  change, naming the line it's written on, and the comment, for the agent
  that wrote it to make the change. (#81, #83)
- **Notes from the margin**: hovering a heading, paragraph, list item,
  table or code block shows a note button in the right margin, which
  highlights the section and opens its note. (#83)
- **Narrow windows and phones**: below 960px wide the outline slides in as a
  drawer from the right, and below 768px the document list slides in from
  the left too, instead of taking room from the document. A drawer closes
  once used, on a tap outside it or on Escape. (#82)

### Changed

- Highlights no longer overlap: selecting text that's already highlighted,
  or `⇧⌘H` on it, opens that highlight instead. Its popover is wider when it
  has a note, and opens above the highlight when there's no room below. (#83)
- A folder holding a single document stays a folder in the tree, rather
  than being replaced by the document. (#80)
- **Group by folder** and the outline button show when they're on. (#80)

### Fixed

- Adding a note near the bottom of the window no longer scrolls the
  document away. (#83)
- Page height follows mobile browsers' toolbars, so the status bar stays on
  screen. (#82)

## [0.3.2] — 2026-11-08

### Fixed

- **Check for Updates…** tries once more when GitHub can't be reached, and
  if it still can't, says so in plain words instead of showing only an error
  code such as `net::ERR_TIMED_OUT`.
- Updates download in full straight away. They used to try fetching only the
  changed parts first, which GitHub's download server refuses, so every
  update made a failed attempt before the full download.

## [0.3.1] — 2026-11-08

### Fixed

- The license notices of the open-source software Folio includes now ship
  with it: **Help → Third-Party Licenses** in the desktop app, **Settings →
  Third-party licenses** in the browser version. They were missing because
  bundling drops the notices from the code. (#74)

## [0.3.0] — 2026-11-08

### Added

- **Copy review notes**: a document's highlights and notes as Markdown to
  paste into a coding agent such as Claude Code or Cursor. Each note has the
  file's path and line, the section it's in, the quote and your comment (or
  `(no comment)`). The header button shows a preview of the exact text
  first; `⇧⌘C` / `Ctrl+Shift+C` (**Edit → Copy Review Notes**) copies
  straight away. In the Marks view, copy one document's notes or everything
  the view shows (filter and **Notes only** apply). The opening instructions
  for the agent can be changed or turned off in **Settings → Review notes**.
  Copying changes no marks. (#62)

### Changed

- The project moved to [github.com/crazzybot/folio](https://github.com/crazzybot/folio).
  Updates now come from there; earlier versions find them through GitHub's
  redirect from the old address. (#65)

## [0.2.0] — 2026-11-07

### Added

- **Folder focus**: narrow the list, search and document count to one folder —
  the focus button on a folder row, a folder in the breadcrumb, or right-click
  a folder in the desktop app. Links and images still resolve across the whole
  workspace. Remembered per workspace; clear it with ✕ or Escape. The desktop
  app's folder menu also has **Open Folder as Workspace**. (#53)
- **Highlights and notes**: select text and pick one of four colours, or
  **Add note**. `⇧⌘H` / `Ctrl+Shift+H` highlights in the last colour. The list
  and outline show how many highlights each document and section has. (#54, #55)
- **Bookmarks** for a document (`⌘D` / `Ctrl+D`) or one of its sections. (#55)
- **Marks view**: the sidebar's **Marks** tab lists every highlight, note and
  bookmark in the workspace or focused folder, with a filter and a
  **Notes only** switch. (#55)
- **Moved and deleted documents** keep their marks: a file moved or renamed
  without edits takes its marks with it; otherwise they're listed under
  **Missing documents**, with a suggested match, **Move to…** or **Delete**. (#58)

Marks are kept in `~/.folio` (`%USERPROFILE%\.folio` on Windows), never in your
files, and the same file has the same marks whichever folder you open. The
browser version stores them in `MARKDOWN_DATA_DIR`; Docker Compose puts it on
the `folio-data` volume.

### Fixed

- The highlight popover stays inside the viewer. (#56)
- Document titles are taken from HTML headings too. (#52)

### Changed

- KaTeX loads only for documents that may contain math, so other documents
  open faster. (#50)
- Built with React 19, Vite 8, TypeScript 6 and ESLint 10. (#44, #45, #48, #51)

## [0.1.0] — 2026-11-06

First release: signed and notarized macOS builds (Apple Silicon and Intel),
Windows and Linux builds, and in-app updates.

[0.24.0]: https://github.com/crazzybot/folio/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/crazzybot/folio/compare/v0.22.0...v0.23.0
[0.22.0]: https://github.com/crazzybot/folio/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/crazzybot/folio/compare/v0.20.0...v0.21.0
[0.20.0]: https://github.com/crazzybot/folio/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/crazzybot/folio/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/crazzybot/folio/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/crazzybot/folio/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/crazzybot/folio/compare/v0.15.1...v0.16.0
[0.15.1]: https://github.com/crazzybot/folio/compare/v0.15.0...v0.15.1
[0.15.0]: https://github.com/crazzybot/folio/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/crazzybot/folio/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/crazzybot/folio/compare/v0.12.1...v0.13.0
[0.12.1]: https://github.com/crazzybot/folio/compare/v0.12.0...v0.12.1
[0.12.0]: https://github.com/crazzybot/folio/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/crazzybot/folio/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/crazzybot/folio/compare/v0.9.1...v0.10.0
[0.9.1]: https://github.com/crazzybot/folio/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/crazzybot/folio/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/crazzybot/folio/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/crazzybot/folio/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/crazzybot/folio/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/crazzybot/folio/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/crazzybot/folio/compare/v0.3.2...v0.4.0
[0.3.2]: https://github.com/crazzybot/folio/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/crazzybot/folio/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/crazzybot/folio/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/crazzybot/folio/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/crazzybot/folio/releases/tag/v0.1.0
