/**
 * round.ts — What's not committed yet in a repository: the round that
 * **Commit this round** would commit (docs/design/round-summary.md).
 *
 * The documents in the workspace with their tasks now and at the last
 * commit, and the other files as counts only: Folio doesn't list or diff
 * code. Read-only, through the core's git runner, like git.ts.
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { git, gitOrNull } from "../../packages/core/src/git";
import { countTasks } from "../../packages/core/src/headings";
import type { RoundDocument, WorkRound } from "../../packages/core/src/desktopState";
import { parseStatus } from "./git";

export type { RoundDocument, RoundTasks, WorkRound } from "../../packages/core/src/desktopState";

// What the document list counts as Markdown (the scanner's extensions)
const MARKDOWN = /\.(md|markdown)$/i;
// git's empty tree: what a repository with no commit yet is compared with
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
// Untracked files bigger than this count as a file, without lines
const COUNT_LIMIT = 1024 * 1024;

/**
 * `git diff --numstat -z`'s entries ("added\tremoved\tpath"), summed. Binary
 * files ("-\t-") count as a file without lines. `keep` picks the paths.
 */
export function sumNumstat(out: string, keep: (file: string) => boolean): { files: number; added: number; removed: number } {
  const sum = { files: 0, added: 0, removed: 0 };
  for (const entry of out.split("\0")) {
    const match = /^(-|\d+)\t(-|\d+)\t(.+)$/s.exec(entry);
    if (match === null || !keep(match[3] ?? "")) continue;
    sum.files++;
    sum.added += match[1] === "-" ? 0 : Number(match[1]);
    sum.removed += match[2] === "-" ? 0 : Number(match[2]);
  }
  return sum;
}

/** The lines of a new file, for its "+n"; 0 for a binary or very big one, or one that can't be read. */
export async function lineCount(file: string): Promise<number> {
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size > COUNT_LIMIT) return 0;
    const text = await fs.readFile(file);
    if (text.includes(0)) return 0;
    if (text.length === 0) return 0;
    let lines = 0;
    for (const byte of text) if (byte === 10) lines++;
    // A last line without a newline still counts
    return text[text.length - 1] === 10 ? lines : lines + 1;
  } catch {
    return 0;
  }
}

/**
 * The round of the repository at `root`: its documents under `workspace`
 * (a real path, as `root` is) not committed, and its other files not
 * committed as counts.
 */
export async function readRound(root: string, workspace: string): Promise<WorkRound> {
  const branch = (await gitOrNull(root, ["symbolic-ref", "-q", "--short", "HEAD"])) || null;
  const head = (await gitOrNull(root, ["rev-parse", "-q", "--verify", "HEAD"])) || null;
  const last = head === null ? null : await gitOrNull(root, ["log", "-1", "--format=%s%x00%cI"]);
  const [subject = "", date = ""] = (last ?? "").split("\0");
  const since = last === null ? null : { subject, date };

  // Untrimmed: a status line can start with a space (" M a.md")
  const out = (args: string[]) => git(root, args).catch(() => "");
  const isCode = (file: string) => !MARKDOWN.test(file);

  // Tracked files against the last commit (staged and not), then new ones
  const code = sumNumstat(await out(["diff", "--numstat", "-z", "--no-renames", head ?? EMPTY_TREE, "--"]), isCode);
  const untracked = (await out(["ls-files", "--others", "--exclude-standard", "-z"])).split("\0").filter((f) => f !== "" && isCode(f));
  code.files += untracked.length;
  for (const file of untracked) code.added += await lineCount(path.join(root, file));

  const documents: RoundDocument[] = [];
  const status = parseStatus(await out(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]));
  for (const [file, letter] of status) {
    if (!MARKDOWN.test(file)) continue;
    const location = path.relative(workspace, path.join(root, file));
    if (location.startsWith("..") || path.isAbsolute(location)) continue;
    const text = await fs.readFile(path.join(root, file), "utf8").catch(() => "");
    // Untracked or newly added: nothing at the last commit
    const before = letter === "M" && head !== null ? await gitOrNull(root, ["show", `HEAD:${file}`]) : null;
    documents.push({
      location: location.split(path.sep).join("/"),
      status: letter,
      tasks: countTasks(text),
      tasksBefore: before === null ? null : countTasks(before),
    });
  }
  documents.sort((a, b) => (a.location < b.location ? -1 : a.location > b.location ? 1 : 0));
  return { branch, since, documents, code };
}
