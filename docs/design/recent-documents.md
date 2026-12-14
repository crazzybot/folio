# Recent documents: going back to where you were

Status: implemented (2026-12-01); the rows' icon, time and separation
2026-12-13.
Builds on [reading-position.md](reading-position.md) (the reading
position, kept by its text) and [reads.md](reads.md) (when a document
counts as read).

Reviewing a spec often means keeping three or four documents in hand: the
spec, the ADR it cites, the plan. Tabs would do it, but bring their own
clutter. Back only goes back in order. The Recent menu lists the
documents read lately, and each opens where the reader left it.

Restoring the position on every open was tried first and felt surprising:
clicking a document in the list means "open it", not "go back to it". So
returning is something the reader asks for: Back/Forward, or Recent.
Everything else opens at the top, or at what it points to.

## Decisions

| Question | Decision |
|---|---|
| Where | A clock button beside Back and Forward, opening a menu (the header menus' `useMenuButton`, in rows). Not a sidebar section: it would take room from the folder tree all the time |
| Shortcut | `⌃Tab` / `Ctrl+Tab`, also **Go → Recent Documents…** in the desktop app. `⌘E` is Open in Editor; `⌃Tab` is VS Code's recent-files list and doesn't type anything in a note. Pressed again while the menu is open, it goes down the list. The browser keeps it for its tabs, so the live demo has the button only |
| Which documents | Those shown for 3 seconds with the window focused, the rule that marks a document read (`useWhenShown`, shared with reads). Documents clicked through on the way stay out. Not the read records themselves: the first run records every document as read |
| Order | The document read last first. Leaving one keeps where it was left without moving it. The one shown isn't listed |
| How many | 15 listed (16 kept, the shown one being left out) |
| A row | Two lines. The document's icon (its status, or the Markdown mark, as in the Documents list), the title, the changed dot when it changed since it was read, and when it was read. Under them, the folder and file name ("docs/specs/retries.md"; the folder is shortened first) and the heading of the section the reader was in ("§ Retry policy"). ✕ removes it (←/→ to reach it) |
| Between rows | A thin line. Rows told apart only by the highlight under the pointer read as one long text |
| When it was read | When it was last on screen: noted as it counts as read, and again on leaving it. "just now", "5 min ago", then the time today, then the day, as replies show it. Listed documents only clicked through keep their time, so the times follow the list's order. Documents listed before Folio noted it show no time until they're read again |
| Opening one | Navigates with `state: { returning: true }`; App passes the kept position to the viewer, as for Back |
| Where it's kept | `storage.ts` (the desktop's view state, localStorage in the browser), one key for all workspaces, the last 10 workspaces used. Not `workspaceMemory.ts`: its 50 workspaces of lists would outgrow the 64 KB the desktop keeps for a value |
| When it's saved | On leaving a document, and half a second after scrolling stops. Not on `pagehide`: the main process drops messages from a page that's closing (its frame is gone, so the sender check fails), and loosening that check isn't worth it |
| Starting the app | The document last shown opens where it was left (`returning`) |
| Deleted or renamed documents | Not listed (their id is gone); they drop off the end in time |
