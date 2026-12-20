/**
 * desktopState.ts — What the desktop app's main process tells the page about
 * the workspace beyond its documents: its git repositories (GitTracker in git.ts)
 * and the agents in a review loop on it (AgentTracker in agents.ts). One
 * definition for both sides.
 *
 * Without Node, so the frontend compiles it too.
 */

/** A worktree of a repository (`git worktree list`). */
export interface Worktree {
  path: string;
  /** Null when its HEAD is detached. */
  branch: string | null;
  /** The worktree the workspace is in. */
  current: boolean;
}

/** A document changed on the branch: since the merge base with the base branch, or not committed yet. */
export interface Change {
  /** Its workspace location ("docs/spec.md"). */
  location: string;
  /** Added or modified, like VS Code's explorer letters. */
  status: "A" | "M";
  /** Whether it has changes that aren't committed (untracked counts). */
  uncommitted: boolean;
}

/** The last commit that touched a document, for its hover card. */
export interface LastCommit {
  subject: string;
  author: string;
  /** ISO 8601. */
  date: string;
  /** Whether its message has a `Co-Authored-By: Claude` trailer. */
  withClaude: boolean;
}

/** A repository, as the renderer sees it. */
export interface Repository {
  /** Its root's workspace location ("projects/api"); "" for the repository the workspace is in. */
  location: string;
  /** Its root's absolute path. */
  root: string;
  /** Null when HEAD is detached. */
  branch: string | null;
  /** The short commit of HEAD; null before the first commit. */
  head: string | null;
  /**
   * The branch it's compared with: the one chosen in the branch menu, else
   * "origin/main", "main" or "master"; null when there's none of those.
   */
  base: string | null;
  /** Whether `base` was chosen in the branch menu rather than found. */
  baseChosen: boolean;
  /** For a linked worktree, the path of the main checkout; else null. */
  mainCheckout: string | null;
  /** All the repository's worktrees, the main checkout first. */
  worktrees: Worktree[];
  /** Markdown documents in the workspace changed on the branch, by location. */
  changes: Change[];
}

/** Tasks in a document: ticked and all. */
export interface RoundTasks {
  done: number;
  total: number;
}

/** A document in the round: not committed yet (docs/design/round-summary.md). */
export interface RoundDocument {
  /** Its workspace location. */
  location: string;
  /** Added since the last commit (untracked counts), or modified. */
  status: "A" | "M";
  /** Its tasks now; null when it has none. */
  tasks: RoundTasks | null;
  /** Its tasks at the last commit; null when it had none, or didn't exist. */
  tasksBefore: RoundTasks | null;
}

/** What's not committed yet in a repository: the round that a commit ends. */
export interface WorkRound {
  /** The branch; null when HEAD is detached. */
  branch: string | null;
  /** The last commit, which the round started after; null before the first. */
  since: { subject: string; date: string } | null;
  /** The workspace's Markdown documents not committed, by location. */
  documents: RoundDocument[];
  /** The other files not committed, in the whole repository, as counts only. */
  code: { files: number; added: number; removed: number };
}

export interface GitState {
  repositories: Repository[];
}

/** Waiting for the user's notes, or working on the last ones (it takes new ones next). */
export type AgentState = "waiting" | "working";

/** An agent in a review loop on the workspace: it takes the notes sent from documents under `location`. */
export interface AgentSession {
  /** The session's MCP server process: how the app asks it to end its loop. */
  pid: number;
  /** Its folder's workspace location ("projects/api"); "" when it's the workspace or holds it. */
  location: string;
  root: string;
  client: string;
  state: AgentState;
  /** The agent panel session it runs in, when it runs in one (desktop/src/agentPanel.ts). */
  panelSession?: string;
  /** Where it runs outside the agent panel ("iTerm", "VS Code"), when its server could tell (sessionLabels.ts). */
  host?: string;
  /** When its loop started (ISO 8601), when its server says: older ones don't. */
  started?: string;
}
