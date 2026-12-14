/**
 * reviewNotes.ts — Copy review notes' formatting, shared with the MCP server:
 * it lives in the core (packages/core/src/reviewNotes.ts).
 */

export {
  defaultIntro,
  formatReviewNotes,
  reviewPath,
  shortNoteId,
  statusRequest,
} from "../../packages/core/src/reviewNotes";
export type { MessageAbout, ReviewDocument, ReviewNote, ReviewNotes, UserMessage } from "../../packages/core/src/reviewNotes";
