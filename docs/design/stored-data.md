# Stored data: seeing and removing what Folio keeps

Status: implemented (2026-12-14)

Builds on [marks.md](marks.md) (the marks records), [reads.md](reads.md)
(read history and snapshots), [messages-history.md](messages-history.md)
(messages) and [git.md](git.md) (documents on other branches).

Folio keeps the user's notes, read history and messages in `~/.folio`, for
every folder it was ever opened on. Nothing shows what's there, and most of
it never goes away: a project that was deleted, a worktree that was merged
and a document that was renamed all leave their records behind. The copies
of the versions read hold the documents' text, so the text of a deleted
document can stay on the computer too.

This adds a place in Settings that shows what's kept, by folder, and
removes what the user picks. It's mostly for tidiness and privacy: the
records are small, and disk space is rarely the reason.

## Decisions

| Question | Decision |
|---|---|
| Where | A **Stored data** section in Settings, with a page of its own inside the dialog (§2). Decided 2026-12-14: the folders listed in the section itself would bury the other settings |
| What can be removed | All of a folder's data at once, or only that of its deleted documents (§3). Decided 2026-12-14: choosing by kind (notes, read history, messages) is harder to explain, and a folder left with only its notes would need more stored data to stay listed |
| Notes on deleted documents | Removed with the rest of their data, counted and named in the confirmation (§3). Decided 2026-12-14 |
| Where removed data goes | To the Trash, in one folder, so it can be put back; or deleted for good, as a separate choice in the confirmation (§4). Decided 2026-12-14: the Trash alone leaves the notes and the documents' text on the disk until it's emptied |
| Automatic cleanup | None. Folio removes marks, read history and messages only when the user asks. Settings mentions the folders not found and not used for 90 days (§2). Decided 2026-12-14: a folder can be missing only for a while, so Folio says it and leaves the choice to the user |
| The open folder | Only its deleted documents' data can be removed (§5). Decided 2026-12-14: for the rest, the user opens another folder first |
| A folder that moved | **Locate…** gives its data to the new place (§7). Asked for 2026-12-14, after trying the page: a folder not found is often a renamed one, and removing its notes was the only thing to do with it |
| Stored format | Unchanged: no new fields, nothing to migrate |

## 1. What's kept

| In `~/.folio` | What | Whose it is | Removed today |
|---|---|---|---|
| `marks/` | Highlights, notes with their replies, bookmarks | A document, by its full path | One document at a time, under **Missing documents**, in the open folder |
| `reads/` | Which versions of each document were read | A document, by its full path | Never |
| `reads/workspaces.json` | The folders opened, and when first | A folder | Never |
| `snapshots/` | The text of the versions read or sent | Every record that points at it | When Folio starts, once nothing points at it |
| `images/` | The screenshots on notes, replies and messages ([note-screenshots.md](note-screenshots.md)) | Every record that points at it | When Folio starts, once nothing points at it and it's a day old |
| `requests/` | Messages to agents and their answers | The folder they were sent from | One conversation at a time, in the open folder |
| `agents/`, `bin/` | Files of running review loops, and the script they wait with | Folio itself | By Folio |

The page covers the first six. `agents/` and `bin/` are working files, not
the user's data: they count in the total and can't be removed here.

Settings, the window's state and **Open Recent** aren't in `~/.folio`, and
the page leaves them alone.

## 2. The page

**Settings** gets a **Stored data** section, desktop only: one line with
the total ("4 folders · 1.6 MB") and **Manage…**. The button opens the page
inside the Settings dialog, with a back arrow. The list can be long, and
would bury the other settings if it were in the section itself.

When a folder isn't found and hasn't been used for 90 days, the section has
a second line: "2 folders not found, last used over 90 days ago". It's only
there, with no badge or notification: nothing is wrong, and nothing is
urgent. A project deleted yesterday isn't mentioned yet, unless it was last
used months ago. A folder on a drive that isn't connected is never
mentioned.

**Last used** is the latest time in the folder's own data: a document read,
a mark made or changed, a message sent or answered, or when it was first
opened. Nothing new is stored for it.

```
 ‹ Stored data                                                  ×
 Folio keeps your notes, read history and messages in ~/.folio.
 1.6 MB                                            [Show in Finder]

 folio                                                       Open
 ~/Development/folio
 12 notes · 190 documents read · 8 messages · 1.1 MB
 4 deleted documents, 2 notes            [Remove deleted…]

 folio-old-worktree                              Folder not found
 ~/Development/folio-old-worktree
 3 notes (1 not resolved) · 85 documents read · 310 KB
 Last used 2 September                       [Locate…]  [Remove…]

 Other documents
 Not in a folder you opened in Folio
 2 notes · 12 KB                                        [Remove…]
```

