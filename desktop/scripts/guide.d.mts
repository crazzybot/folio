import type { DocumentMeta } from "../../packages/core/src/metadata";

/** A document of one of the guide's stages, as a scan of the folder then finds it. */
export interface StageDocument {
  meta: DocumentMeta;
  content: string;
}

export function guideStages(
  dir: string,
  scan: (workspace: string) => Promise<StageDocument[]>,
): Promise<Record<string, StageDocument[]>[]>;

/** What the guide's panel and agent say (frontend/src/demo/guide.ts, GuideScript). */
export function guideScript(
  dir: string,
  stages: readonly Record<string, StageDocument[]>[],
  findPassage: (text: string, passage: string) => { start: number; end: number } | null,
): { docId: string; options: { label: string; cents: string; rule: string }[] };
