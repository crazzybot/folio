import { describe, expect, it } from "vitest";
import { headingIdAtLine, lineOfHeading, passageOnLines } from "./sourceLines";

const SOURCE = [
  "---", // 1
  "status: draft",
  "---",
  "# Marks", // 4
  "",
  "Kept in `~/.folio`, see [reads](reads.md).", // 6
  "",
  "## Notes", // 8
  "```md",
  "## Not a heading",
  "```",
  "- **One** thing", // 12
  "- Another thing",
  "",
  "## Notes", // 15
  "",
  "Kept in `~/.folio`, see [reads](reads.md).", // 17
].join("\n");
const RENDERED = "Marks\nKept in ~/.folio, see reads.\nNotes\n## Not a heading\nOne thing\nAnother thing\nNotes\nKept in ~/.folio, see reads.";

describe("headings and lines", () => {
  it("finds a heading's line, counting the front matter", () => {
    expect(lineOfHeading(SOURCE, "marks")).toBe(4);
    expect(lineOfHeading(SOURCE, "notes")).toBe(8);
    expect(lineOfHeading(SOURCE, "notes-1")).toBe(15);
    expect(lineOfHeading(SOURCE, "not-a-heading")).toBeUndefined();
    expect(lineOfHeading("# First", "first")).toBe(1);
  });

  it("finds the section a line is in", () => {
    expect(headingIdAtLine(SOURCE, 2)).toBeNull();
    expect(headingIdAtLine(SOURCE, 10)).toBe("notes");
    expect(headingIdAtLine(SOURCE, 99)).toBe("notes-1");
  });
});

describe("passageOnLines", () => {
  const text = (start: number, end = start) => {
    const found = passageOnLines(SOURCE, RENDERED, { start, end });
    return found === null ? null : RENDERED.slice(found.start, found.end);
  };

  it("finds the text on the lines, markup aside", () => {
    expect(text(6)).toMatch(/^Kept in ~\/\.folio, see reads/);
    expect(text(12, 13)).toBe("One thing\nAnother thing");
  });

  it("takes the occurrence nearest the lines", () => {
    expect(passageOnLines(SOURCE, RENDERED, { start: 6, end: 6 })?.start).toBe(RENDERED.indexOf("Kept"));
    expect(passageOnLines(SOURCE, RENDERED, { start: 17, end: 17 })?.start).toBe(RENDERED.lastIndexOf("Kept"));
  });

  it("falls back to the first line that's there", () => {
    expect(text(11, 13)).toBe("One thing\nAnother thing");
    expect(text(1, 4)).toBe("Marks");
  });

  it("is null for lines with no text of their own", () => {
    expect(text(5)).toBeNull();
    expect(text(3)).toBeNull();
    expect(text(200, 210)).toBeNull();
  });
});
