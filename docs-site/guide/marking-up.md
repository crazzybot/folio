# Highlights, notes and bookmarks

Marks are how you keep track of what you've read and what needs another
pass. They're kept in Folio's own folder, never in your documents, and they
follow the text when a document is edited.

## Highlights and notes

1. Select text in a document.
2. Pick one of four colours from the toolbar above the selection, or choose
   **Add note** to highlight it and write a note.
3. Click a highlight later to change its colour, edit its note or remove it.
   **×** at the top right of its popover, `Esc` or a click elsewhere closes
   it; a note or reply you're writing is kept. `Esc` while you write closes
   only the box you write in, and keeps what you wrote too.

While a highlight's popover is open, its passage is underlined in the accent
colour. If the popover covers text you want to read, drag it by its top row
(the space beside the buttons). It stays there while the agent's answers and
edits change the text around it. The note on a document moves the same way,
by its title.

`⇧⌘H` / `Ctrl+Shift+H` highlights the selection in the last colour used.

To note a whole section (a paragraph, list item, table or code block), hover
it and click the note button in the margin.

### Screenshots

A note can show what you see: the running app, a design, an error. Take a
screenshot with your system's own tool, then paste it (`⌘V` / `Ctrl+V`) in
the box you write in, or drop an image file on it. It works in a note, a
reply, the note on a document, the message box of **Send**, and **Messages**.

- Each screenshot shows as a thumbnail under the text, with **×** to
  remove it. Click it to see it at full size.
- They're numbered **Image 1**, **Image 2** and so on: use the number in
  your text to point at one. The agent sees the same numbers.
- A note, reply or message can have up to 5: PNG, JPEG, WebP or GIF.
  Folio scales a large one down to 2000 pixels on its longer side.
- Saved without any words, the note says "See the image."
- A closed note shows a small picture icon with how many it has.

