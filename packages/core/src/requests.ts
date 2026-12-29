/**
 * requests.ts — The files of requests (docs/design/request-answers.md): what
 * the user sent an agent that isn't a note, and its answers, in the data
 * folder's requests/.
 *
 * Two files a request, one writer each: the app and the MCP servers are
 * separate processes, and a rename only means the last writer wins. The app
 * writes `<id>.json` (the request, the commit it saw, what the user has
 * seen); a server writes `<id>.agent.json` (taken, its answers, done). The
 * shapes are in requestTypes.ts.
 */

import { randomUUID } from "node:crypto";
import { mkdirSync, promises as fs, watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import path from "node:path";
import { agentsFolder, messageAbout, postMessage, waitingMessages } from "./agents";
import type { AgentSession, GitState } from "./desktopState";
import { gitOrNull } from "./git";
import { realPath } from "./marks";
import { imagesOf } from "./markTypes";
import type { NoteImage, Reply } from "./markTypes";
import type {
  MessageRequest,
  RequestAgentRecord,
  RequestCommit,
  RequestKind,
  RequestNotes,
  RequestProgress,
  RequestRecipient,
  RequestRecord,
  RequestRound,
} from "./requestTypes";
import { PROGRESS_MAX, requestState, shortRequestId, wentTo } from "./requestTypes";
import type { MessageAbout } from "./reviewNotes";

export type * from "./requestTypes";

const VERSION = 1;
/** Files read at a time: there can be thousands, and a process can only have so many open. */
const READ_AT_ONCE = 64;
const ID = /^[0-9a-f-]{8,64}$/i;
const REQUEST = /^([0-9a-f-]{8,64})\.json$/i;
const AGENT = /^([0-9a-f-]{8,64})\.agent\.json$/i;

export function requestsFolder(dataDir: string): string {
  return path.join(dataDir, "requests");
}

function requestFile(dataDir: string, id: string): string {
  if (!ID.test(id)) throw new Error(`Not a request id: ${id}`);
  return path.join(requestsFolder(dataDir), `${id}.json`);
}

function agentFile(dataDir: string, id: string): string {
  if (!ID.test(id)) throw new Error(`Not a request id: ${id}`);
  return path.join(requestsFolder(dataDir), `${id}.agent.json`);
}

/** Write `value` to `file` whole: by temp file and rename, so a reader never sees half of it. */
async function writeWhole(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value, null, 2) + "\n", "utf8");
  await fs.rename(tmp, file);
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as unknown;
  } catch {
    return null;
  }
}

// ── Checking what's read ──────────────────────────────────────────────────

const isString = (v: unknown): v is string => typeof v === "string";

function recipients(value: unknown): RequestRecipient[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((r: unknown) => {
    const { pid, client } = (r ?? {}) as { pid?: unknown; client?: unknown };
    return Number.isInteger(pid) && isString(client) ? [{ pid: pid as number, client }] : [];
  });
}

function round(value: unknown): RequestRound | null {
  if (typeof value !== "object" || value === null) return null;
  const { repository, branch, head } = value as Record<string, unknown>;
  if (!isString(repository) || (branch !== null && !isString(branch)) || (head !== null && !isString(head))) return null;
  return { repository, branch, head };
}

function commit(value: unknown): RequestCommit | null {
  if (typeof value !== "object" || value === null) return null;
  const { sha, subject, at } = value as Record<string, unknown>;
  return isString(sha) && isString(subject) && isString(at) ? { sha, subject, at } : null;
}

function notes(value: unknown): RequestNotes | null {
  if (typeof value !== "object" || value === null) return null;
  const { count, documents } = value as Record<string, unknown>;
  if (!Number.isInteger(count) || !Array.isArray(documents)) return null;
  return { count: count as number, documents: documents.filter(isString) };
}