- **A row is a folder** that was opened in Folio (`reads/workspaces.json`)
  or that messages were sent from. The open folder comes first, then those
  not found, then the rest by name.
- **A document counts once**, in the innermost of those folders that
  contains it. With both `~/notes` and `~/notes/guides` opened before,
  a note in `guides` belongs to `guides`, so removing `~/notes` doesn't
  take it.
- **Other documents** holds the records in none of them, such as notes an
  agent left on a file in a folder never opened in Folio.
- **Notes** are highlights with a note and notes on documents. Highlights
  without one and bookmarks are counted apart, when there are any.
- **The size** of a row includes the snapshots and screenshots only that row uses. One
  shared by several rows counts in the total only.
- **Files Folio can't read** (damaged, or written by a newer version) get a
  line at the foot: "2 files Folio can't read". They're never removed here,
  since Folio can't say what's in them. The user can delete them by hand,
  from **Show in Finder**.

### Not found isn't deleted

A folder can be missing because it's on a drive that isn't connected, or
because it was moved. So the page says **Folder not found**, never
"deleted", with when it was last used. Nothing is selected for the user.
When the path is on a drive that isn't there (`/Volumes/…`, a drive
letter), it says **Drive not connected**.

A document counts as deleted only when all of this holds:

- its folder in Folio is there;
- the file itself isn't. Any other error, such as no permission, counts as
  there;
- it isn't on another local branch, checked as the Marks view does
  (`filesOnOtherBranches`, at most 50 branches).

A renamed document is "deleted" under its old name. If it has marks, they
may still be moved from **Missing documents** in the Marks view. The
confirmation says so. For a whole folder, there's **Locate…** (§7).

## 3. Removing

**Remove…** on a folder removes everything in its row: marks, read history,
messages, and its entry in `workspaces.json`. If the folder is opened
again, it starts as a new one: every document counts as read at its current
version, and there are no notes.

The entry has to go with the read history. If it stayed, Folio wouldn't
record that first state again, and every document would show as new.

**Remove deleted…** removes the marks and read history of the deleted
documents in that folder, notes included. The folder's messages and its
other documents stay.

Both ask first, and say what goes. Notes the user wrote come first, since
they're the only part that can't be made again:

```
 Remove Folio's data for folio-old-worktree?

 3 notes, 1 of them not resolved
 Read history of 85 documents
 5 messages to agents

 The documents themselves aren't touched. From the Trash, the data
 can be put back.

 [Delete for Good…]                       [Cancel]  [Move to Trash]
```

**Cancel** is the default button. For deleted documents, the dialog counts
the notes too, and lists the documents they're on by name, the first ten
and then "and 3 more".

There's no **Remove all**: a single click that takes every note ever
written is a risk with little use.

## 4. To the Trash, or for good

**Move to Trash** is the main choice. The files go to the Trash together,
in one folder named "Folio data - folio-old-worktree - 2026-12-14", laid
out as `~/.folio` is. To put them back, the user quits Folio and copies the
files into `~/.folio`. Emptying the Trash removes them for good.

The snapshots and screenshots that nothing points at any more go with them.
Those still used by another folder stay.

**Delete for Good…** is for data that shouldn't stay on the disk. It takes
the same files, without the Trash, and asks once more, since there's no way
back: "Delete for good? 3 notes and the read history of 85 documents can't
be put back." **Cancel** is the default there too.

**If the Trash can't be used** (some Linux systems and network home
folders), nothing is removed: the files are put back and the page says why.
Folio never deletes for good in its place; the user can still choose
**Delete for Good…** themselves.

**If Folio is stopped halfway**, the files are in a `removing-…` folder in
`~/.folio`. The next start puts them back, except where a newer file has
taken the place of one: the older one then goes to the Trash, or stays in
its folder when the Trash can't be used, so no note is lost. When deleting for good, the folder is renamed
`deleting-…` once it holds all the files, and the next start finishes
deleting that one instead.

`workspaces.json` is shared by every folder, so it's rewritten, not moved,
and that happens first. Stopped just after, Folio has only forgotten that
it saw the folder, and no note is lost.

## 5. What's in use

- **The open folder** can't be removed whole, nor can one inside it: its
  notes are on screen, and its read history would be recorded again at
  once. **Remove deleted…** works. To remove the rest, the user opens
  another folder first.
- **A folder where an agent is in a review loop** can't be removed until
  the loop ends. That includes a loop on a folder inside it or around it:
  its notes reach the agent too. The row says "Claude Code is in a review loop here".
