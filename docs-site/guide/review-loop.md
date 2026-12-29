# Reviewing specs with a coding agent

Coding agents write specs, plans and decisions faster than anyone can read
them. Folio is the other end of that loop: the agent edits the files, you
read and mark them up in Folio, and your notes go back to the agent.

```
 agent writes / revises ──► Folio: read, mark up, decide
          ▲                              │
          └─────── review notes ◄────────┘
```

## A review round

1. **Open the folder** the agent writes to, and focus on the part you're
   reviewing.
2. **Read and mark up.** Highlight what's unclear or wrong and write a note
   on it. Give the document a status to ask for, such as `accepted`.
3. **Send your notes.** **Send** at the right of the document bar opens the Send
   dialog, with the notes not sent yet ticked. The button shows how many
   there are. A note with replies says how many;
   they go with it. Copy them and paste them into the agent (Claude Code,
   Cursor or any other).
4. **Read the revision.** Folio shows the agent's edits as it saves them,
   and your marks follow the text.

<!-- TODO: a worked example: a spec, two notes, the copied text, the revision -->

## Connect the agent

Instead of copying and pasting, the agent can get your notes itself, through
Folio's MCP server, and answer each one in Folio. In Claude Code, install
Folio's plugin, running these one at a time:

```
/plugin marketplace add crazzybot/folio
/plugin install folio@folio
```

Then run `/folio:review` in the project. The agent gets the notes you haven't
sent yet, revises the documents, and answers each note: what it changed, or
why not, or a question. Name documents to review only those:
`/folio:review docs/spec.md`.

