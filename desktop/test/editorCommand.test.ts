import { describe, expect, it } from "vitest";
import { editorCommand, editorUrl } from "../src/editorCommand";
import type { EditorHost } from "../src/editorCommand";

const host = (platform: NodeJS.Platform, files: string[] = [], env: EditorHost["env"] = {}): EditorHost => ({
  platform,
  home: platform === "win32" ? "C:\\Users\\me" : "/home/me",
  exists: (file) => files.includes(file),
  env,
});

const CODE = "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code";

describe("editorCommand on macOS", () => {
  it.each([
    ["Visual Studio Code", CODE, ["-g", "/w/a.ts:41"]],
    ["/opt/Cursor.app", "/opt/Cursor.app/Contents/Resources/app/bin/cursor", ["-g", "/w/a.ts:41"]],
    ["Zed", "/home/me/Applications/Zed.app/Contents/MacOS/cli", ["/w/a.ts:41"]],
    ["Sublime Text", "/Applications/Sublime Text.app/Contents/SharedSupport/bin/subl", ["/w/a.ts:41"]],
    ["BBEdit", "/Applications/BBEdit.app/Contents/Helpers/bbedit_tool", ["+41", "/w/a.ts"]],
    ["WebStorm", "/Applications/WebStorm.app/Contents/MacOS/webstorm", ["--line", "41", "/w/a.ts"]],
  ])("gives %s the line with its own command", (setting, command, args) => {
    expect(editorCommand(setting, "/w/a.ts", 41, host("darwin", [command]))).toEqual({ kind: "start", command, args });
  });

  it("uses VS Code's URL when its command isn't there", () => {
    expect(editorCommand("Visual Studio Code", "/w/a b.ts", 41, host("darwin"))).toEqual({ kind: "url", url: "vscode://file/w/a%20b.ts:41" });
  });

  it("opens the file alone without a line, or in an editor that can't take one", () => {
    const open = (app: string) => ({ kind: "run", command: "open", args: ["-a", app, "/w/a.md"] });
    expect(editorCommand("Visual Studio Code", "/w/a.md", undefined, host("darwin", [CODE]))).toEqual(open("Visual Studio Code"));
    expect(editorCommand("Typora", "/w/a.md", 41, host("darwin"))).toEqual(open("Typora"));
    expect(editorCommand("Zed", "/w/a.md", 41, host("darwin"))).toEqual(open("Zed"));
    expect(editorCommand(null, "/w/a.md", 41, host("darwin"))).toEqual({ kind: "run", command: "open", args: ["-t", "/w/a.md"] });
  });
});

describe("editorCommand on Linux", () => {
  it("gives the path as an argument of its own", () => {
    const file = '/w/a & "b" $(x).ts';
    expect(editorCommand("code", file, 41, host("linux"))).toEqual({ kind: "start", command: "code", args: ["-g", `${file}:41`] });
    expect(editorCommand("gedit", file, 41, host("linux"))).toEqual({ kind: "start", command: "gedit", args: [file] });
    expect(editorCommand("/opt/idea/bin/idea.sh", file, 41, host("linux"))).toMatchObject({ args: ["--line", "41", file] });
  });

  it("leaves the default app to the caller", () => {
    expect(editorCommand(null, "/w/a.md", 41, host("linux"))).toBeNull();
  });
});

describe("editorCommand on Windows", () => {
  const env = { PATH: "C:\\bin;C:\\tools" };

  it("opens VS Code and its forks by URL, without a shell", () => {
    expect(editorCommand("code", "C:\\w\\a & b.ts", 41, host("win32"))).toEqual({ kind: "url", url: "vscode://file/C:/w/a%20%26%20b.ts:41" });
    expect(editorCommand("C:\\x\\cursor.cmd", "C:\\w\\a.md", undefined, host("win32"))).toEqual({ kind: "url", url: "cursor://file/C:/w/a.md" });
  });

  it("runs an executable without a shell, whatever the path", () => {
    const files = host("win32", ["C:\\tools\\subl.exe"], env);
    expect(editorCommand("subl", 'C:\\w\\a & "b" %PATH%.ts', 41, files)).toEqual({
      kind: "start",
      command: "C:\\tools\\subl.exe",
      args: ['C:\\w\\a & "b" %PATH%.ts:41'],
    });
  });

  it("doesn't run a script, and prefers an executable to one", () => {
    const script = "C:\\bin\\idea.cmd";
    expect(() => editorCommand("idea", "C:\\w\\a.ts", 41, host("win32", [script], env))).toThrow("is a script");
    expect(() => editorCommand("C:\\x\\my.bat", "C:\\w\\a.ts", 41, host("win32", ["C:\\x\\my.bat"], env))).toThrow("is a script");
    expect(editorCommand("idea", "C:\\w\\a.ts", 41, host("win32", [script, "C:\\tools\\idea.exe"], env))).toEqual({
      kind: "start",
      command: "C:\\tools\\idea.exe",
      args: ["--line", "41", "C:\\w\\a.ts"],
    });
  });

  it("says when the command isn't found", () => {
    expect(() => editorCommand("nope", "C:\\w\\a.ts", 41, host("win32", [], env))).toThrow('Couldn\'t find "nope"');
  });
});

describe("editorUrl", () => {
  it("encodes what would change the URL's meaning", () => {
    expect(editorUrl("vscode", "/w/a?b#c%.ts", 3)).toBe("vscode://file/w/a%3Fb%23c%25.ts:3");
  });
});
