/**
 * presets.ts — Framework presets: spec-kit's features and OpenSpec's changes
 * read as units of work, with parts and a state derived from the layout
 * (docs/design/framework-presets.md).
 *
 * Without Node, so the frontend compiles it too. What needs the file system
 * (is `.specify/` there, which schema a change uses) is found by the scanner
 * and passed in as a FrameworkDetection.
 */

import type { TaskCount } from "./headings";

/** The frameworks Folio reads, and the versions each preset was checked against. */
export const PRESETS = {
  "spec-kit": { name: "spec-kit", checkedVersion: "1.4.8" },
  openspec: { name: "OpenSpec", checkedVersion: "2.3.0" },
} as const;

export type FrameworkPreset = keyof typeof PRESETS;

/** The only OpenSpec schema whose artifacts Folio knows. */
export const OPENSPEC_SCHEMA = "spec-driven";

/**
 * A document's place in a framework's layout. "living-spec" is OpenSpec's
 * current spec (`openspec/specs/**`), which belongs to no change; "other" is
 * a file in a unit that the preset doesn't name, or in a change whose schema
 * Folio doesn't know.
 */
export type FrameworkPart =
  | "spec"
  | "plan"
  | "tasks"
  | "supporting"
  | "checklist"
  | "proposal"
  | "design"
  | "delta"
  | "living-spec"
  | "other";

/** What the scanner adds to a document inside a preset's layout. */
export interface DocumentFramework {
  preset: FrameworkPreset;
  /** The unit's folder, workspace-relative; left out for OpenSpec's living specs. */
  unit?: string;
  part: FrameworkPart;
  /** An OpenSpec change in `changes/archive/`. */
  archived?: true;
}

/** What the scanner found on disk: null for a preset that isn't there. */
export interface FrameworkDetection {
  specKit: boolean;
  openSpec: {
    /** From `openspec/config.yaml`, else the built-in default. */
    schema: string;
    /** A change's own schema (its `.openspec.yaml`), by the change's folder. */
    changeSchemas: Readonly<Record<string, string>>;
  } | null;
}

export const NO_FRAMEWORKS: FrameworkDetection = { specKit: false, openSpec: null };

// ---------------------------------------------------------------------------
// A document's part
// ---------------------------------------------------------------------------

const SPEC_KIT_FEATURES = "specs/";
const SPEC_KIT_SUPPORTING = new Set(["research.md", "data-model.md", "quickstart.md"]);
const OPENSPEC_CHANGES = "openspec/changes/";
const OPENSPEC_ARCHIVE = "openspec/changes/archive/";
const OPENSPEC_SPECS = "openspec/specs/";

/** The part of a file at `rest`, its path inside a spec-kit feature folder. */
function specKitPart(rest: string): FrameworkPart {
  if (rest === "spec.md") return "spec";
  if (rest === "plan.md") return "plan";
  if (rest === "tasks.md") return "tasks";
  if (rest.startsWith("checklists/")) return "checklist";
  if (SPEC_KIT_SUPPORTING.has(rest) || rest.startsWith("contracts/")) return "supporting";
  return "other";
}

/** The part of a file at `rest`, its path inside an OpenSpec change folder. */
function openSpecPart(rest: string): FrameworkPart {
  if (rest === "proposal.md") return "proposal";
  if (rest === "design.md") return "design";
  if (rest === "tasks.md") return "tasks";
  if (rest.startsWith("specs/") && rest.endsWith("/spec.md")) return "delta";
  return "other";
}

/** `location` split as the unit's folder under `prefix`, and the path inside it; null when it isn't in one. */
function inUnit(location: string, prefix: string): { unit: string; rest: string } | null {
  if (!location.startsWith(prefix)) return null;
  const slash = location.indexOf("/", prefix.length);
  if (slash === -1) return null;
  return { unit: location.slice(0, slash), rest: location.slice(slash + 1) };
}

