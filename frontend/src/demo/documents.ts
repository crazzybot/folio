/**
 * demo/documents.ts — The live demo's documents: the bundle's, with the
 * revisions made in this browser in place of the originals. A revision is a
 * prepared text in the bundle (`agentRounds`), so only which documents are
 * revised is kept, not their text; a reload shows them as they were left.
 *
 * What the lists show of a revised document (title, headings, status) is
 * read from its new text by the scanner's own functions, so it's what the
 * app would show.
 *
 * The guide's project (demo/guide/) goes through stages instead, which add
 * documents as well as replace them. Which stage it's at is kept the same way.
 */

import { extractHeadings, extractTitle } from "../../../packages/core/src/headings";
import { extractMeta } from "../../../packages/core/src/metadata";
import type { DocumentMeta } from "../types";
import type { MarksStorage } from "./marks";

export const REVISED_STORAGE_KEY = "folio.demo.revised";
export const STAGE_STORAGE_KEY = "folio.demo.stage";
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

/** A document at one of the guide's stages, as a scan of the project then finds it. */
export interface StageDocument {
  meta: DocumentMeta;
  content: string;
}

/**
 * What one of the guide's stages adds or replaces, by document id: one
 * version, or one for each option when the text depends on the choice.
 */
export type GuideStage = Record<string, StageDocument[]>;

/** Where the guide's project is; kept under STAGE_STORAGE_KEY. */
interface StageState {
  version: number;
  /** When each stage so far was applied, in order. */
  applied: string[];
  /** The option chosen, by its place in the list; null before a stage depends on it. */
  choice: number | null;
}

const OPEN_TASK = /^([ \t]*[-*+] )\[ \]/gm;

/** `text` with its first `count` open tasks ticked. */
function withTicked(text: string, count: number): string {
  let left = count;
  return text.replace(OPEN_TASK, (task, bullet: string) => (left-- > 0 ? `${bullet}[x]` : task));
}

