/**
 * api.ts — The Folio server's API for one workspace, under `/api/w/<id>`
 * (docs/design/folio-server.md, The API): one route per call of the
 * frontend's DataSource, and of the requests, agents and git the desktop's
 * preload offers. Each calls the workspace's backend
 * (packages/core/src/workspace.ts), which checks its arguments as the
 * desktop's IPC handlers do: they come from a page.
 *
 *   GET    workspace                    its folder: { name, path, platform }
 *   GET    documents                    the list
 *   GET    documents/<docId>            a document's text and SHA-1
 *   GET    attachments                  linked files that aren't documents
 *   GET    search?q=…                   full-text search
 *   GET    files?folder=…               a folder's entries, for the Files tab
 *   GET    files/content?path=…         a file's text, or what kind it is; &show=1 for one that may hold secrets
 *   GET    files/find?q=…&folder=…      files by name
 *   GET    reads                        which version of each was read
 *   POST   reads/<docId>                { sha1 }: mark it read
 *   DELETE reads/<docId>                mark it unread
 *   GET    reads/<docId>/snapshot       the text last read
 *   POST   reads/folder                 { folder }: mark a folder read
 *   GET    marks                        every document's marks, and missing ones
 *   POST   marks/<docId>/highlights     a new highlight
 *   PATCH  marks/<docId>/highlights/<h> changes to it
 *   DELETE marks/<docId>/highlights/<h>
 *   POST   marks/<docId>/bookmarks      { heading }
 *   DELETE marks/<docId>/bookmarks/<b>
 *   PUT    marks/<docId>/note           the document's note
 *   DELETE marks/<docId>/note
 *   POST   marks/<docId>/replies        { highlightId, text, choice }
 *   PATCH  marks/<docId>/replies/<r>    { highlightId, text, choice }
 *   DELETE marks/<docId>/replies/<r>?highlight=<h>
 *   POST   marks/<docId>/seen           { highlightId, status }
 *   POST   marks/send                   { docs, markSent, agent, message }
 *   POST   marks/unsend                 { round }
 *   POST   marks/relink                 { recordId, docId }
 *   POST   marks/forget                 { recordId }
 *   GET    requests                     messages sent to agents, and answers
 *   POST   requests                     a message, or an answer to one
 *   POST   requests/seen                { ids }
 *   POST   requests/remove              { ids }: the page asks first
 *   GET    agents                       sessions in a review loop on it
 *   GET    git                          its repositories
 *   GET    git/round?location=…         this round
 *   GET    git/last-commit/<docId>
 *
 *   POST   images                       a note's screenshot: the body is the image (daemon.ts, as it isn't JSON)
 *   GET    images/<sha1>                its bytes
 *
 * Settings → Stored data isn't here: it spans every folder, and a tab's
 * token opens only its own.
 */

import path from "node:path";
import { MarkError } from "../../../core/src/marks";
import type { Workspace } from "../../../core/src/workspace";

/** A route's failure, with the status it answers with. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The status an error from the backend answers with: the store's own, 404 for what isn't found, else 400 (it checked an argument). */
export function errorStatus(err: unknown): number {
  if (err instanceof ApiError || err instanceof MarkError) return err.status;
  if (err instanceof Error) return /not found|no such/i.test(err.message) ? 404 : 400;
  return 500;
}

/** The fields of a JSON body, or {} without one: each is checked by the backend. */
export function fields(body: unknown): Record<string, unknown> {
  if (body === undefined) return {};
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new ApiError(400, "Expected a JSON object");
  return body as Record<string, unknown>;
}

/** One path segment, decoded; a malformed one matches nothing. */
function segments(rest: string): string[] | null {
  try {
    return rest
      .split("/")
      .filter((s) => s !== "")
      .map((s) => decodeURIComponent(s));
  } catch {
    return null;
  }
}

type Handler = (backend: Workspace, params: string[], query: URLSearchParams, body: unknown) => Promise<unknown> | unknown;