/**
 * The framework part of the document at `location`, or null when it's outside
 * every detected layout. `specKitFeatures` holds the spec-kit feature
 * folders: a folder in `specs/` counts only when it has a `spec.md`.
 */
export function frameworkOf(
  location: string,
  detection: FrameworkDetection,
  specKitFeatures: ReadonlySet<string>,
): DocumentFramework | null {
  if (detection.openSpec !== null) {
    if (location.startsWith(OPENSPEC_SPECS)) return { preset: "openspec", part: "living-spec" };
    const archived = inUnit(location, OPENSPEC_ARCHIVE);
    const change = archived ?? (location.startsWith(OPENSPEC_ARCHIVE) ? null : inUnit(location, OPENSPEC_CHANGES));
    if (change !== null) {
      const schema = detection.openSpec.changeSchemas[change.unit] ?? detection.openSpec.schema;
      const part = schema === OPENSPEC_SCHEMA ? openSpecPart(change.rest) : "other";
      return { preset: "openspec", unit: change.unit, part, ...(archived === null ? {} : { archived: true as const }) };
    }
  }
  if (detection.specKit) {
    const feature = inUnit(location, SPEC_KIT_FEATURES);
    if (feature !== null && specKitFeatures.has(feature.unit)) {
      return { preset: "spec-kit", unit: feature.unit, part: specKitPart(feature.rest) };
    }
  }
  return null;
}

/** The spec-kit feature folders among `locations`: folders in `specs/` with a `spec.md`. */
export function specKitFeatures(locations: Iterable<string>): Set<string> {
  const found = new Set<string>();
  for (const location of locations) {
    const feature = inUnit(location, SPEC_KIT_FEATURES);
    if (feature?.rest === "spec.md") found.add(feature.unit);
  }
  return found;
}

/** Each document's framework part, by location (documents outside every layout left out). */
export function frameworkParts(
  locations: readonly string[],
  detection: FrameworkDetection,
): Map<string, DocumentFramework> {
  const parts = new Map<string, DocumentFramework>();
  if (!detection.specKit && detection.openSpec === null) return parts;
  const features = detection.specKit ? specKitFeatures(locations) : new Set<string>();
  for (const location of locations) {
    const framework = frameworkOf(location, detection, features);
    if (framework !== null) parts.set(location, framework);
  }
  return parts;
}

// ---------------------------------------------------------------------------
// Units and their state
// ---------------------------------------------------------------------------

/**
 * Where a unit is, in the framework's terms (framework-presets.md §3).
 * "waiting" is the review state: what the Waiting for review filter lists.
 */
export type UnitState = "specifying" | "waiting" | "in-progress" | "done" | "ready-to-archive" | "archived";

export const UNIT_STATE_LABELS: Readonly<Record<UnitState, string>> = {
  specifying: "Specifying",
  waiting: "Waiting for review",
  "in-progress": "In progress",
  done: "Done",
  "ready-to-archive": "Ready to archive",
  archived: "Archived",
};

/** Each state as one of Folio's status kinds, so its glyphs, filters and dimming apply. */
export const UNIT_STATE_STATUS: Readonly<Record<UnitState, string>> = {
  specifying: "draft",
  waiting: "proposed",
  "in-progress": "in-progress",
  done: "implemented",
  "ready-to-archive": "implemented",
  archived: "implemented",
};

/** The fields of a document a unit is built from (DocumentMeta has them all). */
export interface UnitDocument {
  id: string;
  location: string;
  framework?: DocumentFramework;
  meta?: { status: string | null; tasks?: TaskCount };
}

