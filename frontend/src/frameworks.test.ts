import { describe, expect, it } from "vitest";
import { frameworkParts } from "../../packages/core/src/presets";
import type { FrameworkDetection } from "../../packages/core/src/presets";
import { buildDocumentTree, foldersAboveUnits, foldersContaining } from "./documentTree";
import type { TreeNode } from "./documentTree";
import {
  detectedPresets,
  isWaiting,
  partPrefix,
  unitsByFolder,
  unitStateText,
  waitingCount,
  waitingIds,
} from "./frameworks";
import type { DocumentMeta, TaskCount } from "./types";

const BOTH: FrameworkDetection = { specKit: true, openSpec: { schema: "spec-driven", changeSchemas: {} } };

/** Documents at `files` (location → tasks, or a status line), with the parts the scanner would give them. */
function workspace(files: Record<string, { tasks?: TaskCount; status?: string } | null>): DocumentMeta[] {
  const locations = Object.keys(files);
  const parts = frameworkParts(locations, BOTH);
  return locations.map((location) => {
    const given = files[location] ?? {};
    const framework = parts.get(location);
    const meta =
      given.tasks === undefined && given.status === undefined
        ? undefined
        : { status: given.status ?? null, statusDetail: null, date: null, people: [], tags: [], statusLine: null, ...(given.tasks === undefined ? {} : { tasks: given.tasks }) };
    return {
      id: location,
      filename: location.split("/").pop() ?? location,
      location,
      title: location,
      created: "",
      headings: [],
      ...(meta === undefined ? {} : { meta }),
      ...(framework === undefined ? {} : { framework }),
    };
  });
}

const DOCS = workspace({
  "README.md": null,
  "specs/001-albums/spec.md": null,
  "specs/001-albums/plan.md": null,
  "specs/001-albums/tasks.md": { tasks: { done: 0, total: 4 } },
  "specs/001-albums/contracts/api.md": null,
  "specs/001-albums/research.md": null,
  "specs/002-sharing/spec.md": null,
  "specs/003-search/spec.md": { status: "accepted" },
  "specs/003-search/tasks.md": { tasks: { done: 0, total: 2 } },
  "openspec/changes/add-2fa/proposal.md": null,
  "openspec/changes/add-2fa/tasks.md": { tasks: { done: 1, total: 3 } },
  "openspec/changes/archive/2026-11-20-add-logout/proposal.md": null,
  "openspec/specs/auth/spec.md": null,
});

/** The tree as indented lines; a unit's row is "▣ name". */
function outline(nodes: readonly TreeNode[], depth = 0): string[] {
  const pad = "  ".repeat(depth);
  return nodes.flatMap((n) =>
    n.kind === "folder"
      ? [`${pad}${n.unit === undefined ? "▾" : "▣"} ${n.label}`, ...outline(n.children, depth + 1)]
      : [`${pad}${n.doc.location.split("/").pop()}`],
  );
}

describe("units in the document tree", () => {
  it("lists a unit's documents, at any depth, under one row in the preset's order", () => {
    expect(outline(buildDocumentTree(DOCS, unitsByFolder(DOCS)))).toEqual([
      "▾ openspec",
      "  ▾ changes",
      "    ▣ add-2fa",
      "      proposal.md",
      "      tasks.md",
      "    ▾ archive",
      "      ▣ add-logout",
      "        proposal.md",
      "  ▾ specs / auth",
      "    spec.md",
      "▾ specs",
      "  ▣ 001-albums",
      "    spec.md",
      "    plan.md",
      "    tasks.md",
      "    api.md",
      "    research.md",
      "  ▣ 002-sharing",
      "    spec.md",
      "  ▣ 003-search",
      "    spec.md",
      "    tasks.md",
      "README.md",
    ]);
  });

  it("keeps a unit as a row when it's all there is", () => {
    const docs = DOCS.filter((doc) => doc.location.startsWith("specs/001-albums/"));
    expect(outline(buildDocumentTree(docs, unitsByFolder(DOCS)))[0]).toBe("▣ 001-albums");
  });

  it("expands a unit to reveal the open document", () => {
    const tree = buildDocumentTree(DOCS, unitsByFolder(DOCS));
    expect(foldersContaining(tree, "specs/001-albums/contracts/api.md")).toEqual(["specs", "specs/001-albums"]);
  });

  it("is a plain tree without units", () => {
    expect(outline(buildDocumentTree(DOCS))).toContain("    ▾ contracts");
  });
});

describe("the Waiting for review filter", () => {
  const units = unitsByFolder(DOCS);

  it("keeps the units whose status is a proposal, derived or written", () => {
    const waiting = [...units.values()].filter(isWaiting).map((unit) => unit.name);
    // 003-search's spec says accepted; add-2fa has a task done
    expect(waiting).toEqual(["001-albums"]);
    expect([...waitingIds(units.values())].sort()).toEqual([
      "specs/001-albums/contracts/api.md",
      "specs/001-albums/plan.md",
      "specs/001-albums/research.md",
      "specs/001-albums/spec.md",
      "specs/001-albums/tasks.md",
    ]);
  });

  it("counts units, not documents, among those listed", () => {
    expect(waitingCount(DOCS, units)).toBe(1);
    expect(waitingCount(DOCS.filter((doc) => doc.location.startsWith("openspec/")), units)).toBe(0);
  });
});

describe("words", () => {
  const units = unitsByFolder(DOCS);

  it("says where a state comes from", () => {
    expect(unitStateText(units.get("specs/001-albums")!)).toBe("Waiting for review, from the layout");
    expect(unitStateText(units.get("specs/003-search")!)).toBe("Accepted, from spec.md");
    expect(unitStateText(units.get("openspec/changes/archive/2026-11-20-add-logout")!)).toBe("Archived, from the layout");
  });

  it("names the framework's own files before their titles", () => {
    const byLocation = new Map(DOCS.map((doc) => [doc.location, doc]));
    expect(partPrefix(byLocation.get("specs/001-albums/plan.md")!)).toBe("Plan");
    expect(partPrefix(byLocation.get("specs/001-albums/research.md")!)).toBeNull();
    expect(partPrefix(byLocation.get("openspec/specs/auth/spec.md")!)).toBeNull();
    expect(partPrefix(byLocation.get("README.md")!)).toBeNull();
  });

  it("lists the presets found", () => {
    expect(detectedPresets(DOCS)).toEqual(["spec-kit", "openspec"]);
    expect(detectedPresets(DOCS.slice(0, 1))).toEqual([]);
  });
});

describe("foldersAboveUnits", () => {
  it("names the folders to open so every unit shows, and not the units", () => {
    const tree = buildDocumentTree(DOCS, unitsByFolder(DOCS));
    expect(foldersAboveUnits(tree).sort()).toEqual(["openspec", "openspec/changes", "openspec/changes/archive", "specs"]);
  });
});
