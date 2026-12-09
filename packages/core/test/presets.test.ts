import path from "node:path";
import { describe, expect, it } from "vitest";
import { frameworkOf, frameworkUnits, NO_FRAMEWORKS } from "../src/presets";
import type { FrameworkDetection, UnitDocument } from "../src/presets";
import { detectFrameworks, findDocument, openSpecSchema, scanWorkspace, stableId } from "../src/scanner";
import { FIXTURES, SKIP, WORKSPACE } from "./fixtures";

// Layouts of the versions each preset was checked against (presets.ts, PRESETS)
const SPEC_KIT = path.join(FIXTURES, "frameworks", "spec-kit");
const OPENSPEC = path.join(FIXTURES, "frameworks", "openspec");

/** A unit's name, state, status, derived flag and tasks, by location. */
async function unitsOf(workspace: string) {
  const units = frameworkUnits(await scanWorkspace(workspace, SKIP));
  return Object.fromEntries(
    units.map((unit) => [unit.location, { name: unit.name, state: unit.state, status: unit.status, derived: unit.derived, tasks: unit.tasks }]),
  );
}

describe("detectFrameworks", () => {
  it("finds spec-kit by .specify/", async () => {
    expect(await detectFrameworks(SPEC_KIT)).toEqual({ specKit: true, openSpec: null });
  });

  it("finds OpenSpec by its folder, with each change's schema", async () => {
    expect(await detectFrameworks(OPENSPEC)).toEqual({
      specKit: false,
      openSpec: {
        schema: "spec-driven",
        changeSchemas: {
          "openspec/changes/add-2fa": "spec-driven",
          "openspec/changes/rate-limit": "spec-driven",
          "openspec/changes/remember-me": "spec-driven",
          "openspec/changes/audit-log": "rfc-lite",
          "openspec/changes/archive/2026-11-20-add-logout": "spec-driven",
        },
      },
    });
  });

  it("finds nothing in a plain workspace, or when turned off", async () => {
    expect(await detectFrameworks(WORKSPACE)).toEqual(NO_FRAMEWORKS);
    expect(await detectFrameworks(SPEC_KIT, { frameworks: false })).toEqual(NO_FRAMEWORKS);
  });

  it("reads a schema line, quoted or with a comment", () => {
    expect(openSpecSchema("schema: spec-driven\n")).toBe("spec-driven");
    expect(openSpecSchema('created: x\nschema: "rfc-lite" # ours\n')).toBe("rfc-lite");
    expect(openSpecSchema("  schema: nested\n")).toBeNull();
    expect(openSpecSchema(null)).toBeNull();
  });
});

describe("frameworkOf", () => {
  const openSpec: FrameworkDetection = { specKit: false, openSpec: { schema: "spec-driven", changeSchemas: {} } };

  it("names an OpenSpec change's parts", () => {
    const part = (location: string) => frameworkOf(location, openSpec, new Set())?.part;
    expect(part("openspec/changes/x/proposal.md")).toBe("proposal");
    expect(part("openspec/changes/x/design.md")).toBe("design");
    expect(part("openspec/changes/x/tasks.md")).toBe("tasks");
    expect(part("openspec/changes/x/specs/auth/spec.md")).toBe("delta");
    expect(part("openspec/changes/x/notes.md")).toBe("other");
    expect(part("openspec/specs/auth/spec.md")).toBe("living-spec");
    expect(part("openspec/changes/README.md")).toBeUndefined();
    expect(part("openspec/changes/archive/README.md")).toBeUndefined();
    expect(part("docs/proposal.md")).toBeUndefined();
  });

  it("marks archived changes, the archive folder itself not being one", () => {
    expect(frameworkOf("openspec/changes/archive/2026-01-02-x/proposal.md", openSpec, new Set())).toEqual({
      preset: "openspec",
      unit: "openspec/changes/archive/2026-01-02-x",
      part: "proposal",
      archived: true,
    });
  });

  it("counts a spec-kit folder only with a spec.md, and only when spec-kit is detected", () => {
    const specKit: FrameworkDetection = { specKit: true, openSpec: null };
    const features = new Set(["specs/001-a"]);
    expect(frameworkOf("specs/001-a/checklists/ux.md", specKit, features)?.part).toBe("checklist");
    expect(frameworkOf("specs/001-a/contracts/api.md", specKit, features)?.part).toBe("supporting");
    expect(frameworkOf("specs/ideas/backlog.md", specKit, features)).toBeNull();
    expect(frameworkOf("specs/001-a/spec.md", NO_FRAMEWORKS, features)).toBeNull();
  });
});

