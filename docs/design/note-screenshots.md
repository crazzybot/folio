# Screenshots on notes

Status: implemented (2026-12-24).

Builds on [marks.md](marks.md) and [document-notes.md](document-notes.md)
(notes), [review-notes.md](review-notes.md) (what the agent reads),
[request-answers.md](request-answers.md) (messages) and
[stored-data.md](stored-data.md) (what's kept in `~/.folio`).

A note says "this is wrong". Someone building a product with an agent often
needs to show it what they see: the running app, a prototype, a design, an
error. Today they leave Folio and paste the screenshot in the agent's
terminal, away from the passage it's about.

This lets the user paste or drop a screenshot into a note. It's kept with
the note, and the agent sees it with the note's text.

## Decisions

| Question | Proposal |
|---|---|
| How a screenshot gets in | Pasted, or dropped as a file. No capture tool in Folio: the system has one, and Folio then needs no Screen Recording permission |
| Where it can go | On anything the user writes to the agent: a note on a passage, the note on a document, a reply, a message (§1). Decided 2026-12-24: all four, in one release |
| Where it's kept | In `~/.folio/images/`, one file per image, named by its content; the note's record points at it (§3) |
| Size | At most 2000 px on the long edge, scaled down before it's stored (§2). Decided 2026-12-24 |
| How the agent gets it | As an image in the tool's result, and as a file path in the text (§4) |
| Agents adding screenshots | Not now (Later) |

## 1. In the app

- **Paste** (`⌘V` / `Ctrl+V`) with an image on the clipboard, in any box
  where the user writes a note, a reply or a message. When the clipboard
  holds text too, as when copying from a spreadsheet, the text is pasted
  and the image isn't.
- **Drop** image files on the box. Dropped anywhere else, a file does what
  it does today: the desktop app opens it (`useFileDrop.ts`). The box stops
  the event, and the window's "drop to open" overlay doesn't show over it.
- **The hint** under the box says so: "Paste or drop a screenshot".
- **Thumbnails** show under the text, in the box and once saved, in the
  order they were added, side by side, wrapping where the box is narrow.
  Each has **×** on its corner while the text can be edited. A click opens
  the image at full size over the window; `Esc` closes it.
- **Each is numbered** under its thumbnail: "Image 1", "Image 2". The user
  points at one by its number in the text. Every note, reply and message
  counts from 1, and removing one renumbers those after it. There's no
  caption field: the text says it (decided 2026-12-25).
- **On a card** in the notes column, and in an inline note, a small image
  icon with the count follows the text. The thumbnails show when the note
  is open: cards stay as short as they are now, so no more of them
  collapse where notes are crowded (decided 2026-12-24).
- **At most 5 images** on one note, reply or message. A sixth is refused,
  with a line under the box saying why.

### A screenshot with no words

A screenshot can be the whole comment. Saved with no text, the note gets
the text "See the image.", which the user can change (decided
2026-12-24). It says "image" because what's attached may not be a
screenshot (decided 2026-12-25).

The text isn't only cosmetic. A highlight without a note is private and
never sent, and a document's note without text is dropped when it's read,
by the app versions already released too. With a text, none of those rules
change.

## 2. Preparing the image

The page does this before it sends the image to the Folio server:

- It decodes the image, scales it down to **2000 px** on the long edge if
  it's larger, and encodes it again as PNG, or as JPEG when the PNG is over
  2 MB. Encoding it again also removes its metadata, such as a photo's
  location.
- PNG, JPEG, WebP and GIF (the first frame) are accepted. SVG isn't: it's
  markup, not a picture.

Why 2000 px (decided 2026-12-24): Claude reads an image in squares of 28 px, so a 2000 × 1250
screenshot costs about 3,200 tokens. Recent Claude models read up to
2576 px, older ones scale down to 1568 px, and above 20 images in a request
the API refuses any over 3000 px. At 2000 px, the text of a normal app
window on a Retina screen can still be read.

## 3. Storage

### The files

`~/.folio/images/<sha1>.png` (or `.jpg`), written by the Folio server, by
temp file and rename as everything there is. The name is the SHA-1 of the
bytes, as for the snapshots, so the same screenshot on two notes is kept
once.

### In the records

A new optional field on `Highlight`, `DocumentNote`, `Reply` and
`RequestRecord`:

```json
"images": [
  { "sha1": "3f2a…", "type": "png", "width": 2000, "height": 1250 }
]
```

- **`VERSION` stays 1.** The field is optional, and a released app keeps
  the fields it doesn't know on a highlight and a document's note. It shows
  the note without its screenshots.
- The marks store checks each entry (`marks.ts`): a known type, a SHA-1,
  at most 5 entries. The image must be in the folder.
- When two notes on a document are merged (a renamed document's marks
  moved onto another), their images are joined, even past 5.

### Removing

- An image nothing points at is deleted when the server starts, as
  snapshots are, once it's a day old. The day is for an image in a draft
  that isn't saved yet.
- **Stored data** counts a folder's images in its size. Removing the
  folder's data takes the images only it uses, to the Trash or for good.
  **Locate…** has nothing to move: the images aren't named by path.

## 4. To the agent

The text names each screenshot under the note, with its number and its
file:

```
2. docs/spec.md:42 · Toolbar · note 1a2b3c4d
   > The toolbar wraps on small screens.

   The buttons overlap here.

   Image 1: /Users/me/.folio/images/3f2a….png
```

`folio_get_review_notes` and `folio_wait_for_review` then return, after the
text, each image as an MCP image block, with a line of text before it:
"Image 1, note 1a2b3c4d: 3f2a….png". The number is the one the user sees
under the thumbnail, so "Image 2" in their words is the agent's Image 2 too.
The file tells apart those of a note and its replies, which each count from 1.

Both are needed. An image block is seen at once, without another step. The
path is for agents that don't take image blocks, and for **Copy**, which
puts only text on the clipboard. Reading it may ask the user for
permission, since the file is outside the project.

- **At most 5 image blocks in a result**; the others have their path only.
  Claude Code limits a tool's result to 25,000 tokens by default, images
  included. Five of the largest take up to about 19,000 by the count in §2.
- **Only new ones as blocks**: those the user added since the agent's last
  reply on the note. When a thread goes to the agent again, earlier
  screenshots have their path only.
- **Private notes** keep their screenshots to themselves, as their text.
- **The Folio server writes the text, the MCP process adds the blocks.**
  The server gives the list of images with the text, and the MCP process
  reads the files. An older `@crazzybot/folio-mcp` ignores the list, and its
  agent still gets the paths.

The tools' descriptions and the `review` and `review-loop` skills say to
look at a note's screenshots before acting on it.

## 5. Security

- **The upload** is a new route, `POST /api/w/<id>/images`, with the
  workspace's token as the others. Its body is the image, up to 5 MB; the
  other routes keep their 1 MB limit. The server reads the type from the
  first bytes, never from what the page says, and refuses anything that
  isn't PNG or JPEG.
- **Showing it.** `GET /api/w/<id>/images/<sha1>` needs the token too. An
  `<img>` can't send one, so the page fetches the image and shows it as a
  `data:` URL, which the content policy already allows. The policy doesn't
  change.
- **The name is checked** as 40 hex digits before it becomes a path.
- **Messages still load nothing.** Text in a note or an answer can't show
  an image, whatever Markdown it has. Only the `images` field does, and
  only the user's own writing has one: the server refuses it from an agent.

## 6. The live demo

No screenshots: its marks are in the browser's `localStorage`, which a few
images would fill. The hint isn't shown, and pasting an image does nothing.

## 7. Phases

1. **Notes on a passage**: the image store, the routes, the field, the
   editor, and the agent's side (text and blocks). Useful alone.
2. **The document's note and replies.**
3. **Messages**, for feedback on the running app that's about no document:
   the mailbox file and the request carry the field.
4. **Stored data**, the user docs and the skills.

All four phases ship in one release (decided 2026-12-24).
`@crazzybot/folio-mcp` is released with it, for
the image blocks.

## Tests

- The store: a wrong type, a bad name, a sixth image and one that isn't in
  the folder are refused; an image shared by two notes stays until both
  are gone; one stored less than a day ago is never collected.
- A record with `images` comes back whole after a change to its note.
- The text of a round with images on a note and its replies, each numbered
  from 1, and with more than 5 images; blocks only for what's new since the agent's last reply.
- The routes: no token, a body over the limit, an SVG named `.png`.
- In the app, by hand: a paste from the system's capture, a drop on the box
  and a drop beside it, at both themes.
- In Claude Code: a round with 5 large screenshots. Its docs don't say what
  happens to a result with images over the limit. Tried 2026-12-24 with
  Claude Code 2.1.358: results of 5 and of 8 images of 2000 × 1500 px were
  seen whole.

## Later

- **An agent's screenshots** on its replies: "here's how it looks now".
- **Drawing on a screenshot**: an arrow, a box. The system's own tools do it
  before the paste.
- **Dropping an image on the text** to start a note there.

## Built

2026-12-24, all four phases on `feat/note-screenshots`. The image files are
in `packages/core/src/noteImages.ts`, the box every editor shares in
`frontend/src/components/Screenshots.tsx`, and the image blocks in
`packages/mcp/src/server.ts`. Claude Code was tried first with 5 and 8 PNGs
of 2000 × 1500 px in one tool result, and saw all of them whole.