/** A spec-kit feature or an OpenSpec change, as one item. */
export interface FrameworkUnit {
  preset: FrameworkPreset;
  /** The unit's folder, workspace-relative. */
  location: string;
  /** The folder's name; an archived change's without its date. */
  name: string;
  /** Derived from the layout; null for an OpenSpec change with a schema Folio doesn't know. */
  state: UnitState | null;
  /**
   * Folio's status kind: written on the unit's main document, else the
   * state's (UNIT_STATE_STATUS); null with neither.
   */
  status: string | null;
  /** Whether `status` comes from the layout rather than from a status line. */
  derived: boolean;
  /** The tasks in its tasks.md; null without one, or with no tasks in it. */
  tasks: TaskCount | null;
  /** The decision document's id: spec.md, proposal.md. */
  main: string | null;
  /** Its documents in the preset's order, then by location. */
  parts: { id: string; part: FrameworkPart }[];
  archived: boolean;
}

const PART_ORDER: readonly FrameworkPart[] = [
  "spec",
  "proposal",
  "design",
  "plan",
  "delta",
  "tasks",
  "supporting",
  "checklist",
  "other",
  "living-spec",
];

const MAIN_PART: Readonly<Record<FrameworkPreset, FrameworkPart>> = { "spec-kit": "spec", openspec: "proposal" };

/** The state the layout says, from where the unit is and its tasks. */
function derivedState(preset: FrameworkPreset, docs: readonly UnitDocument[], tasks: TaskCount | null, archived: boolean): UnitState {
  if (archived) return "archived";
  const done = tasks?.done ?? 0;
  const allDone = tasks !== null && tasks.total > 0 && done === tasks.total;
  if (preset === "openspec") return allDone ? "ready-to-archive" : done > 0 ? "in-progress" : "waiting";
  const planned = docs.some((doc) => doc.framework?.part === "plan" || doc.framework?.part === "tasks");
  if (!planned) return "specifying";
  return allDone ? "done" : done > 0 ? "in-progress" : "waiting";
}

/**
 * The units among `docs`, sorted by location. A status written on the unit's
 * main document wins over the derived one, except spec-kit's template
 * `**Status**: Draft`, which nothing in its flow moves on.
 */
export function frameworkUnits(docs: readonly UnitDocument[]): FrameworkUnit[] {
  const groups = new Map<string, UnitDocument[]>();
  for (const doc of docs) {
    const unit = doc.framework?.unit;
    if (unit === undefined) continue;
    const group = groups.get(unit);
    if (group === undefined) groups.set(unit, [doc]);
    else group.push(doc);
  }
  const units: FrameworkUnit[] = [];
  for (const [location, group] of groups) {
    const first = group[0]?.framework;
    if (first === undefined) continue;
    const preset = first.preset;
    const archived = first.archived === true;
    const known = group.some((doc) => doc.framework?.part !== "other");
    const tasksDoc = group.find((doc) => doc.framework?.part === "tasks");
    const tasks = tasksDoc?.meta?.tasks ?? null;
    const mainDoc = group.find((doc) => doc.framework?.part === MAIN_PART[preset]);
    const state = known ? derivedState(preset, group, tasks, archived) : null;
    const written = mainDoc?.meta?.status ?? null;
    const ownStatus = written !== null && !(preset === "spec-kit" && written === "draft") ? written : null;
    const rank = (doc: UnitDocument): number => PART_ORDER.indexOf(doc.framework?.part ?? "other");
    const parts = [...group]
      .sort((a, b) => rank(a) - rank(b) || (a.location < b.location ? -1 : a.location > b.location ? 1 : 0))
      .map((doc) => ({ id: doc.id, part: doc.framework?.part ?? "other" }));
    const folder = location.slice(location.lastIndexOf("/") + 1);
    units.push({
      preset,
      location,
      name: archived ? folder.replace(/^\d{4}-\d{2}-\d{2}-/, "") : folder,
      state,
      status: ownStatus ?? (state === null ? null : UNIT_STATE_STATUS[state]),
      derived: ownStatus === null,
      tasks,
      main: mainDoc?.id ?? null,
      parts,
      archived,
    });
  }
  return units.sort((a, b) => (a.location < b.location ? -1 : a.location > b.location ? 1 : 0));
}
