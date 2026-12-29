/**
 * schemas.ts — The arguments of the MCP tools that call a session (server.ts),
 * checked again by the Folio server, which takes them from the socket as
 * unknown (serve/sessions.ts). Their descriptions are the agent's
 * instructions.
 */

import { z } from "zod";
import { PROGRESS_MAX } from "../../core/src/requestTypes";

/** folio_list_documents's arguments. */
export const listInput = z.object({
  folder: z.string().optional().describe("Only documents in this folder: absolute, or relative to the project"),
  status: z.string().optional().describe("Only documents with this status, e.g. proposed"),
  tag: z.string().optional().describe("Only documents with this tag"),
  withOpenNotes: z.boolean().optional().describe("Only documents with review notes waiting on you"),
});

/** folio_get_review_notes's arguments. */
export const notesInput = z.object({
  paths: z.array(z.string()).optional().describe("Documents to get notes for: absolute, or relative to the project"),
  includeSent: z.boolean().optional().describe("Also notes sent before and not answered yet"),
  includeAddressed: z.boolean().optional().describe("Also notes already marked addressed"),
});

/** folio_reply's arguments. */
export const replyInput = z.object({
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
});

/** folio_progress's arguments. */
export const progressInput = z.object({
  messageId: z.string().describe("The user's message from Folio you're working on, as its line gives it (8 hex digits)"),
  text: z.string().min(1).max(PROGRESS_MAX).describe(`What you're doing now, in a few words of plain text: one line, ${PROGRESS_MAX} characters at most`),
});

/** folio_add_notes's arguments. */
export const addNotesInput = z.object({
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
});
