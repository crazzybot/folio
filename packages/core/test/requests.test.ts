import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { messageWaiting, postMessage } from "../src/agents";
import {
  answerRequest,
  clearRequests,
  findRequest,
  KEEP_MS,
  markRequestSeen,
  markTaken,
  parseRequest,
  pruneRequests,
  readRequests,
  removeRequest,
  requestsFolder,
  requestView,
  setCommitted,
  writeRequest,
} from "../src/requests";
import type { NewRequest } from "../src/requests";
import { requestState, shortRequestId, unseenAnswers } from "../src/requestTypes";

const ID = "1a2b3c4d-0000-4000-8000-000000000001";
const AT = "2026-12-11T15:30:00.000Z";

function request(extra: Partial<NewRequest> = {}): NewRequest {
  return { id: ID, at: AT, kind: "message", text: "Implement it", workspace: "/ws", to: [{ pid: 42, client: "Claude Code" }], ...extra };
}

const reply = (text: string, extra: Record<string, unknown> = {}) => ({
  id: Math.random().toString(16).slice(2),
  author: { kind: "agent" as const, name: "Claude Code" },
  text,
  at: new Date().toISOString(),
  ...extra,
});

describe("request files", () => {
  it("writes a request, and reads it back with its agent's answers", async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-requests-"));
    expect(await readRequests(dataDir, "/ws")).toEqual([]); // no folder yet
    await writeRequest(dataDir, request({ about: { kind: "document", path: "/ws/x.md" }, notes: { count: 4, documents: ["x.md"] } }));
    expect(await markTaken(dataDir, ID, "Claude Code", "2026-12-11T15:31:00.000Z")).toBe(true);
    expect(await answerRequest(dataDir, ID, reply("Done."), true)).toBe(true);

    const [found] = await readRequests(dataDir, "/ws");
    expect(found?.record).toMatchObject({ text: "Implement it", about: { kind: "document", path: "/ws/x.md" }, notes: { count: 4 } });
    expect(found?.agent).toMatchObject({ taken: "2026-12-11T15:31:00.000Z", takenBy: "Claude Code", done: true });
    expect(found?.agent?.answers.map((a) => a.text)).toEqual(["Done."]);
    // Another workspace's requests aren't this one's
    expect(await readRequests(dataDir, "/other")).toEqual([]);
  });

  it("writes an agent's answer only beside a request the app wrote", async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-requests-"));
    expect(await answerRequest(dataDir, ID, reply("Done."), true)).toBe(false);
    expect(await markTaken(dataDir, ID, "Claude Code")).toBe(false);
  });

  it("keeps the first commit seen, and what the user saw", async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-requests-"));
    await writeRequest(dataDir, request({ kind: "commit", round: { repository: "/ws", branch: "feat/x", head: "abc" } }));
    await setCommitted(dataDir, ID, { sha: "def", subject: "feat: x", at: AT });
    await setCommitted(dataDir, ID, { sha: "fed", subject: "feat: later", at: AT });
    await markRequestSeen(dataDir, ID, AT);
    const [found] = await readRequests(dataDir, "/ws");
    expect(found?.record).toMatchObject({ round: { branch: "feat/x", head: "abc" }, committed: { sha: "def" }, seen: AT });
  });

  it("finds a request by its short id", async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-requests-"));
    await writeRequest(dataDir, request());
    await writeRequest(dataDir, request({ id: "1a2b3c4e-0000-4000-8000-000000000002" }));
    expect((await findRequest(dataDir, "1a2b3c4d")) ).toMatchObject({ id: ID });
    expect(await findRequest(dataDir, "1a2b3c4")).toBe("several");
    expect(await findRequest(dataDir, "deadbeef")).toBeNull();
    expect(shortRequestId(ID)).toBe("1a2b3c4d");
  });

  it("removes one request, clears a workspace's, and prunes old ones and orphans", async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-requests-"));
    await writeRequest(dataDir, request());
    await answerRequest(dataDir, ID, reply("Done."), true);
    await removeRequest(dataDir, ID);
    expect(readdirSync(requestsFolder(dataDir))).toEqual([]);

    await writeRequest(dataDir, request({ id: "00000000-0000-4000-8000-000000000001", workspace: "/a" }));
    await writeRequest(dataDir, request({ id: "00000000-0000-4000-8000-000000000002", workspace: "/b" }));
    await clearRequests(dataDir, "/a");
    expect((await readRequests(dataDir, null)).map((r) => r.record.workspace)).toEqual(["/b"]);

    const now = Date.parse(AT) + KEEP_MS + 1;
    await writeRequest(dataDir, request({ id: "00000000-0000-4000-8000-000000000003", at: new Date(now).toISOString() }));
    writeFileSync(path.join(requestsFolder(dataDir), "00000000-0000-4000-8000-00000000000f.agent.json"), "{}");
    await pruneRequests(dataDir, now);
    expect(readdirSync(requestsFolder(dataDir))).toEqual(["00000000-0000-4000-8000-000000000003.json"]);
  });

  it("keeps only the fields it knows, and refuses a malformed request", () => {
    const parsed = parseRequest({ version: 1, ...request(), extra: "x", choice: "1", to: [{ pid: "1" }, { pid: 2, client: "Codex" }] });
    expect(parsed).not.toHaveProperty("extra");
    expect(parsed).not.toHaveProperty("choice");
    expect(parsed?.to).toEqual([{ pid: 2, client: "Codex" }]);
    expect(parseRequest({ version: 1, ...request(), kind: "other" })).toBeNull();
    expect(parseRequest({ version: 2, ...request() })).toBeNull();
    expect(parseRequest({ version: 1, ...request(), id: "../x" })).toBeNull();
  });
});

