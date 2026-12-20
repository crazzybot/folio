/**
 * server.ts — The MCP server: six tools over Folio (folio.ts) for a coding
 * agent. The descriptions are the agent's instructions, so they say what to
 * do with the notes as well as what each tool returns.
 */

import { CLIENT_INFO_META_KEY, McpServer } from "@modelcontextprotocol/server";
import type { CallToolResult, ServerContext } from "@modelcontextprotocol/server";
import { z } from "zod";
import { defaultDataDir } from "../../core/src/marks";
import { agentName, Folio, FolioError } from "./folio";
import { launcherWord, shellWord } from "./launcher";
import { ServerTooOld } from "./serve/client";
import { openDeps, openWorkspace } from "./serve/open";
import type { OpenDeps } from "./serve/open";
import { VERSION } from "./version";

const text = (value: string): CallToolResult => ({ content: [{ type: "text", text: value }] });
// Under the tool-call timeouts of the clients we know; the agent calls again
const DEFAULT_WAIT_SECONDS = 240;
const PROGRESS_MS = 15_000;

const refusal =(value: string): CallToolResult => ({ content: [{ type: "text", text: value }], isError: true });

/** A tool's work, with Folio's refusals told to the agent rather than failing the call. */
async function answer(work: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof FolioError) return refusal(err.message);
    throw err;
  }
}

export interface ServerOptions {
  /**
   * The background wait's launcher (launcher.ts), when the server could
   * write it: the command starts with it, so one permission rule allows
   * every round. Without it, the command runs this server's node and script.
   */
  launcher?: string | null;
  /** What folio_open touches (serve/open.ts); by default the desktop app, the Folio server and the browser. */
  open?: OpenDeps;
}