Other agents (Cursor, Codex and any other MCP client) run the server with
`npx -y @crazzybot/folio-mcp`; see its
[setup](https://www.npmjs.com/package/@crazzybot/folio-mcp). It needs
Node 20.19 or later. The server reads your documents and never writes to
them; the agent edits them with its own tools.

**Settings → Coding agents** (`⌘,` / `Ctrl+,`) has both setups, each with
a **Copy** button. For Claude Code, it ticks each step Folio finds done.

### If the server doesn't connect

If `/mcp` in Claude Code shows `plugin:folio:folio` as **Failed**, with
`npx` or `node` not found, the agent can't find Node. This happens when Node
comes from a version manager such as nvm, set up in `~/.zshrc`, and the
editor is opened from the Dock: `~/.zshrc` runs only in a terminal, so the
servers the agent starts don't get its `PATH`.

On macOS, put Node on the `PATH` in `~/.zshenv`, which every shell reads.
With nvm, these lines pick the newest Node installed, so they keep working
when you install a new one:

```sh
# Newest Node installed by nvm, for shells that don't read ~/.zshrc
nvm_node=($HOME/.nvm/versions/node/*(N/nOn[1]))
[[ -n $nvm_node ]] && export PATH="$nvm_node/bin:$PATH"
unset nvm_node
```

With another version manager, add the folder that holds its `node` and
`npx` instead. Then quit the editor (`⌘Q`), open it again, and retry the
server in `/mcp`. Starting the editor from a terminal (`code .`) also works,
for that session only.

## Open Folio from the agent

In Claude Code, `/folio:open` opens the project in Folio and starts the
[review loop](#review-in-a-loop): in the Folio app when it's installed,
and otherwise in a browser tab. `/folio:open --browser` opens a tab even
with the app installed. On a remote machine where no browser opens, the
agent gives you the tab's link.

The tab is served by Folio's MCP server, on your own machine, and shows
only that project. It has the documents, your notes, the agent's replies
and questions, **Messages** and **Settings**, like the app, with a few
differences:

- There's no agent panel: the agent runs in your own terminal or editor.
  **Messages** opens from the status bar as a pane of the page.
- A tab can't open another folder. To review another project, run
  `/folio:open` in the agent working there.
- When the agent answers while you're in another tab, the tab's title
  starts with a dot until you come back.
- Running `/folio:open` again brings back the tab already open rather
  than opening another.

The app, your browser tabs and your agents all share one Folio server.
When a newer Folio is installed than the server running, for example
after an update, the app and the tabs show a bar saying so: click
**Restart Folio Server** to switch to the newer one. A tab closes with
the old server; run `/folio:open` again for a new one.

To try Folio in a browser without an agent, run
`npx @crazzybot/folio-mcp serve --sample`: it opens a copy of the sample
project, with the notes an agent left on it, and prints its link.

## The agent panel

In the desktop app, Claude Code can run in a panel below or beside your
documents, so you don't need a separate terminal. Open it with **View → Toggle Agent
Panel** (`⌘J` / `Ctrl+J`) or the **Claude Code** button at the right end of the status bar. The
session starts in the workspace, also when a folder is focused. To start it
in a folder, choose **Open Agent Here** in the folder's context menu: for
example, a repository in the workspace with its own `CLAUDE.md`. The agent
then takes notes only from that folder's documents.

- **Two tabs.** The panel's header has the agent, named with its folder
  ("Claude Code · folio"), and **Messages**: the messages you sent the
  agent from Folio, and its answers ([Messages](#messages)). Click one to
  switch. The session keeps running while **Messages** shows. `⌘J` /
  `Ctrl+J` opens the tab you used last.

- **Back to the workspace.** While the session is in a folder, the folder's
  name in the panel's header is a menu: pick the workspace, or a folder
  between the two, to start the session there. A note editor on a document
  outside the agent's folder has no **Send**; it says where the agent takes
  notes from, with **Open Agent in Workspace**.

- **Setup.** Until Folio's plugin is installed, a list of steps shows
  under the panel's header: **Claude Code**, **Folio plugin**, and **No
  prompt each round (optional)**. Folio ticks each step when it finds it
  done in Claude Code's settings. **Copy 1st Command** and **Copy 2nd
  Command** copy the plugin's two commands: paste each in the panel and
  press Enter, one at a time. **Copy Rule** copies
  the permission rule for `/permissions` → **Allow**. If you install the
  plugin while a session runs, click **Restart Session** to use it. The
  list goes once the plugin is installed. **Settings → Coding agents**
  shows the same steps.
- **Hide** (the arrow at the header's right end) closes the panel and
  keeps the session running; open it again to pick up where you were.
  **Restart** (the circular arrow) ends the session and starts a new one.
  While Claude is working on notes you sent, Folio asks before anything
  ends the session: **Restart**, **Open Agent Here** in another folder,
  **Open Agent in Workspace**,
  opening another folder, closing the window or quitting. What Claude
  started on the notes would be lost; **Cancel** keeps it working.
  Point at a button to see its name. Drag the panel's top bar to resize it. Folio keeps its size the
  next time you open it.
- **Bottom or right.** Choose **View → Agent Panel Position**, or click the
  button left of **Hide** to move the panel to the other side. On the
  right, it runs from the top of the window to the status bar; drag its
  left edge to resize it. The review loop then has a row of its own under
  the header, which says in words whether Claude is waiting or working. If
  the window is too narrow for the panel beside
  your documents, it shows at the bottom until you make the window wider.
- **The review loop.** Click **Start review loop** in the header, and
  Claude waits for the notes you send from Folio. Folio restarts Claude
  Code on the same conversation with `/folio:review-loop` as its first
  prompt; it never types into the session. Once you've said something in
  the session, or have a message you haven't sent, Folio asks first: the
  restart stops Claude if it's working, and ends what lives in the
  session, such as approvals you gave for it. You can still type
  `/folio:review-loop` yourself.
- **Start in the loop.** To skip the click, turn on **Start the agent
  panel's Claude Code in the review loop** in **Settings → Coding agents**.
  Each new session the panel starts then waits for your notes from its
  first prompt, so nothing is lost to a restart later: opening the panel,
  **Restart** and **Open Agent Here** alike. **Stop review loop** ends it
  for that session only. It waits for Folio's plugin: until it's
  installed, sessions start as usual.
  The header then shows **Stop review loop**, its dot pulsing while
  Claude waits for your notes; point at it to see whether it's waiting or
  working on them, and click it to end the loop. To ask Claude for
  something else, type it in the panel: the wait goes on meanwhile. The command needs
  Folio's plugin (above). On Windows, the header needs version 0.4.2 or
  later of Folio's MCP server.
- **Run a command.** Type it after `!`, such as `! npm start` or
  `! git status`: Claude Code runs it in the session's folder and shows
  its output. The panel has no shell of its own.
- **Claude Code not found.** If Claude Code isn't installed, or your shell
  can't find `claude`, the panel says so and links to its install guide.
  Press any key to try again once it's installed.

## Review in a loop

Rather than going back to the agent after each round, you can leave it
waiting for your notes. In Claude Code, with Folio's plugin, run
`/folio:review-loop`, or click **Start review loop** in the agent panel. Other agents can do the same: ask them to wait for
your review notes with `folio_wait_for_review`, address them, and keep going
until you stop them. The agent only takes notes on documents in the folder
it works in.

The loop doesn't stop you talking to the agent. In Claude Code, the
agent waits in the background: the session stays free, so a message such
as "run the tests" reaches it at once, and the wait goes on while it works.
Your notes wake it when you send them. Each round, Claude Code asks before
it runs the wait, unless you allow it once: in Claude Code, choose
`/permissions` → **Allow** and add `Bash(~/.folio/bin/folio-wait *)`.

Other agents wait a minute at a time: a message you type reaches them
within a minute. The agent does what you asked, then goes back to waiting
for your notes. To end the loop, tell the agent to stop, or use **End
Review Loop** (below).

- **Live** (desktop). A green **Live** pill in the status bar shows that an
  agent is waiting for your notes, whatever the sidebar shows. Point at it
  to see which agents, in which folders, and whether each is waiting or
  working on notes; click it for the same in a menu. A green dot marks the
  agent's folder in the document list and on a focused folder.
- **Send.** With an agent Live, the **Send review notes** dialog names it,
  and **Send** hands the ticked notes straight to it; there's nothing to
  paste. **Copy** is still there, for pasting elsewhere.
- **Several agents** (desktop). With more than one agent Live on the same
  documents, a menu beside **Send** picks which one gets the notes, in the
  dialog, the note editors and the reply box. It starts on the last one
  you used. Two agents in the same folder show where they run: **agent
  panel** for the one in Folio, or the app they're in (**iTerm**, **VS
  Code**), then when their loop started (**since 14:02**). The same
  names show in the **Live** menu. In the dialog, notes on a
  document outside that agent's folder go to one whose folder holds it.
  An agent with Folio MCP server 0.11.0 or older may still take notes
  meant for another one: update it.
- **Message.** While notes are ticked, the **Message with these notes**
  box says what to do with them: "only fix the wording". It goes first,
  before the notes; **Copy** puts it at the top of the copied text.
  Enter starts a new line; `⌘↩` / `Ctrl+Enter` sends. What you type
  stays in the box until you send it, also if you close the dialog. To
  send a message on its own, use **Messages** (below). Both take
  [screenshots](./marking-up#screenshots).
- **Notes in other documents.** Opened from a document's **Send**, the
  dialog lists that document's notes only. When other documents have notes
  you haven't sent, such as answers to the agent's questions, a bar at the
  top says so: "1 answer and 1 note in 2 other documents aren't included".
  Point at it to see which documents. **Include them** adds them to the
  list, ticked. With an agent Live, only the documents in its folder
  count, the ones **Send** reaches.
- **Send from the note** (desktop). With an agent Live on the document,
  the note editor and the reply box have **Send** (`⇧⌘↩` /
  `Ctrl+Shift+Enter`): that one note goes to the agent at once, without the
  dialog. It's there while the note has changes or hasn't been sent.
  **Save** beside it keeps the note for the next round. A note you saved
  but haven't sent opens with your latest message in its editor, so
  **Send** is one click away; its "Not sent" row has **Send** too.
- **Wait for the answer.** After **Send**, the popover stays open, as in a
  chat. A pulsing dot shows the note waiting for the agent, then dots while
  the agent works on it, and its reply takes their place when it comes. If
  the loop ends first, the popover says so. Close it with **×** whenever
  you like: the reply is there when you open the note again.
- **Picked up.** Once the agent takes the notes you sent, they show it:
  "Sent · Claude Code has it" in the note's popover and on the note on the
  document, and "Claude Code is working on it" in the **Marks** view. Until
  then they're waiting for the agent.
- **End Review Loop.** In the status bar's **Live** pill menu, one for each
  agent, and **End All Review Loops** when there are several. Also in the
  context menu of the agent's folder. The agent stops waiting and tells you the loop has ended.
  You can also stop it in the agent itself. Quitting Folio ends the loop
  too, and so does opening a workspace that doesn't hold the agent's folder.

### Messages

The agent answers the messages you send it in Folio, so you don't need
to read its terminal to see whether it did what you asked (desktop).
**Messages** shows every message you sent from this folder as a chat,
with the agent's answers under it. It's a tab of the agent panel, beside
**Claude Code**: switch between them at the top of the panel. To open
it, click the speech bubble in the status bar, the line that says an
agent answered, or the notification. **Messages** doesn't start an
agent session, so you can use it with an agent in your own terminal.

- **The other tab.** The agent keeps running while **Messages** shows.
  When it answers while you're on **Claude Code**, the **Messages** tab
  gets a dot.

- **What's in it.** A message from **Send** (with "4 notes on spec.md"
  when notes went with it), and **Commit this round** from **This
  Round…**. Conversations are under the day of their last message, the
  newest at the bottom. A reply in an old one moves it there.
- **Old conversations.** Each takes one line: its first words, how it
  ended and when, or its commit. Click the line to open it, and the arrow
  beside an open one to collapse it. The last one is open, and so are those
  with a new answer, a question for you, or work in progress. **Show
  earlier** at the top brings older ones.
- **Search.** **Search messages…** looks in your messages, the agent's
  answers, document names and commits. Each match shows the passage found;
  click it to open the conversation there.
- **Only one document.** The filter button beside the search shows only the
  conversations about the document you're reading, or sent with notes on
  it. It stays on that document when you open another, so the conversation
  you're in doesn't disappear. Click **×** on the bar over the list to see
  them all again. The bar also says when there's a new answer in another
  conversation.
- **Where each one is.** **Sent**: the agent hasn't read it yet.
  **Claude Code is working on it**, with moving dots: it took the message.
  On a longer task the agent says what it's doing instead, and when it said
  so: "Running the desktop tests · 1 min ago". **Done**: it did what you
  asked. **Claude Code stopped before it answered**: its loop ended, or it
  went back to waiting. **Not taken**: the loop ended before the agent read
  it.
- **Committed.** After **Commit this round**, Folio watches the
  repository, and the message shows the commit ("Committed abc123:
  feat: …") when it comes, whether or not the agent answers.
- **Questions.** When the agent asks something ("The tests fail. Commit
  anyway?"), pick one of its options, or click **Answer…** and type. Your
  answer goes under the question, and to the same agent.
- **Reply.** When the agent has answered, the box at the bottom replies to
  it: the bar above it says to what ("Replying to: …"), and a line
  beside the thread marks it. To reply in another thread, click
  **Reply…** under its answer.
- **Start a new message.** Click **New message** in that bar. The box
  starts one by itself while the agent is still working on your last one.
  Opening another document doesn't change what you're replying to. It goes
  to the agent your last message went to. With more than one agent Live, choose
  which one under the box. With none, the box is off. Only the new
  message is sent: the agent already has the rest in its session.
  `⌘↩` / `Ctrl+Enter` sends.
- **About.** Above the box, **About** says what a new message is about, so
  "implement it" reaches the agent with the document it means. It starts
  on the document you're reading, or the one the list is filtered on; pick one of its folders or **whole
  workspace** instead.
- **On the document.** A message about a document also shows as a card
  at the top of its notes column, such as "Claude Code: Done · You
  asked: Implement it". Click it to open the message in **Messages**.
- **Deleting.** Messages are kept until you delete them. Point at a
  conversation and click **×** to delete all of it. Folio asks first when
  it has answers or replies. A message the agent hasn't read yet still
  reaches it.

### Know when the agent replied

While you're in another app, a system notification says when an agent
answers your notes, such as "Claude Code replied to 4 notes", or writes
its own, such as "Claude Code asked 2 questions and left a comment"
(desktop). An answer to a message says "Claude Code answered your
message", and opens **Messages**. Click a notification about notes to
come back to Folio with the first of those notes open; if it's outside the
focused folder, Folio shows all documents again. The Dock icon shows
how many notes have replies or questions you haven't read yet.

## Replies

The agent's answers show under each note: in the popover when you click a
highlight, and under the note on the document. Each reply has its author and
when it was written, in a box of its own; yours are tinted. Messages show
their Markdown formatting, such as bold, lists and code. Images show only
their description.

- **Links to documents.** Click a link to a document in the workspace to
  open it in Folio, at the heading, the note or the lines it names. Folio
  marks the lines for a moment. **Back** (`⌘[` / `Alt+Left`) returns to where you
  were. This works in **Messages** too.
- **Links to code** (desktop). Click a file and line, such as
  `src/board.ts:41-48`, to open the file there in your editor; a small
  arrow icon marks these. On Windows
  and Linux, choose the editor in **Settings** first; until then, a click
  copies the file's path.
- **Other links**, such as web pages, don't open: point at one to see its
  address.
- **New replies.** A note with replies you haven't read has a dot on its
  margin icon, and a **New reply** label in the **Marks** view. The status
  bar says who replied, such as "Claude Code replied to 3 notes"; click it to
  go to each note in turn. With **Focus on Folder**, it counts only the notes
  in that folder; when only other folders have new replies, it says so, such
  as "Claude Code replied to 2 notes in other folders", and a click shows all
  documents again. Opening a note marks its replies as read.
- **In the Documents list.** A document with new replies, or with a note
  from the agent you haven't opened, shows a blue speech bubble at the end
  of its row. Its hover card says how many notes, such as "Something new
  from the agent on 2 notes". A collapsed folder shows the bubble when
  documents inside it have something new. The bubble goes once you've
  opened each of those notes.
- **Notes beside the text or inline.** A note with replies shows the
  latest message, who wrote it and when, and a line naming the first message
  with how many there are, and **New** if some are unread. Click it to read
  the whole thread. See [Where notes are shown](./marking-up#where-notes-are-shown).
- **Rewritten passages.** When the agent rewrites the passage you noted,
  it can tell Folio which text replaced it. Folio then highlights the new
  text, and the note's popover shows the old one under **Before the edit**,
  struck through.
- **Deleted passages.** When the agent removed the passage you noted, the
  note moves beside the heading of its section. If that's gone too, it's
  listed above the document under **Not found in the current text**. Click
  it to read the agent's reply.
- **Addressed or answered.** When the agent changed the document for a
  note, its reply marks the note **Addressed**. An explanation of why it
  didn't change anything marks it **Answered by …**, and a question marks
  it **Waiting on your answer**, with a **?** icon. Either way it waits for
  you, and isn't sent again until you reply.
- **Reply.** Click **Reply** under the agent's answer, and **Save** (`⌘↩` /
  `Ctrl+Enter`). Your reply opens the note again, so it goes with the next
  round, and the note closes. With an agent Live, **Send** sends it at
  once and keeps the note open for the answer. **Reply**
  shows only when the agent spoke last; until then, edit your own message.
- **Edit your reply.** Until someone answers it, your latest reply has an
  **Edit** link. **Save** (`⌘↩` / `Ctrl+Enter`) opens the note again, so
  the new wording goes with the next round.
- **Delete your reply.** Until it's sent, your latest reply has **Delete**
  too. The note goes back to how it was before your reply, **Addressed** for
  example. The bin at the top of the popover still removes the highlight
  with its whole conversation.
- **One conversation.** Once a note has replies, it's the first message of
  the thread, and the whole thread scrolls together. A note or reply that
  was answered can't be edited. On the note on the document, you can still
  change the **Status**. A conversation opens at its latest message, and
  scrolls down when a reply comes in.

## Questions from the agent

An agent can ask its questions in Folio instead of in its terminal: it puts
each one on the passage it's about, as a note. In Claude Code, with Folio's
plugin, run `/folio:draft` with what to write, such as `/folio:draft a spec
for the export feature in docs/specs/`: the agent writes it, puts every open
question on its passage, and waits for your review. In a review, the
plugin's agent asks its questions the same way. Other agents do it with
Folio's MCP server when you ask them to, for example "put your open
questions on the spec as notes".

- **In the text.** The agent's notes are highlighted like yours. The
  popover and the inline note name it: **Question from Claude Code**,
  **Decision from Claude Code** or **Comment from Claude Code**. Until you
  answer, a question or decision has a solid blue **?** icon in the margin, in the
  inline note and in the **Marks** view, and its popover says **Waiting on
  your answer**.
- **Questions.** Click **Reply**, write your answer and **Save**: it goes
  with your next notes, and the note closes. While the agent is Live,
  **Send** sends it at once and keeps the note open for the answer.
- **Decisions.** The note shows the agent's options as buttons, and
  **Reply**. Click an option, or **Reply** to answer in your own words,
  or both: pick an option and add a comment. Click the picked option again
  to take it back. **Save** (`⌘↩` / `Ctrl+Enter`) keeps your answer for
  your next notes and closes the note; with the agent Live, **Send**
  (`⇧⌘↩` / `Ctrl+Shift+Enter`) sends it at once. `Esc` closes the box and
  keeps your answer. Your answer shows
  in the conversation as your reply, the option you picked first. Once the
  agent answers, the options go: the note is a conversation like any other.
- **Choices in a reply.** On any note, the agent can answer with a
  question and options to pick from, such as "TypeScript and shell, or
  all five languages?". The options show as buttons under the
  conversation, and you answer as on a decision.
- **Comments** tell you something, such as an assumption the agent made,
  and need no answer. **Resolve** them once read.
- **Finding them.** The status bar says what's new, such as "Claude Code
  asked 3 questions and left a comment"; click it to open each in turn. A
  note you haven't opened has a dot on its margin icon, as a new reply
  does, and a **New question**, **New decision** or **New comment** label
  in the **Marks** view. The **Documents** list shows how
  many questions wait on you in each document, in a blue pill (such as
  **?2**), and a blue speech bubble while it has notes you haven't opened. In the **Marks** view, the filter's **From** › **The agent**
  lists only them. **Needs your attention** lists every note where the
  agent wrote last: its questions, decisions and comments, and its answers
  to your notes. A note stays there after you open it, until you reply or
  **Resolve** it. Pick both to see only the agent's notes waiting on you,
  or **You** with it for the answers to your own. In the open document,
  **Marks** in the document bar marks the same notes in the open
  document, with their number on the button.

The agent records your answers in the document, and marks each note
**Addressed**. You can't edit the agent's notes, but you can delete them
with the bin, like your own.

### From draft to plan

When every document `/folio:draft` wrote is accepted, the agent names the
next step: a plan for them, with `/folio:plan`. You start it. See
[Draft, plan, implement](./draft-plan-implement) for the whole cycle:
where plans go, the statuses the agent sets, and working beside spec-kit
or OpenSpec.

### While the agent implements

Once you've reviewed a plan, run `/folio:implement` in Claude Code, with
Folio's plugin, to have the agent carry it out: for example
`/folio:implement phase 1 of docs/plan.md`. The agent works through the
plan's tasks in order:

- **Progress in the plan.** It ticks each task's checkbox in the plan
  right after the task is done, before starting the next, so the plan in
  Folio shows how far it got: the count beside its status (**3 of 8
  tasks**) fills as it goes.
- **Statuses.** With the first tick, the plan and the specs it builds
  become `in-progress`; with the last, `implemented`. ADRs stay
  `accepted`. Revising an implemented spec later sets it back to `draft`.
- **Code it quotes.** Click the file and line above the code, such as
  `src/board.ts:41-48`, to open it there in your editor (desktop).
- **Questions on the documents.** A question that comes up goes on the
  task in the plan, or on the passage of the spec or ADR it's about, as
  the agent's other notes do. When it's about code, a test or another
  file, the note quotes the lines it's about, with the file's path, so you
  can answer it without opening the file.
- **Changes to the spec.** When the code can't follow the spec, the agent
  doesn't change the spec on its own: it asks you, with a decision on the
  passage.
- **No waiting on you.** While a question is open, the agent goes on with
  the tasks that don't depend on it. When it's done, it waits for your
  answers as in a review loop, records them, and carries on with the tasks
  they unblocked.

## What the agent receives

The copied text is Markdown. Each note has the document's file path and line
(`/path/to/spec.md:42`), its section, the quoted passage and your note,
followed by its replies so far, yours and the agent's. A message from the
**Message** box comes first, as "Message from the user: …", or
"Message from the user, about /path/to/spec.md: …".
Highlights without a note, and notes marked **Not for the agent**, are never sent.

Your [screenshots](./marking-up#screenshots) are named under their note, with
their number (**Image 1**) and their file in `~/.folio/images`. An agent that gets your
notes through Folio's MCP server is also shown the new ones, up to 5 at a
time. One you paste the copied text to has to open the files, and may ask
you first.

`⇧⌘C` / `Ctrl+Shift+C` copies the unsent notes without opening the dialog.
**Settings → Review notes** changes the instructions at the top of the text,
or turns them off. In the desktop app they're kept in `settings.json`, so an
agent that fetches your notes through Folio's MCP server gets the same ones.

## Sent notes

**Don't send these notes again**, on by default, marks the copied notes as
sent, so the next copy only has new ones. **Undo** in the status bar takes it
back.

<!-- TODO: tips for agent prompts that make good use of the notes -->
