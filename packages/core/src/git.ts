/**
 * git.ts — Running git read-only, and finding which branch a missing
 * document is on (docs/design/git.md). Shared by the desktop app, which also
 * shows branches and worktrees (its part, at the end), and the MCP server, so
 * both keep the marks of a document on another branch where they are.
 *
 * Every command is a query, run with execFile (no shell), a timeout and an
 * output limit, and with GIT_OPTIONAL_LOCKS=0 so not even git's index is
 * refreshed. Commands for one repository run one at a time. Without git
 * (or, on macOS, with only the stub that asks to install the developer
 * tools) nothing is found.
 */

import { execFile } from "node:child_process";
import { existsSync, promises as fs, watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import path from "node:path";
import type { Change, GitState, LastCommit, Repository, Worktree } from "./desktopState";

export type { Change, GitState, LastCommit, Repository, Worktree } from "./desktopState";

const TIMEOUT_MS = 5_000;
const MAX_OUTPUT = 4 * 1024 * 1024;
// Branches looked at for a missing file, most recently committed first
const MAX_BRANCHES = 50;

/** A repository's root and git folders, from `git rev-parse`. */
export interface RepositoryDirs {
  root: string;
  /** This worktree's git folder: its HEAD is here. */
  gitDir: string;
  /** Shared by all worktrees: refs and the list of worktrees are here. */
  commonDir: string;
}

const ENV = { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" };

/** Run `command`, given `input`, and resolve its stdout; rejects when it fails or exits non-zero. */
function exec(command: string, args: readonly string[], cwd?: string, input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, { cwd, env: ENV, timeout: TIMEOUT_MS, maxBuffer: MAX_OUTPUT, windowsHide: true }, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout);
    });
    if (input === undefined) return;
    // It may exit before reading it all: its exit says what happened
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

let gitCommand: Promise<string | null> | undefined;

/**
 * The git to run, or null when there's none. GUI apps on macOS don't get the
 * shell's PATH, so Homebrew's git is looked for by path; /usr/bin/git is a
 * stub that offers to install the developer tools unless they're installed.
 */
export function findGit(): Promise<string | null> {
  gitCommand ??= (async () => {
    const candidates =
      process.platform === "darwin" ? ["/opt/homebrew/bin/git", "/usr/local/bin/git", "git"] : ["git"];
    for (const candidate of candidates) {
      if (candidate !== "git" && !existsSync(candidate)) continue;
      if (candidate === "git" && process.platform === "darwin") {
        const tools = await exec("xcode-select", ["-p"]).then(
          () => true,
          () => false,
        );
        if (!tools) continue;
      }
      const works = await exec(candidate, ["--version"]).then(
        () => true,
        () => false,
      );
      if (works) return candidate;
    }
    return null;
  })();
  return gitCommand;
}

// The last command queued for each repository, so the next waits for it
const queues = new Map<string, Promise<unknown>>();

/** Run git in `cwd`, after the commands already queued there; resolves stdout. */
export async function git(cwd: string, args: readonly string[], input?: string): Promise<string> {
  const command = await findGit();
  if (command === null) throw new Error("git isn't available");
  const previous = queues.get(cwd) ?? Promise.resolve();
  const run = previous.catch(() => {}).then(() => exec(command, args, cwd, input));
  queues.set(cwd, run);
  try {
    return await run;
  } finally {
    if (queues.get(cwd) === run) queues.delete(cwd);
  }
}

/** git's output, trimmed, or null when the command failed (e.g. not a repository, no such ref). */
export function gitOrNull(cwd: string, args: readonly string[]): Promise<string | null> {
  return git(cwd, args).then(
    (out) => out.trim(),
    () => null,
  );
}

/**
 * Of `names` (files and folders in `dir`, or paths under it), those git
 * ignores; none outside a repository. A tracked file isn't ignored, whatever
 * the rules say.
 */