export function createServer(folio: Folio, options: ServerOptions = {}): McpServer {
  const server = new McpServer(
    { name: "folio", title: "Folio", version: VERSION },
    {
      instructions:
        "Folio is where the user reads and reviews this project's Markdown documents. " +
        "Use these tools when the user asks you to address, apply or work through their review notes or comments from Folio. " +
        "When the user asks for a change, choose the way by what a wrong start would cost, and say which in one line. " +
        "Build first for new work, UI and most changes: build it and keep the specs and ADRs in step as you go, " +
        "record each decision and its reason, ask only what blocks you, and never quietly change a rule a document states. " +
        "Decide first for a stored or shared format, a public interface or protocol, a migration or a security boundary, " +
        "or when the user or the project's CLAUDE.md asks to agree on documents before code: draft, then plan, then implement.",
    },
  );

  /** Who's calling, for the replies' author and the round: from the request, or the session's opening. */
  const client = (ctx: ServerContext): string => {
    const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined;
    const info = envelope?.[CLIENT_INFO_META_KEY] as { name?: unknown } | undefined;
    const name = typeof info?.name === "string" ? info.name : server.server.getClientVersion()?.name;
    return agentName(name);
  };

  server.registerTool(
    "folio_list_documents",
    {
      title: "List documents",
      description:
        `List the Markdown documents under ${folio.root} that Folio shows: absolute path, title, status, tags, ` +
        "and how many review notes are waiting on you (openNotes). Filter by folder, status (as written in the document, e.g. proposed), tag, " +
        "or withOpenNotes to find the documents the user has left notes on.",
      inputSchema: z.object({
        folder: z.string().optional().describe("Only documents in this folder: absolute, or relative to the project"),
        status: z.string().optional().describe("Only documents with this status, e.g. proposed"),
        tag: z.string().optional().describe("Only documents with this tag"),
        withOpenNotes: z.boolean().optional().describe("Only documents with review notes waiting on you"),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input) =>
      answer(async () => {
        const documents = await folio.listDocuments(input);
        if (documents.length === 0) return text("No documents match.");
        return text(JSON.stringify(documents, null, 2));
      }),
  );

  server.registerTool(
    "folio_get_review_notes",
    {
      title: "Get review notes",
      description:
        "Get the review notes the user left in Folio on documents in this project: each quoted passage with its file, lines and section, " +
        "the user's comment, the replies so far, and notes on documents as a whole (including status changes to make). " +
        "Without paths, every document with notes not yet sent to you. " +
        "Then edit the documents yourself to address the notes, keeping each document's structure and language; Folio never edits files. " +
        "Answer every note you acted on or have a question about with folio_reply. " +
        "Fetching marks the notes as sent, so a second call returns only new ones unless includeSent is set.",
      inputSchema: z.object({
        paths: z.array(z.string()).optional().describe("Documents to get notes for: absolute, or relative to the project"),
        includeSent: z.boolean().optional().describe("Also notes sent before and not answered yet"),
        includeAddressed: z.boolean().optional().describe("Also notes already marked addressed"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (input, ctx) =>
      answer(async () => {
        const notes = await folio.reviewNotes(input, client(ctx));
        if (notes === null) {
          return text(
            "No review notes to send. Notes already sent are left out unless includeSent is set, addressed ones unless includeAddressed is set; " +
              "notes the user marked private are never sent.",
          );
        }
        return text(
          `${notes.text}\n\n---\n` +
            "Answer each note with folio_reply: noteId as given after \"note\" on its location line; " +
            "for a document's overall note or status change, its path instead. " +
            "Set addressed when you changed the document to address it, recording the user's answer to your question included; leave it out to ask a question or explain why not. " +
            "When your edit replaced a note's quoted text, give the new text as passage.",
        );
      }),
  );

  server.registerTool(
    "folio_wait_for_review",
    {
      title: "Wait for review notes",
      description:
        `Wait until the user sends you review notes from Folio on documents under ${folio.root}, then get them as folio_get_review_notes does. ` +
        "Use it when the user asks you to wait for their review, or to keep reviewing in a loop. " +
        "Address the notes and answer each with folio_reply, then call this again with the since value it gave you, " +
        "until the user tells you to stop, ends the loop in Folio, closes the folder there or quits Folio. When it returns without notes, call it again with the same since.",
      inputSchema: z.object({
        since: z.string().optional().describe("The since value from the last call: notes sent after it. Leave it out the first time"),
        timeoutSeconds: z
          .number()
          .int()
          .min(10)
          .max(1800)
          .optional()
          .describe(`How long to wait before returning without notes (default ${DEFAULT_WAIT_SECONDS})`),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input, ctx) =>
      answer(async () => {
        // Progress keeps the call alive in clients that reset their timeout on it
        const token = ctx.mcpReq._meta?.progressToken;
        let beats = 0;
        const progress =
          token === undefined
            ? undefined
            : setInterval(() => {
                void ctx.mcpReq
                  .notify({
                    method: "notifications/progress",
                    params: { progressToken: token, progress: ++beats, message: "Waiting for review notes from Folio" },
                  })
                  .catch(() => undefined);
              }, PROGRESS_MS);
        // Fixed now, so notes sent while this call waits are still found by the next one
        const since = input.since ?? new Date().toISOString();
        try {
          const sent = await folio.waitForReview(
            { since, timeoutMs: (input.timeoutSeconds ?? DEFAULT_WAIT_SECONDS) * 1000, signal: ctx.mcpReq.signal },
            client(ctx),
          );
          if (sent === "ended") {
            return text(
              "The user ended the review loop in Folio. Stop waiting: don't call folio_wait_for_review again unless the user asks you to. " +
                "Tell them in one line that the loop has ended.",
            );
          }
          if (sent === "closed") {
            return text(
              "The user closed this folder in Folio, which ends the review loop. Stop waiting: don't call folio_wait_for_review again unless the user asks you to. " +
                "Tell them in one line that the loop ended because the folder was closed in Folio.",
            );
          }
          if (sent === "quit") {
            return text(
              "Folio was closed, which ends the review loop. Stop waiting: don't call folio_wait_for_review again unless the user asks you to. " +
                "Tell them in one line that the loop ended because Folio was closed.",
            );
          }
          if (sent === null) {
            return text(
              `No notes sent yet. Call folio_wait_for_review again with since: "${since}" to keep waiting, unless the user asked you to stop.`,
            );
          }
          // What the message is about, named on its line: the agent reads it first
          const about =
            sent.about === undefined
              ? ""
              : `It's about ${sent.about.kind === "document" ? "the document" : "the documents in"} ${sent.about.path}: read ${sent.about.kind === "document" ? "it" : "them"} first if you don't have ${sent.about.kind === "document" ? "it" : "them"} in mind. `;
          // A message the app keeps as a request: answered in Folio, where the user reads it (request-answers.md)
          const answerIt =
            sent.requests === undefined
              ? ""
              : `When you've done what ${sent.requests.length === 1 ? "the message" : "each message"} asks, or can't, answer it with folio_reply and ` +
                `${sent.requests.map((id) => `messageId: "${id}"`).join(" or ")} (from its line), in a sentence or two: ` +
                "addressed: true when it's done; a question, with options when it's a choice, when you need the user to decide. " +
                "A message that asks you to stop the loop needs no answer. ";
          if (sent.notes === 0) {
            // A message alone, from the Send dialog: nothing to reply to
            return text(
              `${sent.text}\n\n---\n` +
                "This is a message from the user, sent from Folio, with no notes: do what it asks, as if they had typed it here. " +
                about +
                answerIt +
                "If it asks you to stop the review loop, stop and tell them in one line. " +
                `Otherwise, once it's done, call folio_wait_for_review with since: "${sent.since}" for the next round.`,
            );
          }
          return text(
            `${sent.text}\n\n---\n` +
              (sent.message === undefined ? "" : "The message at the top is from the user: it frames these notes, so do what it asks with them. " + about + answerIt) +
              "Answer each note with folio_reply: noteId as given after \"note\" on its location line; " +
              "for a document's overall note or status change, its path instead. " +
              "Set addressed when you changed the document to address it, recording the user's answer to your question included; leave it out to ask a question or explain why not. " +
              `Then call folio_wait_for_review with since: "${sent.since}" for the next round, unless the user asked you to stop.`,
          );
        } finally {
          clearInterval(progress);
        }
      }),
  );

  server.registerTool(
    "folio_background_wait",
    {
      title: "Wait for review notes in the background",
      description:
        "For a review loop in an agent that can run a shell command in the background and be woken when it exits (Claude Code's Bash with run_in_background). " +
        "Returns a command line: run it in the background and end your turn, so the session stays free while the user reviews. " +
        "When notes are sent from Folio the command exits and says to fetch them with folio_wait_for_review and the since it prints, which returns them at once. " +
        "Address them, answer each with folio_reply, then call this again with the since the fetch gave you. " +
        "Without background commands, use folio_wait_for_review instead.",
      inputSchema: z.object({
        since: z.string().optional().describe("The since value from the last fetch: notes sent after it. Leave it out the first time"),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input, ctx) =>
      answer(async () => {
        const since = input.since ?? new Date().toISOString();
        if (Number.isNaN(Date.parse(since))) throw new FolioError(`${since} isn't a time: pass the since value Folio gave you, or leave it out`);
        // This very server's bundle and Node, through the launcher it wrote
        // when there is one: the command is always the same version
        const launcher = options.launcher ?? null;
        const start =
          launcher !== null ? launcherWord(launcher) : [process.execPath, process.argv[1] ?? "folio-mcp", "wait"].map(shellWord).join(" ");
        const flags = ["--root", folio.root];
        // The launcher's folder is the data folder's: the default needs no flag
        if (folio.dataDir !== defaultDataDir()) flags.push("--data-dir", folio.dataDir);
        flags.push("--session", String(folio.session), "--since", since, "--client", client(ctx));
        return text(
          `Run this command in the background (Bash, run_in_background: true), then tell the user once that you're waiting for notes from Folio and that they can ask you for anything meanwhile, and end your turn:\n\n` +
            `${start} ${flags.map(shellWord).join(" ")}\n\n` +
            "It prints nothing until it exits. Its one line of output says what to do next. " +
            "If the user asks you to stop the loop, stop the background command.",
        );
      }),
  );

  server.registerTool(
    "folio_open",
    {
      title: "Open the workspace in Folio",
      description:
        "Open this project in Folio, for the user to read and review its documents: in the Folio desktop app when it's installed, else in a browser tab. " +
        "Use it when the user asks to open Folio, or runs /folio:open. With browser: true, a browser tab even with the app installed. " +
        "Then start the review loop as the result says.",
      inputSchema: z.object({
        browser: z.boolean().optional().describe("A browser tab even when the desktop app is installed"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (input) =>
      answer(async () => {
        // This very server's bundle starts the Folio server: always the same version
        const deps = options.open ?? openDeps(folio.dataDir, { node: process.execPath, script: process.argv[1] ?? "folio-mcp" });
        let opened;
        try {
          opened = await openWorkspace(folio.root, { browser: input.browser === true }, deps);
        } catch (error) {
          if (error instanceof ServerTooOld) throw new FolioError(error.message);
          throw error;
        }
        const said =
          opened.kind === "desktop"
            ? `Opened ${folio.root} in the Folio app.`
            : opened.kind === "tab"
              ? `Opened ${folio.root} in a browser tab.`
              : opened.kind === "attention"
                ? `A browser tab already shows ${folio.root}: it's asking for the user's attention.`
                : `No browser could be opened here. Give the user this link to open ${folio.root} in Folio (it's theirs alone: don't share it elsewhere):\n\n${opened.url}`;
        return text(
          `${said}\n\nNow start the review loop: call folio_background_wait and run its command in the background, ` +
            "or, without background commands, call folio_wait_for_review. Tell the user in one line where Folio opened and that you're waiting for the notes they send.",
        );
      }),
  );

  server.registerTool(
    "folio_reply",
    {
      title: "Reply to a note or message",
      description:
        "Answer one of the user's review notes in Folio, where they read it next to the passage, or a message the user sent you from Folio (messageId). " +
        "Say what you changed and set addressed: true, or explain why you didn't change it, or ask a question (addressed left out: the note waits for the user's answer). " +
        "When your reply asks the user something, set kind: question, so Folio marks the note as a question waiting on them; when the question is a choice, give 2 to 4 options instead: the user picks one with a click, or answers in words. " +
        "If your edit replaced the quoted text, give the text that now stands in its place as passage, copied exactly from the file as it is now: Folio highlights it and keeps the note on it. " +
        "Recording the user's answer to your question in the document is a change too: set addressed. " +
        "Say what you changed, never that the note is resolved: the user resolves or reopens addressed notes; you can't resolve, edit or delete them. Keep replies short: a sentence or two. " +
        "For a message (its line reads \"Message from the user (message 1a2b3c4d)\"), give messageId instead of noteId once you've done what it asks or can't: " +
        "what you did, with addressed: true when it's done (\"Committed abc123 on feat/x\"), or a question, with options when it's a choice.",
      inputSchema: z.object({
        noteId: z.string().optional().describe("The note's id from folio_get_review_notes (8 hex digits)"),
        path: z.string().optional().describe("Instead of noteId: the document whose overall note (or status change) you're answering"),
        messageId: z
          .string()
          .optional()
          .describe("Instead of noteId: the user's message from Folio you're answering, as its line gives it (8 hex digits)"),
        text: z.string().min(1).max(10_000).describe("Your reply, in Markdown"),
        addressed: z.boolean().optional().describe("true when you changed the document to address the note, or did what the message asked"),
        passage: z
          .string()
          .min(1)
          .max(20_000)
          .optional()
          .describe("The text that replaced the quoted passage, copied exactly from the file after your edit (a note on a passage only)"),
        options: z
          .array(z.string().min(1).max(200))
          .min(2)
          .max(4)
          .optional()
          .describe("For a question that's a choice: 2 to 4 options, one line each; leave addressed out (a note on a passage only)"),
        kind: z
          .enum(["question"])
          .optional()
          .describe("question when your reply asks the user something to answer in words; leave addressed out"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (input, ctx) => answer(async () => text(await folio.reply(input, client(ctx)))),
  );

  server.registerTool(
    "folio_add_notes",
    {
      title: "Add notes for the user",
      description:
        "Put your questions about a document on the passages they're about, as notes the user answers in Folio next to the text, " +
        "instead of asking in the conversation. Use it for decisions about the content (\"Should the export include private marks?\", " +
        "\"Postgres or SQLite?\"), not to ask permission for an action. " +
        "kind: question for an answer in words; decision for a choice between 2 to 4 options, which the user picks with one click; " +
        "comment to tell them something that needs no answer (\"Assumed X here\"). " +
        "Each passage is copied exactly from the file as it is now, short and specific: a sentence or a phrase, unique in the document. " +
        "If one isn't in the file, nothing is saved. The user's answers come with their next review notes (folio_get_review_notes or folio_wait_for_review): " +
        "record each decision in the document and answer the note with folio_reply, addressed: true.",
      inputSchema: z.object({
        path: z.string().describe("The document: absolute, or relative to the project"),
        notes: z
          .array(
            z.object({
              passage: z.string().min(1).max(20_000).describe("The text the note is on, copied exactly from the file"),
              text: z.string().min(1).max(10_000).describe("Your question or comment, in Markdown"),
              kind: z.enum(["question", "decision", "comment"]),
              options: z
                .array(z.string().min(1).max(200))
                .min(2)
                .max(4)
                .optional()
                .describe("A decision's options, one line each; only for kind: decision"),
            }),
          )
          .min(1)
          .max(20)
          .describe("Up to 20 notes on this document"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (input, ctx) => answer(async () => text(await folio.addNotes(input, client(ctx)))),
  );

  return server;
}