/** A request file's content, checked: only the keys it knows are kept. */
export function parseRequest(value: unknown): RequestRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (v["version"] !== VERSION || !isString(v["id"]) || !ID.test(v["id"]) || !isString(v["at"]) || !isString(v["text"])) return null;
  if (v["kind"] !== "message" && v["kind"] !== "commit") return null;
  if (!isString(v["workspace"])) return null;
  const about = messageAbout(v["about"]);
  const r = round(v["round"]);
  const c = commit(v["committed"]);
  const n = notes(v["notes"]);
  const images = imagesOf(v);
  return {
    version: VERSION,
    id: v["id"],
    at: v["at"],
    kind: v["kind"],
    text: v["text"],
    ...(about === null ? {} : { about }),
    workspace: v["workspace"],
    to: recipients(v["to"]),
    ...(isString(v["inReplyTo"]) && ID.test(v["inReplyTo"]) ? { inReplyTo: v["inReplyTo"] } : {}),
    ...(Number.isInteger(v["choice"]) ? { choice: v["choice"] as number } : {}),
    ...(n === null ? {} : { notes: n }),
    ...(r === null ? {} : { round: r }),
    ...(c === null ? {} : { committed: c }),
    ...(isString(v["seen"]) ? { seen: v["seen"] } : {}),
    ...(images.length === 0 ? {} : { images }),
  };
}

function answer(value: unknown): Reply | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const author = v["author"] as { kind?: unknown; name?: unknown } | undefined;
  if (!isString(v["id"]) || !isString(v["text"]) || !isString(v["at"]) || author?.kind !== "agent" || !isString(author.name)) return null;
  const options = Array.isArray(v["options"]) ? v["options"].filter(isString) : [];
  return {
    id: v["id"],
    author: { kind: "agent", name: author.name },
    text: v["text"],
    at: v["at"],
    ...(options.length >= 2 ? { options } : {}),
    ...(v["kind"] === "question" ? { kind: "question" as const } : {}),
  };
}

function progress(value: unknown): RequestProgress | null {
  if (typeof value !== "object" || value === null) return null;
  const { text, at } = value as Record<string, unknown>;
  if (!isString(text) || text.trim() === "" || text.length > PROGRESS_MAX) return null;
  return isString(at) && !Number.isNaN(Date.parse(at)) ? { text, at } : null;
}

/** An agent file's content, checked. */
export function parseAgentRecord(value: unknown): RequestAgentRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (v["version"] !== VERSION || !isString(v["id"])) return null;
  const answers = Array.isArray(v["answers"]) ? v["answers"].flatMap((a: unknown) => answer(a) ?? []) : [];
  const p = progress(v["progress"]);
  return {
    version: VERSION,
    id: v["id"],
    ...(isString(v["taken"]) ? { taken: v["taken"] } : {}),
    ...(isString(v["takenBy"]) ? { takenBy: v["takenBy"] } : {}),
    answers,
    ...(v["done"] === true ? { done: true } : {}),
    ...(p === null ? {} : { progress: p }),
  };
}

// ── The app's side ────────────────────────────────────────────────────────

export interface NewRequest {
  id: string;
  at: string;
  kind: RequestKind;
  text: string;
  about?: RequestRecord["about"] | undefined;
  workspace: string;
  to: RequestRecipient[];
  inReplyTo?: string | undefined;
  choice?: number | undefined;
  notes?: RequestNotes | undefined;
  round?: RequestRound | undefined;
  images?: readonly NoteImage[] | undefined;
}

/** Write a new request (the app, when it sends). */
export async function writeRequest(dataDir: string, request: NewRequest): Promise<RequestRecord> {
  const record = parseRequest({ version: VERSION, ...request });
  if (record === null) throw new Error("Not a request");
  await writeWhole(requestFile(dataDir, record.id), record);
  return record;
}

/** Read request `id`, change it with `change`, write it back; false when there's no such request. */
async function updateRequest(dataDir: string, id: string, change: (r: RequestRecord) => RequestRecord): Promise<boolean> {
  const file = requestFile(dataDir, id);
  const record = parseRequest(await readJson(file));
  if (record === null) return false;
  await writeWhole(file, change(record));
  return true;
}

/** The commit that followed a commit request. Only the first counts: a later one is the next round's. */
export function setCommitted(dataDir: string, id: string, committed: RequestCommit): Promise<boolean> {
  return updateRequest(dataDir, id, (r) => (r.committed === undefined ? { ...r, committed } : r));
}