When the clipboard has text as well as a picture, as when you copy from a
spreadsheet, the text is pasted. The [live demo](https://crazzybot.github.io/folio/demo/)
doesn't take screenshots.

[What the agent receives](./review-loop#what-the-agent-receives) says how
an agent gets them.

### Several notes on one passage

A passage can have more than one conversation: an agent may leave two notes
on it, or you may want to ask about something else. Click **+** (**New
thread**) in the highlight's popover to start another one on the same text.
Close it without writing anything and it goes away again.

When a passage has several notes, its popover shows one at a time, with
**‹ 2 of 3 ›** to move between them. Clicking the passage opens the newest
one that isn't resolved. The margin icon shows how many notes there are,
in the state of the one that needs you most. A colour picked in the popover
applies to the whole passage, and the bin removes only the note that's open.

### Where notes are shown

Choose with the notes button in the document bar, right of the outline button: its
icon shows the current mode. Or press `⌥⌘N` / `Ctrl+Alt+N` to go to the next
one. In the desktop app, they're also under **View → Notes**.

- **Beside** (the default): each note is a card in a column to the right of
  the text, level with its passage. Cards that would overlap move down a
  little; where there are too many, some collapse to one line, then to a row of
  icons, those already addressed first. Hover a line or an icon to read its
  note, or click it to open it. Notes whose passage is gone are in a row labelled **Passage changed**.
  Click
  a card, or its highlight, to open the whole conversation in the card, with
  everything the popover has: colour, edit, reply, send, resolve. `Esc` or a
  click elsewhere closes it. A new note is written in a card there too. When the window is too narrow for the column,
  notes are shown inline, and the menu says "Shown inline: widen the window".
  Hiding the document list makes room; a pinned outline gives way to the
  notes column on its own.
- **Inline**: each note is in the text, under its passage.
- **Icons**: only an icon in the margin, which shows where the note is in the
  review. Click it, or the highlight, to read the note. Printing in this mode
  leaves the notes out; in the other two, they're printed under their
  passages.

A note with replies shows the latest message, with who wrote it and when.
The line under it starts with the first message and says how many there are,
such as "On “Why a folder…” · 4 messages", with **New** while some are
unread.

### Where a note is in the review

The bottom row of a note's popover says where the note is, with its icon:

- **Not sent**: it goes with the next notes you send. Edit it as much as
  you like until then.
- **Sent**: you sent it, and the agent hasn't answered yet. Editing it
  makes it **Not sent** again, so the new wording goes with the next round.
  **Mark not sent** sends it again as it is, and **Resolve** drops it.
- **Waiting on your answer**, with a solid blue **?** icon: the agent asks you
  something, in its own question or decision, or in its reply to your note.
  **Reply** to it, or **Resolve** it. See
  [Questions from the agent](./review-loop#questions-from-the-agent).
- **Answered by …**: the agent replied without changing the document,
  saying why it left the text as it was. **Reply** to it, or **Resolve**
  it. It isn't sent again until you reply.
- **Comment from …**: the agent's own comment, with nothing to answer.
- **Addressed**: the agent says it changed the document for it.
  **Resolve** it, or **Reply** to say what's still missing: your reply
  goes with the next round.
- **Resolved**: you closed it. It leaves the document when you close its
  conversation: see [Resolved notes](#resolved-notes). Until then,
  **Unresolve** puts it back where it was, **Addressed** for example. To
  take it up again, **Reply**.

**Reply** shows only when the agent spoke last. Until it answers, you edit
your note or your latest reply instead.

**Not for the agent**, the lock at the right of that row, keeps a note
out of the review: it's never sent to the agent and has no state. The lock
is also under a note while you write it, so a new note can stay yours from
the start. A highlight without a note is yours too,
unless you click **Send to agent** in its popover. [Reviewing specs with a coding agent](./review-loop)
explains the rounds.

### Resolved notes

The document shows only the notes you're not done with. A resolved note and
its highlight are hidden, so the text shows what still needs you. If the
passage has another note that isn't resolved, it stays highlighted for that
one, and its popover still has the resolved conversation, under
**‹ 1 of 2 ›**.

- **See one again.** In the [Marks view](#the-marks-view), pick **Resolved**
  in the filter and click the note. The document shows its passage with the
  conversation open, and hides it again when you close it.
- **See them all.** Turn on **Show Resolved Notes** in the notes menu of the
  document bar. Resolved notes are then shown faded, in every document,
  until you turn it off. In the desktop app, it's also under **View →
  Notes**.

## A note on the whole document

The note button in the document bar (a page with a speech bubble), beside the
bookmark, opens a note on the
document as a whole: an overall comment and a status to ask for, such as
`accepted` or `rejected`. It works as a highlight's note: the same bottom
row with **Not for the agent**, and replies under it. **Save** waits until you change
something; `Esc`, **×** or a click elsewhere also saves what you changed. With **Not for the agent** on, the comment is never sent, but a status you
ask for still is. Changing the comment or the status makes the note **Not
sent** again. In the **Status** list, the document's own status is marked
**(current)**: pick it to leave the status as it is. Until the document has
the status you asked for, the list shows your request, and a line under it
says so: "Asked for **Accepted** · the document is **Draft**". Once the
agent has answered, **Send** sends that request again.

The note is shown above the text, under the document's status. Once the
document has the status you asked for, that status is no longer sent, and
it has a **New** label until you open the note. A dot on the note's icon,
and on the document bar's note button, means the agent replied and you haven't
read it yet. A resolved note isn't shown there; it stays in the **Marks**
view.

## Bookmarks

Bookmark the open document with the document bar's bookmark button (`⌘D` /
`Ctrl+D`), or a section with the button beside a heading on hover.
**Bookmarks** in the title bar, beside **Recent**, lists them all and
opens each one.

**Marks** in the document bar lists the open document's notes, highlights
and bookmarked headings by section, with the notes waiting on you marked.

## The Marks view

The sidebar's **Marks** tab lists the marks of every document in the
workspace, grouped by document. Filter it to bookmarks, or highlights and
notes, or by note state. When an agent wrote notes, **From** picks yours
(**You**) or its own (**The agent**), and **Needs your attention** lists
the notes where the agent wrote last and you haven't answered or resolved
yet. **Only the open document** narrows it to the
document you're reading. The filters you pick show as chips under the
filter box: × on a chip removes it, **Clear** removes them all. Click a mark to go to it: a highlight opens with
its popover, and the note on a document opens at the top of the document,
with its editor open.

The **Documents** list shows how many highlights each document has, and
the outline how many each section has. Resolved notes aren't counted, as
the **Marks** view hides them until you pick **Resolved**; a document's
hover card still mentions them ("2 highlights · 3 resolved"). A blue pill
before the count, such as **?2**, shows the agent's questions waiting on
your answer, and the hover card says "2 questions for you". A blue speech
bubble shows that the agent replied or left a note you haven't opened yet
(see [New replies](./review-loop#replies)).

## When a passage is deleted

A highlight whose text is no longer in the document isn't deleted.

A note stays in its section: when an edit rewrites or removes the passage,
the note's icon moves beside the heading of the section the passage was in,
with a dashed outline. If several notes lost their passage in one section,
their icons are shown one under another. Click one to see the old passage, struck through,
above the conversation. If that section's heading is gone too, the note
goes to the heading above it.

Highlights without a note, and notes whose section is gone, are listed
above the text under **Not found in the current text**, one line
each: its colour, its note's state, the start of the passage, struck
through, then the start of your note. A dot
means the agent replied and you haven't read it yet. Click it to open its
popover: read the conversation, reply, **Resolve** it, or remove it with the
bin.

Resolved notes and highlights without a note are counted at the end, such
as **2 more**; click to show them. Further down the document, the summary
line at the top of the view counts the notes not found, such as **2 notes
not found**: click it to see them. In the **Marks** view, these highlights
say **Not found in the current text**, and clicking one opens it above the
document.

## When documents move

A document moved or renamed without edits keeps its marks. Otherwise its
marks are listed under **Missing documents** in the Marks view, where you can
move them to another document or delete them. Nothing is deleted on its own.
With a folder focused, only that folder's missing documents are listed; a
line under them says how many are in other folders, with **Show All
Documents**.

If you moved or renamed the whole folder you open in Folio, its marks are
still with the old place. In the desktop app, open **Settings → Stored
data**, choose **Manage…**, then **Locate…** on the folder
([Stored data](../reference/settings#stored-data)).

After you switch git branches, a document that exists only on another branch
is listed under **On other branches** instead, with the branch's name. Its
marks stay as they are, and they're back when you switch back.
