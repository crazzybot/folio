# App shell

Everything around the document: `App.tsx`, routing and history, the
sidebars (document list, **Marks** view), the document bar and its
toolbar, drop-downs and menus, the status bar, settings, and the view
preferences the app remembers. Design docs:
[document-bar.md](../design/document-bar.md),
[document-toolbar.md](../design/document-toolbar.md),
[outline-dropdown.md](../design/outline-dropdown.md),
[marks-dropdown.md](../design/marks-dropdown.md),
[notes-column.md](../design/notes-column.md),
[inline-notes.md](../design/inline-notes.md),
[recent-documents.md](../design/recent-documents.md),
[reading-position.md](../design/reading-position.md),
[workspace-name.md](../design/workspace-name.md),
[live-demo.md](../design/live-demo.md). If this file grows past the size
limit, it's split into this and `document-view.md` (see
[agent-layer.md](../design/agent-layer.md)).

## Files

| File | Names worth knowing |
|---|---|
| `frontend/src/App.tsx` | `AppRoutes`, `AppInner` |
| `frontend/src/components/DocumentList.tsx` | `DocumentList` |
| `frontend/src/components/MarksPanel.tsx` | `MarksPanel` |
| `frontend/src/components/SettingsPanel.tsx` | `SettingsPanel` |
| `frontend/src/components/useDropdown.ts` | `useDropdown` |
| `frontend/src/components/useMenuButton.ts` | `useMenuButton` |
| `frontend/src/components/useToolbarFold.ts` | `useToolbarFold` |
| `frontend/src/useDesktopHistory.ts` | `useDesktopHistory` |
| `frontend/src/storage.ts` | `getItem`, `setItem` |
| `frontend/src/workspaceMemory.ts` | `recallForWorkspace`, `rememberForWorkspace` |
| `desktop/src/main.ts` | `buildMenu`, `updateSettings`, `settingsView`, `assertTrustedSender`, `openWorkspace` |
| `desktop/src/settings.ts` | `normalizeSettings`, `DEFAULT_SETTINGS`, `Settings` |

Around them, one module each: `frontend/src/folderFocus.ts` (Focus on
Folder), `frontend/src/useMetaFilters.ts` and `frontend/src/metaFilter.ts`
(status and tag filters), `frontend/src/documentTree.ts` (the folder
tree), `frontend/src/readerPrefs.ts` (width, font size, where notes show),
`frontend/src/recentDocuments.ts`, `frontend/src/readingPosition.ts`,
`frontend/src/theme.ts`, and in the main process `desktop/src/viewState.ts`
(`view-state.json`), `desktop/src/windowState.ts`, `desktop/src/recent.ts`
and `packages/core/src/settings.ts` (the parts of `settings.json` the MCP
server reads too). The toolbar's drop-downs: `Outline.tsx`,
`MarksDropdown.tsx`, `BookmarksMenu.tsx`, `RecentMenu.tsx`,
`DisplayMenu.tsx`, `NotesMenu.tsx`, `MoreMenu.tsx` in
`frontend/src/components/`.

## How data flows

```
URL /doc/<id>#<heading>  (react-router; useDesktopHistory mirrors Back/Forward to the menu)
  → AppInner: documents (useDocuments), marks (useMarks), reads, git, agents, filters, focus
      sidebar: DocumentList | MarksPanel (SidebarTabs)
      document bar: Breadcrumb, toolbar buttons → drop-downs (useDropdown / useMenuButton)
                    folded into ⋯ (useToolbarFold) on a narrow window
      MarkdownViewer, SendNotesDialog, SettingsPanel, the status bar (LivePill, branch, messages)

Menus: buildMenu (main) → "find:command" <name> → onFindCommand handlers in App.tsx
Settings: SettingsPanel → "settings:set" → updateSettings (only editable keys) → normalizeSettings
          → settings.json → "settings:changed" to every window
View prefs: storage.ts → localStorage, mirrored to view-state.json by the main process
```

## Rules

- **`App.tsx` wires, components draw.** New state with logic goes in a
  hook or a module of its own (`useX.ts`, `x.ts`) with a test; `App.tsx`
  passes it down. It's already 2,000 lines.
- **Every IPC handler checks its sender first:** `assertTrustedSender` in
  an `ipcMain.handle`, `isRendererUrl` in a synchronous `ipcMain.on`.
  Menus and settings included.
- **Settings are validated on the way in and on load** (`normalizeSettings`);
  `updateSettings` accepts only the keys listed as editable. A new setting
  is added to both, with a default.
- **Remembered per workspace** goes through `workspaceMemory.ts`, not a
  bare `storage.ts` key, so two workspaces don't share a focus or filter.
- **CSS uses the design tokens** in `frontend/src/index.css`; components
  use CSS modules.
- **`aria-label`s are selectors.** `scripts/media/` records the site's
  video by them: check `scripts/media/*.mjs` before renaming one.
- **Shortcuts are written macOS first:** `⌘F` / `Ctrl+F`, in labels and
  tooltips.

## Recipes

**A new toolbar button with a drop-down:**

1. A component in `frontend/src/components/` with its CSS module, using
   `useDropdown` (or `useMenuButton` for a menu).
2. `App.tsx`: the button in the document bar, and an entry in the fold
   order for `useToolbarFold`, with its icon for the ⋯ menu.
3. A shortcut: a menu item in `buildMenu` that sends a `find:command`, and
   its handler in `App.tsx`.
4. The user docs (`docs-site/`) and `CHANGELOG.md`.

**A new setting:**

1. `desktop/src/settings.ts`: the field, its default, and its validation in
   `normalizeSettings`. If the MCP server needs it, the parsing goes in
   `packages/core/src/settings.ts`.
2. `desktop/src/main.ts`: add it to `updateSettings`' editable keys and to
   `settingsView`.
3. `frontend/src/desktop.d.ts`: `DesktopSettings` and the `set` patch type.
4. `SettingsPanel.tsx`; the demo has no settings panel.

## Traps

- **The demo has no main process.** No menus, settings, agent panel or git;
  `IS_DEMO` in `frontend/src/demo/links.ts` and `window.markdownApi` being
  undefined decide what shows. Try a shell change in the demo too.
- **History is the router's.** Opening a document pushes an entry; use
  `replace` when it shouldn't be a step for Back (the first document
  opened at launch, a redirect).
- **The status bar counts within the focused folder.** A new count must
  follow `useFolderFocus` too, or it disagrees with the list.
- **The window can be narrow** (768px and below: the list is a drawer).
  A new panel or column needs a narrow layout.