export async function ignoredNames(dir: string, names: readonly string[]): Promise<Set<string>> {
  if (names.length === 0) return new Set();
  // "./": a name starting with ":" would be git's pathspec magic. Exit code 1, none ignored, rejects
  const out = await git(dir, ["check-ignore", "-z", "--stdin"], names.map((name) => `./${name}\0`).join("")).catch(() => "");
  return new Set(out.split("\0").filter(Boolean).map((name) => name.replace(/^\.\//, "")));
}

/** The repository `dir` is in, or null when it's in none. */
export async function repositoryDirs(dir: string): Promise<RepositoryDirs | null> {
  const out = await gitOrNull(dir, ["rev-parse", "--show-toplevel", "--git-dir", "--git-common-dir"]);
  const [root, gitDir, commonDir] = out?.split("\n") ?? [];
  if (!root || !gitDir || !commonDir) return null;
  // --git-dir and --git-common-dir may be relative to `dir`
  return { root: await realOrResolved(root), gitDir: path.resolve(dir, gitDir), commonDir: path.resolve(dir, commonDir) };
}

/**
 * Of `files` (absolute paths of missing documents), those tracked on another
 * local branch of their repository, with that branch: the most recently
 * committed one that has the file. For `listMarks`' `onOtherBranches`.
 */
export async function filesOnOtherBranches(files: readonly string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (files.length === 0 || (await findGit()) === null) return result;

  // Group the files by repository, found from the closest folder that still exists
  const byRoot = new Map<string, string[]>();
  for (const file of files) {
    let dir = path.dirname(file);
    while (!existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir);
    const dirs = await repositoryDirs(dir);
    if (dirs === null) continue;
    const relative = path.relative(dirs.root, file);
    if (relative.startsWith("..") || path.isAbsolute(relative)) continue;
    byRoot.set(dirs.root, [...(byRoot.get(dirs.root) ?? []), file]);
  }

  for (const [root, rootFiles] of byRoot) {
    const current = await gitOrNull(root, ["symbolic-ref", "-q", "HEAD"]);
    const refs =
      (await gitOrNull(root, ["for-each-ref", "--sort=-committerdate", `--count=${MAX_BRANCHES}`, "--format=%(refname)", "refs/heads"]))
        ?.split("\n")
        .filter((ref) => ref !== "" && ref !== current) ?? [];
    // Paths in git's form: relative to the root, with forward slashes
    let left = new Map(rootFiles.map((file) => [path.relative(root, file).split(path.sep).join("/"), file]));
    for (const ref of refs) {
      if (left.size === 0) break;
      const out = await gitOrNull(root, ["--literal-pathspecs", "ls-tree", "-r", "-z", "--name-only", ref, "--", ...left.keys()]);
      if (!out) continue;
      const branch = ref.replace(/^refs\/heads\//, "");
      for (const name of out.split("\0")) {
        const file = left.get(name);
        if (file !== undefined) result.set(file, branch);
      }
      left = new Map([...left].filter(([, file]) => !result.has(file)));
    }
  }
  return result;
}

/** `p` with symlinks resolved (/tmp → /private/tmp), or as given when it doesn't exist. */
async function realOrResolved(p: string): Promise<string> {
  return fs.realpath(p).catch(() => path.resolve(p));
}

/** Whether two paths are the same folder (case aside on macOS and Windows). */
export function samePath(a: string, b: string): boolean {
  const norm = (p: string) => path.resolve(p).replace(/[\\/]+$/, "");
  return process.platform === "win32" || process.platform === "darwin"
    ? norm(a).toLowerCase() === norm(b).toLowerCase()
    : norm(a) === norm(b);
}

// The desktop app's part.

/**
 * The git repositories of the open workspace: which branch each is
 * on, its base branch, its worktrees and the documents changed on the
 * branch (docs/design/git.md).
 *
 * Folio only reads: git runs read-only through the functions above, which
 * also finds the branch a missing document is on. Without git there's no
 * git state and the UI hides it.
 *
 * The repositories are the one the workspace is in, and nested ones: a
 * folder holding documents, or above them, with a `.git` of its own.
 */

// The state's types are shared with the page (packages/core/src/desktopState.ts)

const DEBOUNCE_MS = 150;
// What the document list counts as Markdown (the scanner's extensions)
const MARKDOWN = /\.(md|markdown)$/i;

// ---------------------------------------------------------------------------
// Reading a repository
// ---------------------------------------------------------------------------

/** `git worktree list --porcelain`'s worktrees, leaving out bare and pruned ones. */
export function parseWorktrees(porcelain: string, currentRoot: string): Worktree[] {
  const worktrees: Worktree[] = [];
  for (const block of porcelain.split(/\n\n+/)) {
    const lines = block.split("\n");
    const worktreePath = lines.find((line) => line.startsWith("worktree "))?.slice("worktree ".length);
    if (worktreePath === undefined || lines.some((line) => line === "bare" || line.startsWith("prunable"))) continue;
    const ref = lines.find((line) => line.startsWith("branch "))?.slice("branch ".length) ?? null;
    worktrees.push({
      path: worktreePath,
      branch: ref === null ? null : ref.replace(/^refs\/heads\//, ""),
      current: samePath(worktreePath, currentRoot),
    });
  }
  return worktrees;
}

/** The branch a feature branch is compared with: origin's default branch, else main, else master. */
async function baseBranch(root: string): Promise<string | null> {
  const remote = await gitOrNull(root, ["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"]);
  if (remote) return remote;
  for (const name of ["main", "master"]) {
    if ((await gitOrNull(root, ["rev-parse", "-q", "--verify", `refs/heads/${name}`])) !== null) return name;
  }
  return null;
}

/**
 * `git status --porcelain=v1 -z` and `git diff --name-status -z` entries:
 * each changed path with its letter, leaving out deleted files (they aren't
 * in the list to mark). Untracked and newly added files are "A".
 */
export function parseStatus(out: string): Map<string, "A" | "M"> {
  const files = new Map<string, "A" | "M">();
  for (const entry of out.split("\0")) {
    if (entry.length < 4 || entry[2] !== " ") continue;
    const code = entry.slice(0, 2);
    if (code.includes("D")) continue;
    files.set(entry.slice(3), code === "??" || code.includes("A") ? "A" : "M");
  }
  return files;
}

/** `git diff --name-status -z`'s pairs (status, path) as a map, deleted files left out. */
export function parseNameStatus(out: string): Map<string, "A" | "M"> {
  const files = new Map<string, "A" | "M">();
  const fields = out.split("\0");
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const code = fields[i] ?? "";
    const file = fields[i + 1] ?? "";
    if (code === "" || file === "" || code.startsWith("D")) continue;
    files.set(file, code.startsWith("A") ? "A" : "M");
  }
  return files;
}

/**
 * The Markdown documents under `workspace` (its real path) changed on the
 * branch: committed since the merge base with `base`, plus uncommitted and
 * untracked ones. On the base branch, or with none, only the uncommitted.
 * A document added on the branch and edited since stays "A", and is uncommitted.
 */
async function branchChanges(root: string, base: string | null, workspace: string): Promise<Change[]> {
  // Only the part of the repository the workspace shows (all of it for a nested one)
  const inside = path.relative(root, workspace);
  const scope = inside === "" || inside.startsWith("..") || path.isAbsolute(inside) ? "." : inside.split(path.sep).join("/");
  // Untrimmed: a status line can start with a space (" M a.md")
  const list = (args: string[]) => git(root, ["--literal-pathspecs", ...args, "--", scope]).catch(() => "");
  const mergeBase = base === null ? null : await gitOrNull(root, ["merge-base", "HEAD", base]);
  const committed = mergeBase
    ? parseNameStatus(await list(["diff", "--name-status", "--no-renames", "-z", mergeBase, "HEAD"]))
    : new Map<string, "A" | "M">();
  const uncommitted = parseStatus(await list(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]));

  const changes: Change[] = [];
  for (const file of new Set([...committed.keys(), ...uncommitted.keys()])) {
    if (!MARKDOWN.test(file)) continue;
    const location = path.relative(workspace, path.join(root, file));
    if (location.startsWith("..") || path.isAbsolute(location)) continue;
    const status = committed.get(file) ?? uncommitted.get(file) ?? "M";
    changes.push({ location: location.split(path.sep).join("/"), status, uncommitted: uncommitted.has(file) });
  }
  return changes.sort((a, b) => (a.location < b.location ? -1 : a.location > b.location ? 1 : 0));
}

/** The branch chosen to compare a repository with, by its main checkout's path; null for the one found. */
export type ChosenBase = (mainCheckout: string) => string | null;

async function readRepository(dirs: RepositoryDirs, location: string, workspace: string, chosenBase: ChosenBase): Promise<Repository> {
  const { root } = dirs;
  const branch = (await gitOrNull(root, ["symbolic-ref", "-q", "--short", "HEAD"])) || null;
  const head = (await gitOrNull(root, ["rev-parse", "-q", "--short", "HEAD"])) || null;
  const porcelain = (await gitOrNull(root, ["worktree", "list", "--porcelain"])) ?? "";
  const worktrees = parseWorktrees(porcelain, root);
  // A linked worktree has its own git folder inside the common one's worktrees/
  const linked = !samePath(dirs.gitDir, dirs.commonDir);
  const mainCheckout = linked ? (worktrees[0]?.path ?? path.dirname(dirs.commonDir)) : null;
  // A chosen branch that's since been deleted falls back to the one found
  const chosen = chosenBase(mainCheckout ?? root);
  const chosenExists = chosen !== null && (await gitOrNull(root, ["rev-parse", "-q", "--verify", `${chosen}^{commit}`])) !== null;
  const base = chosenExists ? chosen : await baseBranch(root);
  const changes = await branchChanges(root, base, workspace);
  return { location, root, branch, head, base, baseChosen: chosenExists, mainCheckout, worktrees, changes };
}

/** Local branches and origin's, most recently committed first: what a repository can be compared with. */
export async function branchesOf(root: string): Promise<string[]> {
  const out = await gitOrNull(root, [
    "for-each-ref",
    "--sort=-committerdate",
    "--count=30",
    "--format=%(refname:short)",
    "refs/heads",
    "refs/remotes/origin",
  ]);
  return (out ?? "").split("\n").filter((name) => name !== "" && name !== "origin/HEAD" && name !== "origin");
}

/** The last commit that touched `file` (absolute), or null when none did or it isn't in a repository. */
export async function lastCommit(file: string): Promise<LastCommit | null> {
  if ((await findGit()) === null) return null;
  const dir = path.dirname(file);
  const format = "%s%x00%an%x00%aI%x00%(trailers:key=Co-authored-by,valueonly,separator=%x01)";
  const out = await gitOrNull(dir, ["--literal-pathspecs", "log", "-1", `--format=${format}`, "--", path.basename(file)]);
  if (!out) return null;
  const [subject = "", author = "", date = "", coAuthors = ""] = out.split("\0");
  return { subject, author, date, withClaude: coAuthors.split("\x01").some((name) => /^claude\b/i.test(name.trim())) };
}

/** Folders `locations` are in, and the folders above them ("a/b/c.md" → "a", "a/b"). */
function foldersOf(locations: readonly string[]): string[] {
  const folders = new Set<string>();
  for (const location of locations) {
    const parts = location.split("/");
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join("/"));
  }
  return [...folders].sort();
}

/**
 * The repositories of `workspace` and its documents (workspace locations):
 * the one the workspace is in, and those of folders with a `.git`.
 */
async function readState(
  workspace: string,
  documents: readonly string[],
  chosenBase: ChosenBase,
): Promise<{ state: GitState; dirs: RepositoryDirs[] }> {
  // Repository roots are real paths (/tmp → /private/tmp): locations are worked out against the same
  const real = await fs.realpath(workspace).catch(() => workspace);
  const found: { dirs: RepositoryDirs; location: string }[] = [];
  const own = await repositoryDirs(workspace);
  if (own !== null) found.push({ dirs: own, location: "" });
  for (const folder of foldersOf(documents)) {
    const dir = path.join(workspace, ...folder.split("/"));
    if (!existsSync(path.join(dir, ".git"))) continue;
    const dirs = await repositoryDirs(dir);
    if (dirs !== null && !found.some((entry) => samePath(entry.dirs.root, dirs.root))) found.push({ dirs, location: folder });
  }
  const repositories = await Promise.all(found.map(({ dirs, location }) => readRepository(dirs, location, real, chosenBase)));
  return { state: { repositories }, dirs: found.map((entry) => entry.dirs) };
}

// ---------------------------------------------------------------------------
// Tracking changes
// ---------------------------------------------------------------------------

/**
 * Keeps the workspace's git state, and calls `onChange` when it changes: on
 * a refresh (the workspace's files changed, the window was focused) and when
 * a repository's git folder or worktrees change, which the workspace watcher
 * doesn't see (it skips `.git`). A commit, staging and checkout all write to
 * the git folder (`HEAD`, `index`).
 */
export class GitTracker {
  private state: GitState | null = null;
  private reading: Promise<GitState | null> | null = null;
  private watchers: FSWatcher[] = [];
  private watched = "";
  private timer: NodeJS.Timeout | undefined;
  private workspace: string | null = null;
  private documents: readonly string[] = [];
  // Bumped by each refresh, so a slow older one doesn't win
  private generation = 0;

  constructor(
    private readonly onChange: (state: GitState | null) => void,
    private readonly chosenBase: ChosenBase = () => null,
  ) {}

  /** The current state, waiting for a refresh in progress; null without git or a repository. */
  current(): Promise<GitState | null> {
    return this.reading ?? Promise.resolve(this.state);
  }

  /** Read the state of `workspace` (null: none open) with its documents' locations. */
  refresh(workspace: string | null, documents: readonly string[]): Promise<GitState | null> {
    if (workspace !== this.workspace) this.state = null;
    this.workspace = workspace;
    this.documents = documents;
    const generation = ++this.generation;
    const reading = this.read(workspace, documents).then((next) => {
      if (generation !== this.generation) return this.reading ?? this.state;
      this.reading = null;
      if (JSON.stringify(next) !== JSON.stringify(this.state)) {
        this.state = next;
        this.onChange(next);
      }
      return next;
    });
    this.reading = reading;
    return reading;
  }

  private async read(workspace: string | null, documents: readonly string[]): Promise<GitState | null> {
    if (workspace === null || (await findGit()) === null) {
      this.watch([]);
      return null;
    }
    const { state, dirs } = await readState(workspace, documents, this.chosenBase).catch(() => ({ state: { repositories: [] }, dirs: [] }));
    this.watch(dirs);
    return state.repositories.length === 0 ? null : state;
  }

  /** Watch each repository's git folder (HEAD) and list of worktrees, replacing earlier watches. */
  private watch(dirs: readonly RepositoryDirs[]): void {
    const folders = [...new Set(dirs.flatMap((d) => [d.gitDir, path.join(d.commonDir, "worktrees")]))].sort();
    const key = folders.join("\n");
    if (key === this.watched) return;
    this.watched = key;
    for (const watcher of this.watchers) watcher.close();
    this.watchers = [];
    for (const folder of folders) {
      try {
        const watcher = watch(folder, () => {
          clearTimeout(this.timer);
          this.timer = setTimeout(() => void this.refresh(this.workspace, this.documents), DEBOUNCE_MS);
        });
        watcher.on("error", () => watcher.close());
        this.watchers.push(watcher);
      } catch {
        // No worktrees folder yet, or an unreadable one: a refresh still catches up
      }
    }
  }

  /** Read the state again for the same workspace, e.g. after the base branch was chosen. */
  reread(): Promise<GitState | null> {
    return this.refresh(this.workspace, this.documents);
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.watch([]);
  }
}
