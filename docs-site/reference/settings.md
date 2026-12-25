# Settings

Open the settings panel with **Folio → Settings…** on macOS or **File →
Settings…** on Windows and Linux (`⌘,` / `Ctrl+,`), or with the gear at the
start of the status bar. It has the appearance, document style,
reading width, font size, smart values (colour chips in code), the sidebar and whether the outline is pinned. In the desktop app it
also has the workspace folder, skipped folders, scan depth, your editor,
custom CSS, review notes, coding agents and [stored data](#stored-data).
A browser tab has the folder, skipped folders, scan depth and review
notes.

## settings.json

Folio keeps the settings its app and its MCP server share in
`~/.folio/settings.json` (`%USERPROFILE%\.folio\settings.json` on
Windows): skipped folders, scan depth, frameworks, review notes, the theme
and the editor. **Open settings.json** at the foot of the settings panel
opens it. Folio applies a change as soon as you save the file, in the app
and in [browser tabs](../guide/review-loop#open-folio-from-the-agent).

The app keeps its own settings, the folder it opens and the agent panel's
review loop, in its data folder. The first time, the shared settings are
copied from there.

| Platform | The app's folder |
|---|---|
| macOS | `~/Library/Application Support/Folio/` |
| Windows | `%APPDATA%\Folio\` |
| Linux | `~/.config/Folio/` |

`~/.folio/settings.json`:

```json
{
  "skipDirs": [".git", "node_modules", ".venv", "…"],
  "maxDepth": null,
  "theme": "system",
  "editor": null,
  "reviewIntroOn": true,
  "reviewIntro": "",
  "frameworks": true
}
```

| Setting | What it does |
|---|---|
| `workspace` | In the app's file: the folder Folio opens. |
| `skipDirs` | Folder names skipped wherever they appear. |
| `maxDepth` | How many folder levels below the workspace are scanned: `docs/guide.md` is depth 1. `null` scans every level. |
| `theme` | `"system"`, `"light"` or `"dark"`. The **Aa** menu sets the same value. |
| `editor` | The editor for **Open in Editor**. On macOS, an app name such as `"Visual Studio Code"` or `"Cursor"`; on Windows and Linux, a command on the `PATH`, such as `"code"`. VS Code, Cursor, Windsurf, VSCodium, Zed, Sublime Text, BBEdit and JetBrains IDEs open at the section or line; others open the file. On Windows, a command that is a script (`.cmd` or `.bat`) doesn't work, except for VS Code and its forks: give the path of the editor's `.exe`. |
| `reviewIntroOn`, `reviewIntro` | **Settings → Review notes**: whether review notes start with instructions for the agent, and their wording. `""` uses the default; `{documents}` stands for the file name or "3 documents". Folio's MCP server reads them too. |
| `agentPanelReviewLoop` | In the app's file. **Settings → Coding agents**: whether each new Claude Code session in the agent panel starts in the review loop, once Folio's plugin is installed. Off by default. |
| `frameworks` | **Settings → Workspace**: whether spec-kit features and OpenSpec changes show as units ([spec-kit and OpenSpec](../guide/spec-kit-and-openspec)). Folio's MCP server reads it too. |

### Skipped folders

The default `skipDirs` covers version control, dependencies, virtual
environments, caches and tool data: `.git`, `node_modules`, `.venv`, `venv`,
`__pycache__`, `.cache`, `.local`, `.tox`, `.nox`, `.mypy_cache`,
`.pytest_cache`, `.ruff_cache`, `.next`, `.nuxt`, `.svelte-kit`, `.yarn`,
`bower_components`, `.terraform`, `Pods` and `.gradle`.

It leaves out `dist`, `build`, `vendor` and `target`, because some projects
keep real documentation there. Add them if yours don't. The **Files** tab
hides them anyway when git ignores them.

### Your editor

With `editor` left at `null`, macOS uses the first of these that's
installed: Visual Studio Code, Cursor, Zed, Windsurf, Sublime Text, BBEdit,
Nova, Typora, iA Writer and MarkText. Otherwise it uses the default text
editor. Windows and Linux use the default app for Markdown files.

## Custom CSS

In the desktop app, **View → Edit Custom CSS…** opens `custom.css` in your
editor. Folio creates it from a commented template the first time. It
applies on top of the chosen document style, and changes show as soon as you
save. Target the document with `.folio-document`; to change only one style,
use `[data-doc-style="book"] .folio-document` (or `default`, `compact`).

## Stored data

In the desktop app, Folio keeps your notes with their screenshots, read
history and messages to agents in its own folder, `~/.folio` (`%USERPROFILE%\.folio` on Windows).
The read history includes the text of the versions you read, so that Folio
can show what changed. It stays there after a document or a whole project is
deleted, until you remove it.

**Settings → Stored data** shows how much there is. When a folder can't be
found and you haven't used it for 90 days, it says that too. **Manage…**
lists the data by folder:

- **Locate…**, on a folder that isn't found, is for one you moved or
  renamed: choose where it is now, and its notes, read history and messages
  move there. They're added to what Folio already has for that folder.
- **Remove…** removes everything Folio keeps about a folder. If you open the
  folder again, it starts as a new one, without your notes.
- **Remove deleted…** removes only the data of documents that were deleted
  from a folder, your notes on them included. A document on another git
  branch doesn't count as deleted.

Folio asks first, and says how many notes would go. **Move to Trash** (the
Recycle Bin on Windows) puts the data there in one folder. To put it back,
quit Folio and copy what's in that folder into `~/.folio`. **Delete for
Good…** skips the Trash and can't be undone. Your documents are never
touched.

You can't remove all the data of the open
folder, or of one where an agent is in a review loop: open another folder,
or end the loop, first.

## What Folio remembers

Between launches, the desktop app remembers the window's size and position,
and how you left the view: the sidebar's width, the folder tree and which
folders are open, whether the outline is pinned, reading width, font size, smart values and the full-text
search toggle. These files sit beside `settings.json` and aren't meant to be
edited by hand.

The live demo remembers the appearance, reading width and font size in your
browser.
