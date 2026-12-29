import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import type { JSONRPCMessage } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { postMessage } from "../../core/src/agents";
import { MarksStore, realPath } from "../../core/src/marks";
import { png } from "../../core/test/fixtures";
import { Folio } from "../src/folio";
import { createServer } from "../src/server";
import type { ServerOptions } from "../src/server";

/** A session with the server as an agent opens it, sending raw JSON-RPC. */
async function session(folio: Folio, clientName: string, options: ServerOptions = {}) {
  const [agent, end] = InMemoryTransport.createLinkedPair();
  const answers = new Map<number, (message: JSONRPCMessage) => void>();
  agent.onmessage = (message) => {
    if ("id" in message && typeof message.id === "number") answers.get(message.id)?.(message);
  };
  await createServer(folio, options).connect(end);
  await agent.start();
  let id = 0;
  const request = (method: string, params: Record<string, unknown>) =>
    new Promise<Record<string, unknown>>((resolve) => {
      const n = ++id;
      answers.set(n, (message) => resolve(message as unknown as Record<string, unknown>));
      void agent.send({ jsonrpc: "2.0", id: n, method, params } as JSONRPCMessage);
    });
  await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: clientName, version: "1" } });
  await agent.send({ jsonrpc: "2.0", method: "notifications/initialized" } as JSONRPCMessage);
  const callTool = async (name: string, args: Record<string, unknown>) => {
    const { result } = (await request("tools/call", { name, arguments: args })) as { result: { content: { text: string }[]; isError?: boolean } };
    return { text: result.content[0]?.text ?? "", isError: result.isError === true };
  };
  return { request, callTool };
}

