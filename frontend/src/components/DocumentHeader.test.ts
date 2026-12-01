// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { frontMatterProperties } from "../frontMatter";
import type { DocumentMeta, DocumentNote, Metadata } from "../types";
import { hasPinnedDetails } from "./DocumentHeader";

const META: Metadata = { status: "in-progress", statusDetail: null, date: "2026-11-30", people: [], tags: [], statusLine: null, tasks: { done: 3, total: 8 } };

function doc(meta: Partial<Metadata> = {}): DocumentMeta {
  return { id: "a", filename: "a.md", location: "a.md", title: "A", created: "", headings: [], meta: { ...META, ...meta } };
}

describe("hasPinnedDetails", () => {
  it("has nothing more to show for a status, a date and tasks", () => {
    expect(hasPinnedDetails(doc(), undefined, frontMatterProperties("---\nstatus: in-progress\ndate: 2026-11-30\n---\n"), undefined, 0)).toBe(false);
  });

  it("has more with people, tags or front matter the strip doesn't show", () => {
    expect(hasPinnedDetails(doc({ people: ["Ann"] }), undefined, null, undefined, 0)).toBe(true);
    expect(hasPinnedDetails(doc({ tags: ["plan"] }), undefined, null, undefined, 0)).toBe(true);
    expect(hasPinnedDetails(doc(), undefined, frontMatterProperties("---\nstatus: in-progress\nowner: me\n---\n"), undefined, 0)).toBe(true);
  });

  it("has more with an open note or news, not with a resolved note", () => {
    const note = { text: "Ship it", state: "open" } as DocumentNote;
    expect(hasPinnedDetails(doc(), note, null, undefined, 0)).toBe(true);
    expect(hasPinnedDetails(doc(), { ...note, state: "resolved" } as DocumentNote, null, undefined, 0)).toBe(false);
    expect(hasPinnedDetails(doc(), undefined, null, undefined, 2)).toBe(true);
  });
});
