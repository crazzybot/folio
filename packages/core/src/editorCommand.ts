/**
 * editorCommand.ts — How each editor is asked to open a file, at a line when
 * it can take one (docs/design/handoffs.md). Only decides; editor.ts runs it.
 *
 * Paths come from documents and agents' messages, so nothing runs in a
 * shell: a path is an argument of its own, or in a URL. Windows' script
 * commands (`idea.cmd`) only run in a shell, so they aren't run.
 */

import path from "node:path";

export type EditorCommand =
  /** Run and wait for it: it hands over to the editor and exits. */
  | { kind: "run"; command: string; args: string[] }
  /** Start without waiting: it may be the editor itself. */
  | { kind: "start"; command: string; args: string[] }
  /** The editor's own URL scheme. */
  | { kind: "url"; url: string };

/** What the choice depends on, given by the tests too. */
export interface EditorHost {
  platform: NodeJS.Platform;
  home: string;
  exists: (file: string) => boolean;
  env: { PATH?: string | undefined };
}

type LineArgs = (file: string, line: number) => string[];

const goto: LineArgs = (file, line) => ["-g", `${file}:${line}`];
const suffix: LineArgs = (file, line) => [`${file}:${line}`];
const plusLine: LineArgs = (file, line) => [`+${line}`, file];
const lineFlag: LineArgs = (file, line) => ["--line", String(line), file];

interface Editor {
  /** The app's name on macOS, and its command inside the app. */
  app: string;
  inApp: string;
  /** Its command's names on Windows and Linux, without an extension. */
  commands: readonly string[];
  args: LineArgs;
  scheme?: string;
}

const vscode = (app: string, inApp: string, command: string, scheme: string): Editor => ({
  app,
  inApp: `Contents/Resources/app/bin/${inApp}`,
  commands: [command],
  args: goto,
  scheme,
});

const jetbrains = (app: string, command: string): Editor => ({
  app,
  inApp: `Contents/MacOS/${command}`,
  commands: [command, `${command}64`],
  args: lineFlag,
});

/** The editors that take a line; any other gets the file alone. */
const EDITORS: readonly Editor[] = [
  vscode("Visual Studio Code", "code", "code", "vscode"),
  vscode("Visual Studio Code - Insiders", "code", "code-insiders", "vscode-insiders"),
  vscode("Cursor", "cursor", "cursor", "cursor"),
  vscode("Windsurf", "windsurf", "windsurf", "windsurf"),
  vscode("VSCodium", "codium", "codium", "vscodium"),
  { app: "Zed", inApp: "Contents/MacOS/cli", commands: ["zed", "zeditor"], args: suffix },
  { app: "Sublime Text", inApp: "Contents/SharedSupport/bin/subl", commands: ["subl"], args: suffix },
  { app: "BBEdit", inApp: "Contents/Helpers/bbedit_tool", commands: [], args: plusLine },
  jetbrains("IntelliJ IDEA", "idea"),
  jetbrains("IntelliJ IDEA CE", "idea"),
  jetbrains("WebStorm", "webstorm"),
  jetbrains("PyCharm", "pycharm"),
  jetbrains("PyCharm CE", "pycharm"),
  jetbrains("GoLand", "goland"),
  jetbrains("PhpStorm", "phpstorm"),
  jetbrains("RubyMine", "rubymine"),
  jetbrains("CLion", "clion"),
  jetbrains("Rider", "rider"),
  jetbrains("RustRover", "rustrover"),
];

/** `vscode://file/Users/me/a%20b.ts:12`; a Windows drive's colon stays as it is. */
export function editorUrl(scheme: string, file: string, line?: number): string {
  const segments = file.replace(/\\/g, "/").split("/");
  const encoded = segments.map((s, i) => (i === 0 && /^[a-z]:$/i.test(s) ? s : encodeURIComponent(s))).join("/");
  return `${scheme}://file/${encoded.replace(/^\/+/, "")}${line === undefined ? "" : `:${line}`}`;
}

/** On macOS the setting is an app name or the path of an app. */
function macCommand(setting: string | null, file: string, line: number | undefined, host: EditorHost): EditorCommand {
  // -t: the default text editor
  if (setting === null) return { kind: "run", command: "open", args: ["-t", file] };
  const name = path.posix.basename(setting).replace(/\.app$/i, "");
  const editor = line === undefined ? undefined : EDITORS.find((e) => e.app.toLowerCase() === name.toLowerCase());
  if (editor !== undefined && line !== undefined) {
    const apps = setting.startsWith("/")
      ? [setting]
      : ["/Applications", path.posix.join(host.home, "Applications")].map((dir) => path.posix.join(dir, `${editor.app}.app`));
    // Its own command first: VS Code and its forks ask before opening a file from a URL
    const command = apps.map((app) => path.posix.join(app, editor.inApp)).find(host.exists);
    if (command !== undefined) return { kind: "start", command, args: editor.args(file, line) };
    if (editor.scheme !== undefined) return { kind: "url", url: editorUrl(editor.scheme, file, line) };
  }
  return { kind: "run", command: "open", args: ["-a", setting, file] };
}

/** The file `command` names on Windows: as given, or found on the PATH; an executable before a script. */
function findOnWindows(command: string, host: EditorHost): string | null {
  const { join, extname, isAbsolute } = path.win32;
  const dirs = isAbsolute(command) ? [""] : (host.env.PATH ?? "").split(";").filter(Boolean);
  const extensions = extname(command) === "" ? [".exe", ".com", ".cmd", ".bat"] : [""];
  for (const extension of extensions) {
    const found = dirs.map((dir) => (dir === "" ? command : join(dir, command)) + extension).find(host.exists);
    if (found !== undefined) return found;
  }
  return null;
}

function windowsCommand(setting: string, editor: Editor | undefined, file: string, line: number | undefined, host: EditorHost): EditorCommand {
  // Their commands are scripts: the URL scheme needs no shell
  if (editor?.scheme !== undefined) return { kind: "url", url: editorUrl(editor.scheme, file, line) };
  const command = findOnWindows(setting, host);
  if (command === null) throw new Error(`Couldn't find "${setting}" on the PATH.`);
  if (/\.(cmd|bat)$/i.test(command)) {
    throw new Error(`"${setting}" is a script (${command}), which Folio doesn't run. Choose the editor's .exe file instead.`);
  }
  return { kind: "start", command, args: editor !== undefined && line !== undefined ? editor.args(file, line) : [file] };
}

/**
 * How to open `file` (an absolute path) in the editor `setting` names, at
 * `line` when the editor can take one. Null without an editor on Windows and
 * Linux: the default app opens it. Throws a message for the user.
 */
export function editorCommand(setting: string | null, file: string, line: number | undefined, host: EditorHost): EditorCommand | null {
  if (host.platform === "darwin") return macCommand(setting, file, line, host);
  if (setting === null) return null;
  const paths = host.platform === "win32" ? path.win32 : path.posix;
  const name = paths.basename(setting).replace(/\.(exe|cmd|bat|sh)$/i, "").toLowerCase();
  const editor = EDITORS.find((e) => e.commands.includes(name));
  if (host.platform === "win32") return windowsCommand(setting, editor, file, line, host);
  return { kind: "start", command: setting, args: editor !== undefined && line !== undefined ? editor.args(file, line) : [file] };
}