/** The routes: a method and a path whose `:` segments are parameters, in order. */
const ROUTES: [string, string, Handler][] = [
  // The platform: how the page writes the folder's paths (the server's, not the browser's)
  ["GET", "workspace", (w) => ({ name: path.basename(w.root), path: w.root, platform: process.platform })],

  // Documents
  ["GET", "documents", (w) => w.documents()],
  ["GET", "documents/:", (w, [docId]) => w.content(docId)],
  ["GET", "attachments", (w) => w.attachments()],
  ["GET", "search", (w, _, q) => w.search(q.get("q") ?? "")],

  // Files
  ["GET", "files", (w, _, q) => w.files(q.get("folder") ?? "")],
  ["GET", "files/content", (w, _, q) => w.fileContent(q.get("path") ?? "", q.get("show") === "1")],
  ["GET", "files/find", (w, _, q) => w.findFiles(q.get("q") ?? "", q.get("folder") ?? "")],

  // Reads
  ["GET", "reads", (w) => w.readsList()],
  ["POST", "reads/folder", (w, _, __, body) => w.markFolderRead(fields(body)["folder"])],
  ["POST", "reads/:", (w, [docId], _, body) => w.markRead(docId, fields(body)["sha1"])],
  ["DELETE", "reads/:", (w, [docId]) => w.markUnread(docId)],
  ["GET", "reads/:/snapshot", async (w, [docId]) => ({ text: await w.lastRead(docId) })],

  // Marks
  ["GET", "marks", (w) => w.marksList()],
  ["POST", "marks/send", (w, _, __, body) => {
    const { docs, markSent, agent, message } = fields(body);
    return w.send(docs, markSent, agent, message);
  }],
  ["POST", "marks/unsend", (w, _, __, body) => w.unsend(fields(body)["round"])],
  ["POST", "marks/relink", (w, _, __, body) => w.relink(fields(body)["recordId"], fields(body)["docId"])],
  ["POST", "marks/forget", (w, _, __, body) => w.forget(fields(body)["recordId"])],
  ["POST", "marks/:/highlights", (w, [docId], _, body) => w.addHighlight(docId, body)],
  ["PATCH", "marks/:/highlights/:", (w, [docId, id], _, body) => w.updateHighlight(docId, id, body)],
  ["DELETE", "marks/:/highlights/:", (w, [docId, id]) => w.deleteHighlight(docId, id)],
  ["POST", "marks/:/bookmarks", (w, [docId], _, body) => w.addBookmark(docId, body)],
  ["DELETE", "marks/:/bookmarks/:", (w, [docId, id]) => w.deleteBookmark(docId, id)],
  ["PUT", "marks/:/note", async (w, [docId], _, body) => ({ note: await w.setNote(docId, body) })],
  ["DELETE", "marks/:/note", (w, [docId]) => w.deleteNote(docId)],
  ["POST", "marks/:/replies", (w, [docId], _, body) => {
    const { highlightId = null, text, choice, images } = fields(body);
    return w.reply(docId, highlightId, text, choice, images);
  }],
  ["PATCH", "marks/:/replies/:", (w, [docId, id], _, body) => {
    const { highlightId = null, text, choice, images } = fields(body);
    return w.editReply(docId, highlightId, id, text, choice, images);
  }],
  ["DELETE", "marks/:/replies/:", (w, [docId, id], q) => w.deleteReply(docId, q.get("highlight"), id)],
  ["POST", "marks/:/seen", (w, [docId], _, body) => {
    const { highlightId = null, status = null } = fields(body);
    return w.markSeen(docId, highlightId, status);
  }],

  // Requests, and the agents they go to
  ["GET", "requests", (w) => w.requestsList()],
  ["POST", "requests", async (w, _, __, body) => ({ request: await w.sendRequest(body) })],
  ["POST", "requests/seen", (w, _, __, body) => w.requestsSeen(fields(body)["ids"])],
  ["POST", "requests/remove", (w, _, __, body) => w.removeRequests(fields(body)["ids"])],
  ["GET", "agents", (w) => w.sessions()],

  // Git
  ["GET", "git", async (w) => ({ state: await w.gitState() })],
  // The window came to the front: what changed in git meanwhile (the desktop app asks)
  ["POST", "git/refresh", (w) => w.refreshGit()],
  ["GET", "git/round", async (w, _, q) => ({ round: await w.round(q.get("location")) })],
  ["GET", "git/last-commit/:", async (w, [docId]) => ({ commit: await w.lastCommit(docId) })],
];

/** The parameters of `path` if it matches `pattern`, else null. */
function match(pattern: string, path: readonly string[]): string[] | null {
  const parts = pattern.split("/");
  if (parts.length !== path.length) return null;
  const params: string[] = [];
  for (const [i, part] of parts.entries()) {
    const segment = path[i] ?? "";
    if (part === ":") params.push(segment);
    else if (part !== segment) return null;
  }
  return params;
}

/**
 * Answer `method rest` for workspace `backend`: the value to send as JSON,
 * or undefined for none (204). Throws ApiError(404) for a route that isn't
 * one, and whatever the backend throws for arguments it refuses.
 */
export async function handleApi(backend: Workspace, method: string, rest: string, query: URLSearchParams, body: unknown): Promise<unknown> {
  const parts = segments(rest);
  if (parts === null) throw new ApiError(400, "Malformed path");
  // Literal routes first: "marks/send" isn't a document's marks
  for (const [m, pattern, handler] of ROUTES) {
    if (m !== method) continue;
    const params = match(pattern, parts);
    if (params !== null) return handler(backend, params, query, body);
  }
  throw new ApiError(404, "Not found");
}