/** The folder a request was sent from moved: `rebase` gives a path's new place, or the path itself outside it. */
export function relocateRequest(dataDir: string, id: string, rebase: (p: string) => string): Promise<boolean> {
  return updateRequest(dataDir, id, (r) => ({
    ...r,
    workspace: rebase(r.workspace),
    ...(r.about === undefined ? {} : { about: { ...r.about, path: rebase(r.about.path) } }),
    ...(r.round === undefined ? {} : { round: { ...r.round, repository: rebase(r.round.repository) } }),
  }));
}

/** The user saw a request's answers, up to `at`. */
export function markRequestSeen(dataDir: string, id: string, at: string): Promise<boolean> {
  return updateRequest(dataDir, id, (r) => ({ ...r, seen: at }));
}

/** Remove a request: both files. A message still in a mailbox stays there. */
export async function removeRequest(dataDir: string, id: string): Promise<void> {
  await fs.rm(requestFile(dataDir, id), { force: true });
  await fs.rm(agentFile(dataDir, id), { force: true });
}

/**
 * The request files already read, by name: requests are kept until the user
 * deletes them, so a later read skips those that haven't changed
 * (docs/design/messages-history.md §7).
 */
export type RequestCache = Map<string, { stamp: string; value: unknown }>;

/** A file's content checked with `parse`, from `cache` when the file hasn't changed since; null when there's none. */
async function readCached<T>(file: string, parse: (value: unknown) => T | null, cache: RequestCache): Promise<T | null> {
  const name = path.basename(file);
  let stamp: string;
  try {
    const { ino, mtimeMs, size } = await fs.stat(file);
    // Each write is a new file renamed over the old one: its inode tells two in the same millisecond apart
    stamp = `${ino}:${mtimeMs}:${size}`;
  } catch {
    cache.delete(name);
    return null;
  }
  const known = cache.get(name);
  if (known?.stamp === stamp) return known.value as T | null;
  const value = parse(await readJson(file));
  cache.set(name, { stamp, value });
  return value;
}

/**
 * The requests sent from `workspace` (null: every one), with their agent
 * files, oldest first. With the `cache` of earlier reads, only the files
 * that changed since are read.
 */
export async function readRequests(
  dataDir: string,
  workspace: string | null,
  cache: RequestCache = new Map(),
): Promise<{ record: RequestRecord; agent: RequestAgentRecord | null }[]> {
  let names: string[];
  try {
    names = await fs.readdir(requestsFolder(dataDir));
  } catch {
    return [];
  }
  const present = new Set(names);
  for (const name of cache.keys()) if (!present.has(name)) cache.delete(name);
  const found: { record: RequestRecord; agent: RequestAgentRecord | null }[] = [];
  const read = async (name: string): Promise<void> => {
    // A request never moves to another workspace: another's isn't looked at again
    const known = cache.get(name)?.value as RequestRecord | null | undefined;
    if (workspace !== null && known && known.workspace !== workspace) return;
    const record = await readCached(path.join(requestsFolder(dataDir), name), parseRequest, cache);
    if (record === null || (workspace !== null && record.workspace !== workspace)) return;
    const agent = present.has(`${record.id}.agent.json`) ? await readCached(agentFile(dataDir, record.id), parseAgentRecord, cache) : null;
    found.push({ record, agent });
  };
  const requests = names.filter((name) => REQUEST.test(name) && !AGENT.test(name));
  for (let i = 0; i < requests.length; i += READ_AT_ONCE) await Promise.all(requests.slice(i, i + READ_AT_ONCE).map(read));
  return found.sort((a, b) => (a.record.at < b.record.at ? -1 : a.record.at > b.record.at ? 1 : 0));
}

/** A request as the app shows it. `inMailbox` and `live`: see `requestState`. */
export function requestView(
  record: RequestRecord,
  agent: RequestAgentRecord | null,
  where: { inMailbox: boolean; live: boolean },
): MessageRequest {
  const { version: _version, ...rest } = record;
  return {
    ...rest,
    state: requestState(agent, where),
    answers: agent?.answers ?? [],
    done: agent?.done === true,
    ...(agent?.takenBy === undefined ? {} : { takenBy: agent.takenBy }),
    ...(agent?.progress === undefined ? {} : { progress: agent.progress }),
  };
}

