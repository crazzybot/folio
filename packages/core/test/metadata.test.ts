import { describe, expect, it } from "vitest";
import { statusChange } from "../src/metadata";

describe("statusChange", () => {
  it("gives the status before and after", () => {
    expect(statusChange("# ADR\n\nStatus: proposed\n", "# ADR\n\nStatus: accepted\n")).toEqual({ from: "proposed", to: "accepted" });
  });

  it("reads front matter and the Status line alike", () => {
    expect(statusChange("---\nstatus: draft\n---\n# Spec\n", "# Spec\n\nStatus: accepted\n")).toEqual({ from: "draft", to: "accepted" });
  });

  it("uses null for a status added or removed", () => {
    expect(statusChange("# Spec\n\nText.\n", "# Spec\n\nStatus: draft\n")).toEqual({ from: null, to: "draft" });
    expect(statusChange("# Spec\n\nStatus: draft\n", "# Spec\n\nText.\n")).toEqual({ from: "draft", to: null });
  });

  it("is null when only the details changed, or there's no status", () => {
    expect(statusChange("Status: superseded by ADR-0005\n", "Status: superseded by ADR-0006\n")).toBeNull();
    expect(statusChange("# A\n\nText.\n", "# A\n\nOther text.\n")).toBeNull();
  });
});
