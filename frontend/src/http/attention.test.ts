import { describe, expect, it } from "vitest";
import { clearTitle, markTitle } from "./attention";

describe("the tab's title", () => {
  it("is marked once for news while hidden, and cleared when shown", () => {
    const doc = { title: "Folio", hidden: true };
    markTitle(doc, "Claude Code answered your message");
    markTitle(doc, "Claude Code asked a question");
    expect(doc.title).toBe("● Folio");
    clearTitle(doc);
    expect(doc.title).toBe("Folio");
  });

  it("isn't marked while shown, or without news", () => {
    const shown = { title: "Folio", hidden: false };
    markTitle(shown, "news");
    const hidden = { title: "Folio", hidden: true };
    markTitle(hidden, null);
    expect([shown.title, hidden.title]).toEqual(["Folio", "Folio"]);
  });
});