/**
 * Remove agent files left without a request: its answer came as the user
 * deleted it. Requests themselves are kept until the user deletes them
 * (docs/design/messages-history.md §1).
 */
export async function removeOrphans(dataDir: string): Promise<void> {
  let names: string[];
  try {
    names = await fs.readdir(requestsFolder(dataDir));
  } catch {
    return;
  }
  const present = new Set(names);
  for (const name of names) {
    const id = AGENT.exec(name)?.[1];
    if (id !== undefined && !present.has(`${id}.json`)) await fs.rm(path.join(requestsFolder(dataDir), name), { force: true });
  }
}

// ── The MCP server's side ─────────────────────────────────────────────────

/** Whether request `id` exists: the app that sent it keeps answers. */
export async function requestExists(dataDir: string, id: string): Promise<boolean> {
  return parseRequest(await readJson(requestFile(dataDir, id))) !== null;
}

/** The request whose id starts with `short` (8 hex digits or more), or null; refused when several do. */
export async function findRequest(dataDir: string, short: string): Promise<RequestRecord | null | "several"> {
  const want = short.trim().toLowerCase().replace(/-/g, "");
  const found = (await readRequests(dataDir, null)).filter(({ record }) => record.id.replace(/-/g, "").toLowerCase().startsWith(want));
  if (found.length > 1) return "several";
  return found[0]?.record ?? null;
}

/** The last change to each agent file still being written, by file. */
const changing = new Map<string, Promise<unknown>>();

/**
 * Change request `id`'s agent file, made when there's none yet; only beside
 * a request. One change at a time: an agent can report progress and answer
 * at once, and the answer must not be lost.
 */
async function updateAgent(dataDir: string, id: string, change: (r: RequestAgentRecord) => RequestAgentRecord): Promise<boolean> {
  const file = agentFile(dataDir, id);
  const turn = (changing.get(file) ?? Promise.resolve()).catch(() => {}).then(() => changeAgent(dataDir, id, change));
  changing.set(file, turn);
  try {
    return await turn;
  } finally {
    if (changing.get(file) === turn) changing.delete(file);
  }
}

async function changeAgent(dataDir: string, id: string, change: (r: RequestAgentRecord) => RequestAgentRecord): Promise<boolean> {
  if (!(await requestExists(dataDir, id))) return false;
  const file = agentFile(dataDir, id);
  const record = parseAgentRecord(await readJson(file)) ?? { version: VERSION, id, answers: [] };
  await writeWhole(file, change(record));
  return true;
}

/** A session took the message (its wait gave it to the agent). The first taker counts. */
export function markTaken(dataDir: string, id: string, by: string, at = new Date().toISOString()): Promise<boolean> {
  return updateAgent(dataDir, id, (r) => (r.taken === undefined ? { ...r, taken: at, takenBy: by } : r));
}

/**
 * What the agent `by` is doing on request `id` now, in place of what it said
 * before. "answered" when it already answered, which keeps nothing; false
 * when there's no such request.
 */
export async function setProgress(dataDir: string, id: string, by: string, said: RequestProgress): Promise<boolean | "answered"> {
  let answered = false;
  const found = await updateAgent(dataDir, id, (r) => {
    answered = r.answers.length > 0;
    return answered ? r : { ...r, progress: said, taken: r.taken ?? said.at, takenBy: r.takenBy ?? by };
  });
  return found && answered ? "answered" : found;
}

/** The agent's answer to request `id`, in place of its progress; `done` when it set addressed. False when there's no such request. */
export function answerRequest(dataDir: string, id: string, reply: Reply, done: boolean): Promise<boolean> {
  return updateAgent(dataDir, id, ({ progress: _progress, ...r }) => ({
    ...r,
    answers: [...r.answers, reply],
    ...(done ? { done: true } : {}),
    taken: r.taken ?? reply.at,
    ...(r.takenBy === undefined && reply.author.kind === "agent" ? { takenBy: reply.author.name } : {}),
  }));
}

