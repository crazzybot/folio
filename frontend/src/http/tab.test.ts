import { describe, expect, it } from "vitest";
import { tabWorkspace } from "./tab";

function memory(): Pick<Storage, "getItem" | "setItem"> & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return { items, getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v) };
}

const ID = "0123456789abcdef";

describe("tabWorkspace", () => {
  it("takes the token from the link's fragment and keeps it for reloads", () => {
    const storage = memory();
    expect(tabWorkspace({ pathname: `/w/${ID}`, hash: "#token=abc-_9" }, storage)).toEqual({ id: ID, token: "abc-_9", base: `/w/${ID}` });
    // A reload: the fragment's gone, the token's kept
    expect(tabWorkspace({ pathname: `/w/${ID}/doc/x`, hash: "" }, storage)?.token).toBe("abc-_9");
  });

  it("is null for a page that isn't a workspace's, or without a token", () => {
    expect(tabWorkspace({ pathname: "/", hash: "#token=abc" }, memory())).toBeNull();
    expect(tabWorkspace({ pathname: "/w/nothex", hash: "#token=abc" }, memory())).toBeNull();
    expect(tabWorkspace({ pathname: `/w/${ID}`, hash: "" }, memory())).toBeNull();
  });

  it("keeps each workspace's token apart", () => {
    const storage = memory();
    tabWorkspace({ pathname: `/w/${ID}`, hash: "#token=one" }, storage);
    expect(tabWorkspace({ pathname: "/w/fedcba9876543210", hash: "" }, storage)).toBeNull();
  });

  it("works when storage refuses", () => {
    const refusing = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    expect(tabWorkspace({ pathname: `/w/${ID}`, hash: "#token=abc" }, refusing)?.token).toBe("abc");
    expect(tabWorkspace({ pathname: `/w/${ID}`, hash: "" }, refusing)).toBeNull();
  });
});
