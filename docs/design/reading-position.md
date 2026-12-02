# Reading position: Back returns to where the reader was

Status: implemented (2026-12-01).
Builds on [notes-column.md](notes-column.md) §4 (keeping the text at the
middle of the view while the layout changes under it).

Folio kept a scroll offset on a history entry only when a link in the
document was followed. Leaving a document any other way (the document
list, the Marks view, a reply in the status bar, a search result) saved
nothing, so **Back** opened it at the top. And a scroll offset isn't a
place in the text: notes shown inline, the notes column, a resized
window or Mermaid diagrams drawn after the page change the document's
height, and the same offset shows another passage.

## Decisions

| Question | Decision |
|---|---|
| What's kept | The text at the middle of the view: its offset in the document's text (`textModel.ts`, which leaves out inline notes and other added content), the 40 characters from there, and how far it was from the middle. The same anchor `viewAnchor.ts` keeps for the open document, in a form that outlives the DOM |
| When | As the reader leaves a history entry, however they leave it. Pushes go through `go` in `App.tsx`, which asks the viewer first. Back/Forward are heard by a `popstate` listener added as the app loads, before the router's: the router's update renders the next entry at once, so a later listener finds the old document gone. Following an in-document anchor is remembered by the viewer before it scrolls |
| Where | In memory, by history entry (up to 200). Not in `history.state`, since Back has already moved to the next entry when it's heard |
| Back/Forward | Return to where that entry was left. An entry with nothing kept (the first one, after a reload) opens at its anchor, else at the top |
| Opening a document | From the list or a link: at the top, or at the link's anchor. A mark, reply or search result: at what it points to. Returning to a document is what Back, and the Recent menu ([recent-documents.md](recent-documents.md)), are for; restoring on every open was tried and felt surprising |
| The document changed | The kept text is looked for at the same offset, else at its nearest occurrence (text added or removed above it), else the same offset is used |
| Layout settling | Diagrams and images finish drawing after the text and push it down. For 1.5 s after a return, a resize of the document brings the text back, until the reader scrolls, clicks or types. Inline notes are placed with `keepScrollAnchor`, which holds the text already |