export { shortRequestId };

// The desktop app's part.

/**
 * The open workspace's requests (docs/design/request-answers.md):
 * the messages the user sent agents from Folio, and their answers, pushed to
 * the windows as agents take and answer them. The files are written by the
 * functions above; this keeps them current, sends new ones,
 * and watches git for the commit that follows **Commit this round**.
 */

const SETTLE_MS = 200;
// Sessions come and go without a request file changing: check again this often
const RECHECK_MS = 15_000;

/** What a new request says, and who it goes to. */
export interface Outgoing {
  kind: RequestKind;
  text: string;
  about?: MessageAbout | undefined;
  /** The sessions it goes to: those not live now are skipped. */
  to: readonly AgentSession[];
  inReplyTo?: string | undefined;
  choice?: number | undefined;
  notes?: RequestNotes | undefined;
  round?: RequestRound | undefined;
  images?: readonly NoteImage[] | undefined;
}

/** The agent answers that are new to the user since the last check, for a notification. */
export interface RequestNews {
  /** Who answered, each once. */
  agents: string[];
  /** Whether one of them asks the user something. */
  asks: boolean;
  count: number;
}

export class RequestTracker {
  private workspace: string | null = null;
  private requests: MessageRequest[] = [];
  private watchers: FSWatcher[] = [];
  private timer: NodeJS.Timeout | null = null;
  private settle: NodeJS.Timeout | undefined = undefined;
  // Agent answers already told about; null until the first check, which only remembers them
  private told: Set<string> | null = null;
  private generation = 0;
  private readonly cache: RequestCache = new Map();

  constructor(
    private readonly dataDir: string,
    private readonly sessions: () => readonly AgentSession[],
    private readonly onChange: (requests: MessageRequest[]) => void,
    private readonly onNews: (news: RequestNews) => void = () => {},
  ) {}

  start(): void {
    void removeOrphans(this.dataDir).catch(() => {});
    for (const folder of [requestsFolder(this.dataDir), agentsFolder(this.dataDir)]) {
      try {
        mkdirSync(folder, { recursive: true });
        const watcher = watch(folder, () => {
          clearTimeout(this.settle);
          this.settle = setTimeout(() => void this.refresh(), SETTLE_MS);
        });
        watcher.on("error", () => watcher.close());
        this.watchers.push(watcher);
      } catch {
        // Not watchable: the timer still catches up, more slowly
      }
    }
    this.timer = setInterval(() => void this.refresh(), RECHECK_MS);
    this.timer.unref();
  }

  close(): void {
    for (const watcher of this.watchers) watcher.close();
    this.watchers = [];
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    clearTimeout(this.settle);
  }

  setWorkspace(workspace: string | null): void {
    const ws = workspace === null ? null : realPath(workspace);
    if (ws === this.workspace) return;
    this.workspace = ws;
    this.told = null;
    void this.refresh();
  }

  current(): MessageRequest[] {
    return this.requests;
  }

  /**
   * Send a request: its record first, then a message in each session's
   * mailbox with the same id, so a wait that wakes on it finds the record.
   * Resolves to the request, or null when none of the sessions is live.
   */
  async send(outgoing: Outgoing): Promise<MessageRequest | null> {
    const workspace = this.workspace;
    const live = new Set(this.sessions().map((s) => s.pid));
    const to = outgoing.to.filter((s) => live.has(s.pid));
    if (workspace === null || to.length === 0) return null;
    const id = randomUUID();
    const at = new Date().toISOString();
    const record = await writeRequest(this.dataDir, {
      id,
      at,
      kind: outgoing.kind,
      text: outgoing.text,
      about: outgoing.about,
      workspace,
      to: to.map((s) => ({ pid: s.pid, client: s.client })),
      inReplyTo: outgoing.inReplyTo,
      choice: outgoing.choice,
      notes: outgoing.notes,
      round: outgoing.round,
      images: outgoing.images,
    });
    for (const session of to) {
      await postMessage(this.dataDir, session.pid, outgoing.text, outgoing.about, { id, at, inReplyTo: outgoing.inReplyTo, images: outgoing.images });
    }
    await this.refresh();
    return this.requests.find((r) => r.id === record.id) ?? null;
  }

