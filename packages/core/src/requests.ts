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

import { promises as fs } from "node:fs";
import path from "node:path";
import { messageAbout } from "./agents";
import type { Reply } from "./markTypes";
import type {
  MessageRequest,
  RequestAgentRecord,
  RequestCommit,
  RequestKind,
  RequestNotes,
  RequestRecipient,
  RequestRecord,
  RequestRound,
} from "./requestTypes";
import { requestState, shortRequestId } from "./requestTypes";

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

/** An agent file's content, checked. */
export function parseAgentRecord(value: unknown): RequestAgentRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (v["version"] !== VERSION || !isString(v["id"])) return null;
  const answers = Array.isArray(v["answers"]) ? v["answers"].flatMap((a: unknown) => answer(a) ?? []) : [];
  return {
    version: VERSION,
    id: v["id"],
    ...(isString(v["taken"]) ? { taken: v["taken"] } : {}),
    ...(isString(v["takenBy"]) ? { takenBy: v["takenBy"] } : {}),
    answers,
    ...(v["done"] === true ? { done: true } : {}),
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

/** Change request `id`'s agent file, made when there's none yet; only beside a request. */
async function updateAgent(dataDir: string, id: string, change: (r: RequestAgentRecord) => RequestAgentRecord): Promise<boolean> {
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

/** The agent's answer to request `id`; `done` when it set addressed. False when there's no such request. */
export function answerRequest(dataDir: string, id: string, reply: Reply, done: boolean): Promise<boolean> {
  return updateAgent(dataDir, id, (r) => ({
    ...r,
    answers: [...r.answers, reply],
    ...(done ? { done: true } : {}),
    taken: r.taken ?? reply.at,
    ...(r.takenBy === undefined && reply.author.kind === "agent" ? { takenBy: reply.author.name } : {}),
  }));
}

export { shortRequestId };