describe("the MCP server", () => {
  it("serves the eight tools and signs replies with the client's name", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-root-"));
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-data-"));
    const doc = path.join(root, "plan.md");
    writeFileSync(doc, "# Plan\n\nWe ship on Friday.\n");
    const store = new MarksStore(dataDir);
    const h = await store.addHighlight(doc, {
      color: "yellow",
      note: "Which Friday?",
      quote: { exact: "ship on Friday", prefix: "", suffix: "" },
      position: { start: 3, end: 17 },
    });
    const { request, callTool } = await session(new Folio({ root, dataDir, settings: () => ({}), watch: false }), "claude-code");

    const tools = (await request("tools/list", {})) as { result: { tools: { name: string }[] } };
    expect(tools.result.tools.map((t) => t.name)).toEqual(["folio_list_documents", "folio_get_review_notes", "folio_wait_for_review", "folio_background_wait", "folio_open", "folio_reply", "folio_progress", "folio_add_notes"]);

    const notes = await callTool("folio_get_review_notes", {});
    expect(notes.text).toContain(`note ${h.id.slice(0, 8)}`);
    expect(notes.text).toContain("Answer each note with folio_reply");

    const reply = await callTool("folio_reply", { noteId: h.id.slice(0, 8), text: "The 14th.", addressed: true });
    expect(reply.isError).toBe(false);
    const [[, record] = []] = await store.records();
    expect(record?.highlights[0]?.replies?.[0]?.author).toEqual({ kind: "agent", name: "Claude Code" });
    expect(record?.rounds?.[0]?.client).toBe("Claude Code");

    // Folio's refusals reach the agent as tool errors
    const refused = await callTool("folio_reply", { noteId: "deadbeef", text: "Hi" });
    expect([refused.isError, refused.text]).toEqual([true, `No note deadbeef under ${realPath(root)}`]);
  });

  it("has every tool the plugin's skills tell the agent to call", async () => {
    // The skills (plugins/folio/skills/) are text an agent follows: a tool
    // renamed here would break them without failing anything else
    const skills = path.join(__dirname, "..", "..", "..", "plugins", "folio", "skills");
    const named = new Set<string>();
    for (const skill of readdirSync(skills)) {
      const text = readFileSync(path.join(skills, skill, "SKILL.md"), "utf8");
      for (const [name] of text.matchAll(/\bfolio_[a-z_]+/g)) named.add(name);
    }
    const root = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-root-"));
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-data-"));
    const { request } = await session(new Folio({ root, dataDir, settings: () => ({}), watch: false }), "claude-code");
    const tools = (await request("tools/list", {})) as { result: { tools: { name: string }[] } };
    const known = new Set(tools.result.tools.map((t) => t.name));
    expect(named.size).toBeGreaterThan(0);
    expect([...named].filter((name) => !known.has(name))).toEqual([]);
  });

  it("gives the background wait's command line, for this session", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "folio mcp root-"));
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-data-"));
    const { callTool } = await session(new Folio({ root, dataDir, settings: () => ({}), watch: false }), "claude-code");
    const since = "2026-11-27T18:48:02.000Z";
    const { text } = await callTool("folio_background_wait", { since });
    const command = text.split("\n").find((line) => line.includes(" wait ")) ?? "";
    expect(command).toContain(`--session ${process.pid} --since ${since} --client 'Claude Code'`);
    // A root with a space is one quoted word
    expect(command).toContain(`--root '${realPath(root)}'`);
    expect(text).toContain("run_in_background");

    const refused = await callTool("folio_background_wait", { since: "yesterday" });
    expect(refused.isError).toBe(true);
  });

  it("starts the command with the launcher, as the permission rule names it", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-root-"));
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-data-"));
    const launcher = path.join(dataDir, "bin", "folio-wait");
    const { callTool } = await session(new Folio({ root, dataDir, settings: () => ({}), watch: false }), "claude-code", { launcher });
    const { text } = await callTool("folio_background_wait", { since: "2026-11-27T18:48:02.000Z" });
    const command = text.split("\n").find((line) => line.includes("--session")) ?? "";
    expect(command.startsWith(`${launcher} --root `)).toBe(true);
    // Not the default data folder: the wait is told which
    expect(command).toContain(`--data-dir ${dataDir}`);
  });

  it("hands a message sent alone to the agent, with nothing to reply to", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-root-"));
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-data-"));
    const { callTool } = await session(new Folio({ root, dataDir, settings: () => ({}), watch: false }), "claude-code");
    await postMessage(dataDir, process.pid, "Stop the loop.");
    const { text } = await callTool("folio_wait_for_review", { timeoutSeconds: 10 });
    expect(text.startsWith("Message from the user: Stop the loop.\n\n---\n")).toBe(true);
    expect(text).toContain("with no notes: do what it asks");
    expect(text).not.toContain("folio_reply");
  });

  it("says what a message is about, on its line and in what to do", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-root-"));
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-data-"));
    const { callTool } = await session(new Folio({ root, dataDir, settings: () => ({}), watch: false }), "claude-code");
    const doc = path.join(root, "spec.md");
    await postMessage(dataDir, process.pid, "Implement it", { kind: "document", path: doc });
    const { text } = await callTool("folio_wait_for_review", { timeoutSeconds: 10 });
    expect(text.startsWith(`Message from the user, about ${doc}: Implement it\n\n---\n`)).toBe(true);
    expect(text).toContain(`It's about the document ${doc}: read it first`);
  });

  it("returns a note's screenshots as images, each named", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-root-"));
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-data-"));
    const doc = path.join(root, "plan.md");
    writeFileSync(doc, "# Plan\n\nWe ship on Friday.\n");
    const store = new MarksStore(dataDir);
    const image = await store.images.save(png(800, 600));
    const h = await store.addHighlight(doc, { color: "yellow", quote: { exact: "ship on Friday", prefix: "", suffix: "" }, position: { start: 3, end: 17 } });
    await store.updateHighlight(doc, h.id, { note: "Which Friday?", images: [image] });
    const { request } = await session(new Folio({ root, dataDir, settings: () => ({}), watch: false }), "claude-code");
    const { result } = (await request("tools/call", { name: "folio_get_review_notes", arguments: {} })) as { result: { content: Record<string, string>[] } };
    expect(result.content[0]?.["text"]).toContain("look at each before you act on its note");
    expect(result.content.slice(1)).toEqual([
      { type: "text", text: `Image 1, note ${h.id.slice(0, 8)}: ${image.sha1}.png` },
      { type: "image", mimeType: "image/png", data: png(800, 600).toString("base64") },
    ]);
  });
});
