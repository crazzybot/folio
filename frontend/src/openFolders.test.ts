import { describe, expect, it } from "vitest";
import { withFolders } from "./openFolders";

describe("withFolders", () => {
  it("opens the folders above too", () => {
    expect([...withFolders(new Set(["src"]), ["docs/api/v2"], true)]).toEqual(["src", "docs", "docs/api", "docs/api/v2"]);
  });
  it("closes only the folders given, so those inside are as they were when it opens again", () => {
    expect([...withFolders(new Set(["docs", "docs/api", "docs/api/v2"]), ["docs/api"], false)]).toEqual(["docs", "docs/api/v2"]);
  });
  it("keeps the same set when nothing changes", () => {
    const open = new Set(["docs", "docs/api"]);
    expect(withFolders(open, ["docs/api"], true)).toBe(open);
    expect(withFolders(open, ["src"], false)).toBe(open);
  });
});
