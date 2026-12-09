/**
 * frameworks.ts — spec-kit features and OpenSpec changes as the app shows
 * them: the units the core builds (packages/core/src/presets.ts), by folder,
 * the words for their parts and states, and the Waiting for review filter
 * (docs/design/framework-presets.md §2 and §4).
 */

import { frameworkUnits, PRESETS, UNIT_STATE_LABELS, unitWithMain } from "../../packages/core/src/presets";
import type { FrameworkPart, FrameworkPreset, FrameworkUnit } from "../../packages/core/src/presets";
import { statusKind } from "./status";
import type { DocumentMeta } from "./types";

export type { FrameworkUnit } from "../../packages/core/src/presets";

/** What a part is called in the list and the header. */
export const PART_LABELS: Readonly<Record<FrameworkPart, string>> = {
  spec: "Spec",
  plan: "Plan",
  tasks: "Tasks",
  supporting: "Reference",
  checklist: "Checklist",
  proposal: "Proposal",
  design: "Design",
  delta: "Spec delta",
  "living-spec": "Spec",
  other: "Other",
};

/** The parts named before a document's title in the list: the framework's own files. */
const NAMED_PARTS: ReadonlySet<FrameworkPart> = new Set(["spec", "plan", "tasks", "proposal", "design"]);

/** The part to show before `doc`'s title in the list, or null when its title says enough. */
export function partPrefix(doc: DocumentMeta): string | null {
  const part = doc.framework?.part;
  return part !== undefined && doc.framework?.unit !== undefined && NAMED_PARTS.has(part) ? PART_LABELS[part] : null;
}

/** The units in `documents`, by their folder. */
export function unitsByFolder(documents: readonly DocumentMeta[]): Map<string, FrameworkUnit> {
  return new Map(frameworkUnits(documents).map((unit) => [unit.location, unit]));
}

/** The presets found in `documents`, by name ("spec-kit", "OpenSpec"), in PRESETS order. */
export function detectedPresets(documents: readonly DocumentMeta[]): FrameworkPreset[] {
  const found = new Set(documents.flatMap((doc) => (doc.framework === undefined ? [] : [doc.framework.preset])));
  return (Object.keys(PRESETS) as FrameworkPreset[]).filter((preset) => found.has(preset));
}

/**
 * Whether `unit` waits for the user's review: its status, derived or
 * written, is a proposal. A status a team wrote ("accepted") takes it out.
 */
export function isWaiting(unit: FrameworkUnit): boolean {
  return !unit.archived && unit.status !== null && statusKind(unit.status) === "proposed";
}

/** The documents in units waiting for review, by id: what the Waiting for review filter keeps. */
export function waitingIds(units: Iterable<FrameworkUnit>): Set<string> {
  const ids = new Set<string>();
  for (const unit of units) if (isWaiting(unit)) for (const part of unit.parts) ids.add(part.id);
  return ids;
}

/** How many units among `documents` wait for review (the filter menu's count). */
export function waitingCount(documents: readonly DocumentMeta[], units: ReadonlyMap<string, FrameworkUnit>): number {
  const shown = new Set(documents.flatMap((doc) => (doc.framework?.unit === undefined ? [] : [doc.framework.unit])));
  return [...shown].filter((location) => {
    const unit = units.get(location);
    return unit !== undefined && isWaiting(unit);
  }).length;
}

/**
 * The unit's state in words, saying when it comes from the layout rather
 * than a status line: "Waiting for review, from the layout".
 */
export function unitStateText(unit: FrameworkUnit): string | null {
  if (!unit.derived) return unit.status === null ? null : `${capitalise(unit.status)}, from ${mainFile(unit)}`;
  return unit.state === null ? null : `${UNIT_STATE_LABELS[unit.state]}, from the layout`;
}

/** "spec-kit feature", "OpenSpec change". */
export function unitKind(unit: FrameworkUnit): string {
  return unit.preset === "spec-kit" ? "spec-kit feature" : "OpenSpec change";
}

function mainFile(unit: FrameworkUnit): string {
  return unit.preset === "spec-kit" ? "spec.md" : "proposal.md";
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Approving a unit from its header line (framework-presets.md §5): whether
 * an approval waits on its main document's note, and the action that asks
 * for one.
 */
export interface UnitApproval {
  /** The approval is on the unit's main document's note and still to do. */
  asked: (unit: FrameworkUnit) => boolean;
  approve: (unit: FrameworkUnit) => void;
}

/** `{ unit }` when `doc` is a unit's main document, for the review notes (an approval asks for its next step); else nothing. */
export function withUnit(doc: DocumentMeta, units: readonly FrameworkUnit[]): { unit?: FrameworkUnit } {
  const unit = unitWithMain(doc, units);
  return unit === undefined ? {} : { unit };
}
