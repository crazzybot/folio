import { describe, expect, it } from "vitest";
import { findPassage, locateInSource, sectionAt } from "../src/sourceMap";
import type { Anchor } from "../src/sourceMap";

const SOURCE = `---
title: Event store
---

# Event store

## Context

Events are **append-only**. We keep them forever.

## Decision

We will store events in Postgres, one table per aggregate.
Snapshots are taken every
100 events.

\`\`\`bash
# not a heading
psql -c "select 1"
\`\`\`

### Consequences

Snapshots are taken every 100 events. We keep them forever.

Alternatives
------------

EventStoreDB was rejected for [operational cost](https://example.com/cost).
`;

function highlight(exact: string, extra: Partial<Anchor> = {}): Anchor {
  return { quote: { exact, prefix: "", suffix: "" }, position: { start: 0, end: exact.length }, ...extra };
}

const lineOf = (text: string) => SOURCE.split("\n").findIndex((l) => l.includes(text)) + 1;

describe("locateInSource", () => {
  it("finds a quote on one line, with its section", () => {
    const where = locateInSource(SOURCE, highlight("one table per aggregate"));
    expect(where).toEqual({ startLine: lineOf("one table per"), endLine: lineOf("one table per"), section: ["Event store", "Decision"] });
  });

  it("finds a quote across lines", () => {
    const where = locateInSource(SOURCE, highlight("Snapshots are taken every 100 events"));
    // The first occurrence spans two lines; with no context to tell them apart, the nearest to the rendered position wins
    expect(where?.startLine).toBe(lineOf("Snapshots are taken every"));
    expect(where?.endLine).toBe(lineOf("100 events."));
  });

  it("tells duplicates apart by the text around them", () => {
    const later = highlight("Snapshots are taken every 100 events", {
      quote: { exact: "Snapshots are taken every 100 events", prefix: "Consequences ", suffix: ". We keep them forever." },
    });
    const where = locateInSource(SOURCE, later);
    expect(where?.startLine).toBe(lineOf("Snapshots are taken every 100 events."));
    expect(where?.section).toEqual(["Event store", "Decision", "Consequences"]);
  });

  it("ignores emphasis inside the quote", () => {
    expect(locateInSource(SOURCE, highlight("Events are append-only."))?.startLine).toBe(lineOf("append-only"));
  });

  it("uses setext headings and skips headings inside code", () => {
    const where = locateInSource(SOURCE, highlight("EventStoreDB was rejected"));
    expect(where?.section).toEqual(["Event store", "Alternatives"]);
    expect(locateInSource(SOURCE, highlight('select 1"'))?.section).toEqual(["Event store", "Decision"]);
  });

  it("finds quotes around links and autolinks", () => {
    expect(locateInSource(SOURCE, highlight("rejected for operational cost."))?.startLine).toBe(lineOf("EventStoreDB"));
    const source = "Para.\n\n> **Tip.** The selector at <https://example.com/get/> always works.";
    expect(locateInSource(source, highlight("Tip. The selector at https://example.com/get/ always"))?.startLine).toBe(3);
  });

  it("returns null when the quote isn't in the source", () => {
    expect(locateInSource(SOURCE, highlight("Kafka was chosen"))).toBeNull();
    expect(locateInSource(SOURCE, highlight("  "))).toBeNull();
  });
});

describe("findPassage", () => {
  const rendered = "Events are append-only. We keep them\nforever, in Postgres.";

  it("finds Markdown copied from the source in the rendered text", () => {
    const span = findPassage(rendered, "We keep them **forever**, in\n[Postgres](https://postgresql.org).");
    expect(span === null ? null : rendered.slice(span.start, span.end)).toBe("We keep them\nforever, in Postgres.");
  });

  it("takes the occurrence nearest the old place, and is null when it isn't there", () => {
    const twice = "keep it. More text here. keep it.";
    expect(findPassage(twice, "keep it", 20)).toEqual({ start: 25, end: 32 });
    expect(findPassage(twice, "keep it")).toEqual({ start: 0, end: 7 });
    expect(findPassage(rendered, "We drop them")).toBeNull();
    expect(findPassage(rendered, "**")).toBeNull();
  });

  it("leaves out list markers and checkboxes, which aren't rendered as text", () => {
    const list = "Three things:\nFew people have the problem yet. Folio fixes it.\nTen users.\nShip it";
    const found = (passage: string) => {
      const span = findPassage(list, passage);
      return span === null ? null : list.slice(span.start, span.end);
    };
    expect(found("1. **Few people have the problem yet.**")).toBe("Few people have the problem yet.");
    expect(found("> 3) Ten users.")).toBe("Ten users.");
    expect(found("- [x] Ship it")).toBe("Ship it");
    expect(found("Few people have the problem yet. Folio fixes it.\n2. Ten users.")).toBe(
      "Few people have the problem yet. Folio fixes it.\nTen users.",
    );
    // Only at the start of a line: a number in a sentence stays
    expect(findPassage("Version 2. Ten users.", "1. Ten users.")).not.toBeNull();
    expect(findPassage("Ten users.", "Version 2. Ten users.")).toBeNull();
  });

  it("finds a numbered heading copied from the source", () => {
    const text = 'Ideas\n1. Sell the outcome, not the tool ("service as software")\nBody';
    const span = findPassage(text, '### 1. Sell the outcome, not the tool ("service as software")');
    expect(span === null ? null : text.slice(span.start, span.end)).toBe('Sell the outcome, not the tool ("service as software")');
    const source = '## Ideas\n\n### 1. Sell the outcome, not the tool ("service as software")\n';
    expect(findPassage(source, "1. Sell the outcome")).not.toBeNull();
    expect(locateInSource(source, { quote: { exact: "1. Sell the outcome", prefix: "", suffix: "" }, position: { start: 6, end: 25 } })?.startLine).toBe(3);
  });
});

describe("sectionAt", () => {
  it("doesn't take front matter for a setext heading", () => {
    expect(sectionAt(SOURCE, 4)).toEqual([]);
  });

  it("closes deeper headings at the same or a higher level", () => {
    const source = "# A\n## B\n### C\n## D\ntext";
    expect(sectionAt(source, 5)).toEqual(["A", "D"]);
  });

  it("strips inline markup from heading text", () => {
    expect(sectionAt("## The `store` and [[Events|events]] *now* ##\ntext", 2)).toEqual(["The store and events now"]);
  });
});
