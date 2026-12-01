/**
 * launcher.ts — The background wait's launcher, `~/.folio/bin/folio-wait`
 * (docs/design/background-wait.md, Permissions). A permission rule can't
 * name the server's script: its path is in the npx cache and changes with
 * the version, and node's changes with Node. So the server keeps a
 * two-line script at a path that doesn't change, which runs its own node
 * and script, and the command it hands the agent starts with it.
 */

import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

/** The launcher's path in a data folder. */
export function launcherPath(dataDir: string): string {
  return path.join(dataDir, "bin", "folio-wait");
}

/** One shell word, quoted for sh, bash and zsh. */
export function shellWord(value: string): string {
  return /^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}

/** The launcher's text: run `script`'s `wait` with `node`, passing the flags on. */
export function launcherScript(node: string, script: string): string {
  return `#!/bin/sh\nexec ${shellWord(node)} ${shellWord(script)} wait "$@"\n`;
}

/**
 * Write the launcher, only when its text differs from what's there: to a
 * temporary file, made executable, then renamed over the old one, so a wait
 * starting at that moment never runs half a file. The last server to start
 * wins; `wait` keeps its flags across versions, so an older server's wait
 * runs the newer script. Resolves to the launcher's path, or null when it
 * can't be written (the server then hands out `node <script>` instead).
 */
export async function writeLauncher(dataDir: string, node: string, script: string): Promise<string | null> {
  const file = launcherPath(dataDir);
  const text = launcherScript(node, script);
  try {
    const current = await fs.readFile(file, "utf8").catch(() => null);
    if (current === text) {
      // Same text, but make sure it still runs
      await fs.chmod(file, 0o755);
      return file;
    }
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    await fs.writeFile(temporary, text, { mode: 0o755 });
    await fs.chmod(temporary, 0o755);
    await fs.rename(temporary, file);
    return file;
  } catch {
    return null;
  }
}

/**
 * The launcher as the command line names it: `~/…` when it's under the home
 * folder, so the command starts as the permission rule
 * `Bash(~/.folio/bin/folio-wait *)` reads. The shell expands the `~`.
 */
export function launcherWord(file: string, home: string = os.homedir()): string {
  const relative = path.relative(home, file);
  if (relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative)) {
    const tail = relative.split(path.sep).join("/");
    if (/^[\w@%+=:,./-]+$/.test(tail)) return `~/${tail}`;
  }
  return shellWord(file);
}