const openTasks = (text: string) => text.match(OPEN_TASK)?.length ?? 0;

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
  private stage: StageState;
  /** The open tasks of the guide's stage ticked so far, while it's built; not kept, as the build starts over. */
  private ticked = 0;

  /**
   * @param originals the bundle's documents, in list order
   * @param texts     their Markdown, by document id
   * @param rounds    the revisions there are, by document id
   * @param storage   where the revised ids and the stage are kept; null keeps them in memory
   * @param stages    the guide's, in order; none for the sample repository
   */
  constructor(
    private readonly originals: readonly DocumentMeta[],
    private readonly texts: Readonly<Record<string, string>>,
    private readonly rounds: Readonly<Record<string, AgentRound>>,
    storage: MarksStorage | null,
    private readonly stages: readonly GuideStage[] = [],
  ) {
    this.storage = storage;
    this.revised = this.load();
    this.stage = this.loadStage();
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

  private loadStage(): StageState {
    const start: StageState = { version: VERSION, applied: [], choice: null };
    try {
      const raw = this.storage?.getItem(STAGE_STORAGE_KEY);
      if (raw == null) return start;
      const saved = JSON.parse(raw) as StageState;
      const { version, applied, choice } = saved;
      const valid = version === VERSION && Array.isArray(applied) && applied.every((at) => typeof at === "string") && (choice === null || Number.isInteger(choice));
      // A later demo may have fewer stages
      return valid ? { version, applied: applied.slice(0, this.stages.length), choice } : start;
    } catch {
      return start; // Unreadable or damaged: the start
    }
  }

  private save(): void {
    try {
      const saved: Saved = { version: VERSION, documents: Object.fromEntries(this.revised) };
      this.storage?.setItem(REVISED_STORAGE_KEY, JSON.stringify(saved));
      if (this.stages.length > 0) this.storage?.setItem(STAGE_STORAGE_KEY, JSON.stringify(this.stage));
    } catch {
      this.storage = null; // From now on, in memory only
    }
  }

  /** A stage's version of a document, for the option chosen. */
  private version(versions: readonly StageDocument[]): StageDocument | undefined {
    return versions[this.stage.choice ?? 0] ?? versions[0];
  }

  /** The documents the stages so far added or replaced, as the last of them left each. */
  private staged(): Map<string, StageDocument> {
    const staged = new Map<string, StageDocument>();
    for (const [i, at] of this.stage.applied.entries()) {
      for (const [id, versions] of Object.entries(this.stages[i] ?? {})) {
        const found = this.version(versions);
        if (found === undefined) continue;
        // Dated by the visitor's own steps, not by when the demo was built
        const created = (staged.get(id)?.meta ?? this.originals.find((meta) => meta.id === id))?.created ?? at;
        staged.set(id, { content: found.content, meta: { ...found.meta, created, modified: at } });
      }
    }
    if (this.ticked === 0) return staged;
    for (const [id, { meta, content }] of staged) {
      const text = withTicked(content, this.ticked);
      staged.set(id, { content: text, meta: revisedMeta(meta, text, meta.modified ?? meta.created) });
    }
    return staged;
  }

  /** The documents there are now, before revisions, in list order. */
  private base(): DocumentMeta[] {
    if (this.stage.applied.length === 0) return [...this.originals];
    const staged = this.staged();
    const kept = this.originals.filter((meta) => !staged.has(meta.id));
    // As the scanner sorts them
    return [...kept, ...[...staged.values()].map(({ meta }) => meta)].sort((a, b) => (a.location < b.location ? -1 : a.location > b.location ? 1 : 0));
  }

  /** The documents as they are now, in list order. */
  list(): DocumentMeta[] {
    return this.base().map((meta) => {
      const at = this.revised.get(meta.id);
      const text = this.rounds[meta.id]?.revision;
      return at === undefined || text === undefined ? structuredClone(meta) : revisedMeta(meta, text, at);
    });
  }

  /** A document's text now; undefined when there's no such document, or not yet. */
  text(id: string): string | undefined {
    return this.revised.has(id) ? this.rounds[id]?.revision : (this.staged().get(id)?.content ?? this.texts[id]);
  }

  /** What the agent can still do with a document: undefined when it has no round, or has had it. */
  round(id: string): AgentRound | undefined {
    return this.revised.has(id) ? undefined : this.rounds[id];
  }

  /** Every document's text now, by id. */
  contents(): Record<string, string> {
    return Object.fromEntries(this.base().map(({ id }) => [id, this.text(id) ?? ""]));
  }

  /** Every text a document has, had or can have: for the versions read. */
  versions(): string[] {
    return [
      ...Object.values(this.texts),
      ...Object.values(this.rounds).map((round) => round.revision),
      ...this.stages.flatMap((stage) => Object.values(stage).flatMap((versions) =>
          // With each task ticked, as they are while it's built
          versions.flatMap(({ content }) => Array.from({ length: openTasks(content) + 1 }, (_, ticked) => withTicked(content, ticked))),
        ),
      ),
    ];
  }

  /** How many of the guide's stages the project has been through. */
  stagesApplied(): number {
    return this.stage.applied.length;
  }

  /** The option chosen, by its place in the list; null before a stage depends on it. */
  choice(): number | null {
    return this.stage.choice;
  }

  /** Tick the next open task of the guide's stage; how many are open still. */
  tick(): number {
    this.ticked++;
    return [...this.staged().values()].reduce((n, { content }) => n + openTasks(content), 0);
  }

  /** A build that stopped halfway leaves its tasks open. */
  untick(): void {
    this.ticked = 0;
  }

  /**
   * Take the project to stage `count` (1 is the first), through the ones
   * before it; false when it's there already, or there's no such stage.
   * `choice` counts until a stage depends on it: from then on the documents
   * say what was chosen. Without one by then, it's the first option.
   */
  advance(count: number, choice?: number): boolean {
    const applied = this.stage.applied.length;
    if (!Number.isInteger(count) || count <= applied || count > this.stages.length) return false;
    const depends = (stages: readonly GuideStage[]) => stages.some((stage) => Object.values(stage).some((versions) => versions.length > 1));
    const settled = depends(this.stages.slice(0, applied));
    const chosen = settled ? this.stage.choice : (choice ?? this.stage.choice);
    const at = new Date().toISOString();
    this.ticked = 0;
    this.stage = {
      version: VERSION,
      applied: [...this.stage.applied, ...Array.from({ length: count - applied }, () => at)],
      choice: chosen ?? (depends(this.stages.slice(0, count)) ? 0 : null),
    };
    this.save();
    return true;
  }

  /** Put a document's revision in place; false when it has none, or is revised already. */
  revise(id: string): boolean {
    if (this.text(id) === undefined || this.rounds[id] === undefined || this.revised.has(id)) return false;
    this.revised.set(id, new Date().toISOString());
    this.save();
    return true;
  }

  /** Back to the originals. */
  reset(): void {
    this.revised.clear();
    this.ticked = 0;
    this.stage = { version: VERSION, applied: [], choice: null };
    try {
      this.storage?.removeItem(REVISED_STORAGE_KEY);
      this.storage?.removeItem(STAGE_STORAGE_KEY);
    } catch {
      this.storage = null;
    }
  }
}
