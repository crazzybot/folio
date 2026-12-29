/**
 * demo/documents.ts — The live demo's documents: the bundle's, with the
 * revisions made in this browser in place of the originals. A revision is a
 * prepared text in the bundle (`agentRounds`), so only which documents are
 * revised is kept, not their text; a reload shows them as they were left.
 *
 * What the lists show of a revised document (title, headings, status) is
 * read from its new text by the scanner's own functions, so it's what the
 * app would show.
 */

import { extractHeadings, extractTitle } from "../../../packages/core/src/headings";
import { extractMeta } from "../../../packages/core/src/metadata";
import type { DocumentMeta } from "../types";
import type { MarksStorage } from "./marks";

export const REVISED_STORAGE_KEY = "folio.demo.revised";
const VERSION = 1;

/** What the simulated agent (agent.ts) does with a document. */
export interface AgentRound {
  /** The document's text after the round. */
  revision: string;
  /** Its answers to notes on the passages the revision rewrites. */
  replies: AgentReply[];
}

export interface AgentReply {
  /** The text before the round that a note must be on. */
  passage: string;
  /** The text that stands there after it. */
  replacement: string;
  text: string;
}

/** What's kept under REVISED_STORAGE_KEY. */
interface Saved {
  version: number;
  /** When each revised document was revised, by id. */
  documents: Record<string, string>;
}

/** `meta` as a scan would return it with `text` in the file since `at`. */
function revisedMeta(meta: DocumentMeta, text: string, at: string): DocumentMeta {
  const { meta: _old, ...rest } = meta;
  const fields = extractMeta(text);
  return {
    ...rest,
    title: extractTitle(text, meta.filename.replace(/\.[^.]+$/, "")),
    modified: at,
    headings: extractHeadings(text),
    ...(fields === null ? {} : { meta: fields }),
  };
}

export class DemoDocuments {
  /** When each revised document was revised, by id. */
  private revised: Map<string, string>;
  private storage: MarksStorage | null;

  /**
   * @param originals the bundle's documents, in list order
   * @param texts     their Markdown, by document id
   * @param rounds    the revisions there are, by document id
   * @param storage   where the revised ids are kept; null keeps them in memory
   */
  constructor(
    private readonly originals: readonly DocumentMeta[],
    private readonly texts: Readonly<Record<string, string>>,
    private readonly rounds: Readonly<Record<string, AgentRound>>,
    storage: MarksStorage | null,
  ) {
    this.storage = storage;
    this.revised = this.load();
  }

  private load(): Map<string, string> {
    try {
      const raw = this.storage?.getItem(REVISED_STORAGE_KEY);
      if (raw == null) return new Map();
      const saved = JSON.parse(raw) as Saved;
      if (saved.version !== VERSION || typeof saved.documents !== "object") return new Map();
      // A later demo may have dropped a revision: that document is the original again
      return new Map(Object.entries(saved.documents).filter(([id]) => this.rounds[id] !== undefined));
    } catch {
      return new Map(); // Unreadable or damaged: the originals
    }
  }

  private save(): void {
    try {
      const saved: Saved = { version: VERSION, documents: Object.fromEntries(this.revised) };
      this.storage?.setItem(REVISED_STORAGE_KEY, JSON.stringify(saved));
    } catch {
      this.storage = null; // From now on, in memory only
    }
  }

  /** The documents as they are now, in list order. */
  list(): DocumentMeta[] {
    return this.originals.map((meta) => {
      const at = this.revised.get(meta.id);
      const text = this.rounds[meta.id]?.revision;
      return at === undefined || text === undefined ? structuredClone(meta) : revisedMeta(meta, text, at);
    });
  }

  /** A document's text now; undefined when it isn't in the bundle. */
  text(id: string): string | undefined {
    return this.revised.has(id) ? this.rounds[id]?.revision : this.texts[id];
  }

  /** What the agent can still do with a document: undefined when it has no round, or has had it. */
  round(id: string): AgentRound | undefined {
    return this.revised.has(id) ? undefined : this.rounds[id];
  }

  /** Every document's text now, by id. */
  contents(): Record<string, string> {
    return Object.fromEntries(this.originals.map(({ id }) => [id, this.text(id) ?? ""]));
  }

  /** Every text a document has or had, revised or not: for the versions read. */
  versions(): string[] {
    return [...Object.values(this.texts), ...Object.values(this.rounds).map((round) => round.revision)];
  }

  /** Put a document's revision in place; false when it has none, or is revised already. */
  revise(id: string): boolean {
    if (this.texts[id] === undefined || this.rounds[id] === undefined || this.revised.has(id)) return false;
    this.revised.set(id, new Date().toISOString());
    this.save();
    return true;
  }

  /** Back to the originals. */
  reset(): void {
    this.revised.clear();
    try {
      this.storage?.removeItem(REVISED_STORAGE_KEY);
    } catch {
      this.storage = null;
    }
  }
}