  /** The user saw these requests' answers. */
  async seen(ids: readonly string[]): Promise<void> {
    const at = new Date().toISOString();
    for (const id of ids) if (this.requests.some((r) => r.id === id)) await markRequestSeen(this.dataDir, id, at);
    await this.refresh();
  }

  /** Delete a conversation: these requests, the one that started it and the user's replies. */
  async remove(ids: readonly string[]): Promise<void> {
    // The replies first: cut short, what's left is still one conversation
    const known = this.requests.filter((r) => ids.includes(r.id)).reverse();
    for (const { id } of known) await removeRequest(this.dataDir, id);
    if (known.length > 0) await this.refresh();
  }

  /**
   * After **Commit this round**: when a commit request's repository has a
   * new HEAD on the same branch, that commit is the request's. Only the
   * first: a later one belongs to the next round.
   */
  async checkCommits(state: GitState | null): Promise<void> {
    let changed = false;
    for (const request of this.requests) {
      const round = request.round;
      if (request.kind !== "commit" || round === undefined || request.committed !== undefined) continue;
      const repo = state?.repositories.find((r) => r.root === round.repository || realPath(r.root) === round.repository);
      if (repo === undefined || repo.head === null || repo.branch !== round.branch) continue;
      if (round.head !== null && round.head.startsWith(repo.head)) continue;
      const out = await gitOrNull(repo.root, ["log", "-1", "--format=%H%x00%s"]);
      if (out === null) continue;
      const [sha = "", subject = ""] = out.split("\0");
      if (sha === "" || sha === round.head) continue;
      changed = (await setCommitted(this.dataDir, request.id, { sha, subject, at: new Date().toISOString() })) || changed;
    }
    if (changed) await this.refresh();
  }

  async refresh(): Promise<void> {
    const workspace = this.workspace;
    const generation = ++this.generation;
    const sessions = this.sessions();
    const views: MessageRequest[] = [];
    if (workspace !== null) {
      const waiting = await waitingMessages(this.dataDir);
      for (const { record, agent } of await readRequests(this.dataDir, workspace, this.cache).catch(() => [])) {
        views.push(requestView(record, agent, { inMailbox: waiting.has(record.id), live: sessions.some((s) => wentTo(record, s)) }));
      }
    }
    // A later refresh started meanwhile: its result is the one that counts
    if (generation !== this.generation) return;
    this.tell(views);
    if (JSON.stringify(views) === JSON.stringify(this.requests)) return;
    this.requests = views;
    this.onChange(views);
  }

  /** Tell about agent answers not told about yet; the first check after opening a workspace only remembers them. */
  private tell(views: readonly MessageRequest[]): void {
    const first = this.told === null;
    const told = this.told ?? new Set<string>();
    const fresh = views.flatMap((r) => r.answers.filter((a) => !told.has(a.id)).map((a) => ({ request: r, answer: a })));
    for (const { answer } of fresh) told.add(answer.id);
    this.told = told;
    if (first || fresh.length === 0) return;
    const agents = [...new Set(fresh.flatMap(({ answer }) => (answer.author.kind === "agent" ? [answer.author.name] : [])))];
    const asks = fresh.some(({ answer }) => answer.kind === "question" || (answer.options?.length ?? 0) > 0);
    this.onNews({ agents, asks, count: new Set(fresh.map(({ request }) => request.id)).size });
  }
}

/** A notification's words for new answers: "Claude Code answered your message", "Claude Code asked a question". */
export function newsText(news: RequestNews): { title: string; body: string } {
  const who = news.agents.length === 1 ? (news.agents[0] ?? "Agent") : "Agents";
  const title = news.asks
    ? `${who} asked a question`
    : news.count === 1
      ? `${who} answered your message`
      : `${who} answered ${news.count} messages`;
  return { title, body: "Open Messages to read it" };
}