describe("scanWorkspace with presets", () => {
  it("adds each document's part, and leaves documents outside the layout alone", async () => {
    const docs = await scanWorkspace(SPEC_KIT, SKIP);
    const parts = Object.fromEntries(docs.map((doc) => [doc.location, doc.framework?.part ?? null]));
    expect(parts).toMatchObject({
      "README.md": null,
      ".specify/memory/constitution.md": null,
      "specs/001-photo-albums/spec.md": "spec",
      "specs/001-photo-albums/research.md": "supporting",
      "specs/001-photo-albums/checklists/requirements.md": "checklist",
      "specs/ideas/backlog.md": null,
    });
  });

  it("adds nothing when turned off", async () => {
    const docs = await scanWorkspace(SPEC_KIT, { ...SKIP, frameworks: false });
    expect(docs.some((doc) => doc.framework !== undefined)).toBe(false);
  });

  it("adds the part to a document read alone", async () => {
    await scanWorkspace(OPENSPEC, SKIP);
    const found = await findDocument(OPENSPEC, stableId("openspec/changes/add-2fa/tasks.md"), SKIP);
    expect(found?.meta.framework).toEqual({ preset: "openspec", unit: "openspec/changes/add-2fa", part: "tasks" });
  });
});

describe("frameworkUnits", () => {
  it("derives spec-kit features' states; a status a team wrote wins, the template's Draft doesn't", async () => {
    expect(await unitsOf(SPEC_KIT)).toEqual({
      "specs/001-photo-albums": { name: "001-photo-albums", state: "waiting", status: "proposed", derived: true, tasks: { done: 0, total: 3 } },
      "specs/002-sharing": { name: "002-sharing", state: "specifying", status: "draft", derived: true, tasks: null },
      "specs/003-search": { name: "003-search", state: "in-progress", status: "in-progress", derived: true, tasks: { done: 1, total: 2 } },
      "specs/20261201-120000-export": {
        name: "20261201-120000-export",
        state: "done",
        status: "accepted",
        derived: false,
        tasks: { done: 2, total: 2 },
      },
    });
  });

  it("derives OpenSpec changes' states; an unknown schema groups the change with no state", async () => {
    expect(await unitsOf(OPENSPEC)).toEqual({
      "openspec/changes/add-2fa": { name: "add-2fa", state: "waiting", status: "proposed", derived: true, tasks: { done: 0, total: 2 } },
      "openspec/changes/archive/2026-11-20-add-logout": {
        name: "add-logout",
        state: "archived",
        status: "implemented",
        derived: true,
        tasks: { done: 1, total: 1 },
      },
      "openspec/changes/audit-log": { name: "audit-log", state: null, status: null, derived: true, tasks: null },
      "openspec/changes/rate-limit": { name: "rate-limit", state: "in-progress", status: "in-progress", derived: true, tasks: { done: 1, total: 2 } },
      "openspec/changes/remember-me": { name: "remember-me", state: "ready-to-archive", status: "implemented", derived: true, tasks: { done: 1, total: 1 } },
    });
  });

  it("orders a unit's parts by the preset, its checklists not counting as tasks", async () => {
    const docs = await scanWorkspace(SPEC_KIT, SKIP);
    const unit = frameworkUnits(docs).find((each) => each.location === "specs/001-photo-albums");
    const byId = new Map(docs.map((doc) => [doc.id, doc.location]));
    expect(unit?.parts.map((part) => byId.get(part.id))).toEqual([
      "specs/001-photo-albums/spec.md",
      "specs/001-photo-albums/plan.md",
      "specs/001-photo-albums/tasks.md",
      "specs/001-photo-albums/contracts/albums-api.md",
      "specs/001-photo-albums/data-model.md",
      "specs/001-photo-albums/quickstart.md",
      "specs/001-photo-albums/research.md",
      "specs/001-photo-albums/checklists/requirements.md",
    ]);
    expect(unit?.main).toBe(stableId("specs/001-photo-albums/spec.md"));
  });

  it("is empty without units", () => {
    const docs: UnitDocument[] = [{ id: "a", location: "a.md" }];
    expect(frameworkUnits(docs)).toEqual([]);
  });
});