describe("requestState", () => {
  it("reads sent, taken, answered, a question, and not taken", () => {
    expect(requestState(null, { inMailbox: true, live: false })).toBe("sent");
    // An older server takes messages without saying so
    expect(requestState(null, { inMailbox: false, live: true })).toBe("sent");
    expect(requestState(null, { inMailbox: false, live: false })).toBe("not-taken");
    expect(requestState({ taken: AT, answers: [] }, { inMailbox: false, live: false })).toBe("taken");
    expect(requestState({ answers: [reply("Done.")] }, { inMailbox: false, live: false })).toBe("answered");
    expect(requestState({ answers: [reply("Which?", { options: ["A", "B"] })] }, { inMailbox: false, live: false })).toBe("question");
    expect(requestState({ answers: [reply("Why?", { kind: "question" })] }, { inMailbox: false, live: false })).toBe("question");
  });

  it("merges both files into what the app shows, with the answers the user hasn't seen", async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-requests-"));
    await writeRequest(dataDir, request({ seen: undefined }));
    await answerRequest(dataDir, ID, reply("Done."), false);
    const [found] = await readRequests(dataDir, "/ws");
    if (found === undefined) throw new Error("No request");
    const view = requestView(found.record, found.agent, { inMailbox: false, live: false });
    expect(view).toMatchObject({ id: ID, state: "answered", done: false, takenBy: "Claude Code" });
    expect(view).not.toHaveProperty("version");
    expect(unseenAnswers(view)).toHaveLength(1);
    expect(unseenAnswers({ ...view, seen: new Date(Date.now() + 1000).toISOString() })).toHaveLength(0);
  });
});

describe("messages to several sessions", () => {
  it("share the request's id, and one still waiting is found", async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-requests-"));
    await postMessage(dataDir, 1, "Hi", undefined, { id: ID });
    await postMessage(dataDir, 2, "Hi", undefined, { id: ID });
    expect(await messageWaiting(dataDir, ID)).toBe(true);
    expect(await messageWaiting(dataDir, "00000000-0000-4000-8000-000000000009")).toBe(false);
  });
});