- **Something changed since the page was shown.** An agent may reply while
  the confirmation is open. Folio checks each file again just before it
  moves it. One that changed, or whose document is back, is kept, and the
  page says "1 document was kept: it changed meanwhile".

After a removal, every window updates its marks, read dots and messages.

## 6. Who can remove

Only the user, from this page. The MCP server gets no tool for it, and an
agent isn't told the page exists. The page sends the main process a row to
remove, never a path or a file name: the main process works out the files
itself, and only ever moves files it recognises inside `~/.folio`.

## 7. A folder that moved

Everything in `~/.folio` is kept by full path, so a folder that's renamed or
moved loses its notes: the old place isn't found, and the new one starts
empty. **Missing documents** can't help, since it only knows the open
folder.

**Locate…**, on a folder that isn't found (or whose drive isn't connected),
asks where the folder is now, then says what it found there:

```
 Move Folio's data for pocket-notes to this folder?

 ~/projects/pocket-notes-v1

 All 3 documents are in this folder.

 2 notes, 2 not resolved
 1 bookmark
 Read history of 3 documents

 It's added to what Folio already has for this folder. The
 documents themselves aren't touched.

                                        [Cancel]  [Move Data]
```

When none of the documents are there, it asks "Is it the right one?", and
**Cancel** is the default: once merged, two folders' data can't be told
apart.

**What moves:** marks, read history, messages and the folder's entry in
`workspaces.json`, by each document's place in the folder. Folders inside it
that were opened in Folio move with it.

**When Folio already has data for the new place**, because it was opened
there since, both are kept:

- **Marks** are merged as when a missing document's marks are moved
  (marks.md).
- **Read history**: the latest real read counts. The version recorded when
  the new place was first opened doesn't, since nobody read it, and it would
  hide what changed since the last real read.

**A document that isn't in the new place**, because it was also renamed or
deleted, has its data moved all the same. Its notes then show under
**Missing documents** once the folder is opened, where they can be moved to
a document.

Each record is written in its new place before the old one goes, so if Folio
is stopped halfway, **Locate…** can be used again for the rest. A record
whose new place holds a file Folio can't read stays with the old folder, and
the page says so.

## 8. Implementation

- `packages/core/src/storedData.ts`: the list of rows from a data folder,
  and what a removal takes. It deletes nothing itself, so the rules can be
  tested without a Trash. The types the page needs are in
  `storedDataTypes.ts`, without Node.
- `packages/core/src/storedData.ts`: moving the files, putting them back, what a
  start finishes, and the confirmations' words. The Trash is an argument,
  so it's tested without Electron.
- `MarksStore`, `ReadsStore`: take records out through each store's queue,
  so a removal never crosses the app's own write. Collecting snapshots
  moves into the same queue as recording a read, which saves the snapshot
  before the record that points at it.
- `MarksStore.relocate`, `ReadsStore.relocate` and `relocateRequest`: one
  record to its new place, for **Locate…** (`planMove` in the core,
  `moveStored` in the desktop app).
- `desktop/src/main.ts`: `stored:list`, `stored:remove` and
  `stored:locate`, showing the
  confirmations (native dialogs, as for **Delete conversation**) and the
  Trash (`shell.trashItem`).
- `frontend/src/components/StoredDataPage.tsx`, opened from
  `SettingsPanel.tsx`; its words are in `frontend/src/storedData.ts`.
- Live demo: no section. Its marks are in the browser.
- User docs: a section in `docs-site/reference/settings.md`, and the answer
  on backups in `docs-site/faq.md`.

### Tests

On a made-up data folder, never the real one:

- nested folders: removing the outer one keeps the inner one's records;
- a snapshot shared by two folders stays until the second is removed;
- Settings mentions a folder only when it's both not found and not used
  for 90 days, and never when its drive is missing;
- a missing drive, a file without permission and a document on another
  branch don't count as deleted;
- a record changed between the list and the removal is kept;
- unreadable and newer-version files are never taken;
- the Trash failing, and a stop halfway, lose nothing, and never turn into
  deleting for good;
- a stop while deleting for good is finished at the next start;
- a removed folder opened again shows no document as new;
- a located folder keeps its notes, reads and messages, merged with what was
  there, and a document edited after the move still shows as changed.

## Not doing

- **Cleanup by age**, or any removal Folio starts by itself.
- **Moving marks** to one renamed document here: the Marks view does it.
- **Finding a moved folder by itself.** The user knows where it went; a
  guess could mix two projects' notes.
- **Export.** A folder moved to the Trash can be kept as a copy.
