import { describe, expect, it } from "vitest";
import type { DocumentNote, Highlight, Reply } from "../src/marks";
import type { FrameworkPart, UnitState } from "../src/presets";
import { approvalFor } from "../src/presets";
import { answeredBy, approvalRequest, formatReviewNotes, sendableNote, openOptions, optionsBefore, pickedOption, reviewPath, statusRequest } from "../src/reviewNotes";
import type { ReviewDocument } from "../src/reviewNotes";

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

let ids = 0;
function highlight(exact: string, extra: Partial<Highlight> = {}): Highlight {
  return {
    id: `h${++ids}`,
    color: "yellow",
    note: null,
    quote: { exact, prefix: "", suffix: "" },
    position: { start: 0, end: exact.length },
    created: "2026-11-08T10:00:00Z",
    updated: "2026-11-08T10:00:00Z",
    ...extra,
  };
}

const lineOf = (text: string) => SOURCE.split("\n").findIndex((l) => l.includes(text)) + 1;

function doc(highlights: Highlight[], extra: Partial<ReviewDocument> = {}): ReviewDocument {
  return { docId: "adr", path: "docs/adr.md", name: "adr.md", source: SOURCE, highlights, ...extra };
}

describe("formatReviewNotes", () => {
  it("numbers notes in document order with their location, quote and note", () => {
    const later = highlight("EventStoreDB was rejected", { position: { start: 500, end: 525 } });
    const earlier = highlight("one table per aggregate", { note: "Why not a single table?", position: { start: 100, end: 123 } });
    const { text, notes, withoutLine } = formatReviewNotes([doc([later, earlier])]);
    expect(text).toBe(
      [
        "Review notes on adr.md. Each quote is from the document, followed by my comment. Please revise the document to address them.",
        "",
        `1. docs/adr.md:${lineOf("one table per")} · Event store › Decision`,
        "   > one table per aggregate",
        "",
        "   Why not a single table?",
        "",
        `2. docs/adr.md:${lineOf("EventStoreDB")} · Event store › Alternatives`,
        "   > EventStoreDB was rejected",
        "",
        "   (no comment)",
      ].join("\n"),
    );
    expect(notes.map((n) => [n.highlightId, n.lines])).toEqual([
      [earlier.id, { start: 2, end: 6 }],
      [later.id, { start: 7, end: 11 }],
    ]);
    expect(withoutLine).toBe(0);
  });

  it("indents multi-line quotes and notes, and keeps blank lines inside them", () => {
    const h = highlight("first line\n\nsecond line", { note: "One.\n\nTwo." });
    const { text } = formatReviewNotes([doc([h], { source: "" })], null);
    expect(text).toBe(["1. docs/adr.md", "   > first line", "   >", "   > second line", "", "   One.", "", "   Two."].join("\n"));
  });

  it("indents under two-digit numbers", () => {
    const highlights = Array.from({ length: 10 }, (_, i) => highlight(`quote ${i}`, { position: { start: i, end: i + 1 } }));
    const { text } = formatReviewNotes([doc(highlights, { source: "" })], null);
    expect(text).toContain("10. docs/adr.md\n    > quote 9\n\n    (no comment)");
  });

  it("shortens long quotes", () => {
    const long = "a".repeat(200) + " middle " + "z".repeat(200);
    const { text } = formatReviewNotes([doc([highlight(long)], { source: "" })], null);
    expect(text).toContain(`> ${"a".repeat(150)} … ${"z".repeat(150)}`);
    expect(text).not.toContain("middle");
  });

  it("counts notes without a line and leaves out highlights no longer in the document", () => {
    const missing = highlight("Kafka was chosen");
    const gone = highlight("one table per aggregate");
    const result = formatReviewNotes([doc([missing, gone], { unplaced: new Set([gone.id]) })], null);
    expect(result.notes.map((n) => n.highlightId)).toEqual([missing.id]);
    expect(result.notes[0]?.located).toBe(false);
    expect(result.withoutLine).toBe(1);
    expect(result.leftOut).toBe(1);
    expect(result.text.startsWith("1. docs/adr.md\n")).toBe(true);
  });

  it("gives the section a note was in when its passage isn't in the source", () => {
    const section = [
      { text: "Event store", level: 1, occurrence: 0 },
      { text: "Decision", level: 2, occurrence: 0 },
    ];
    const rewritten = highlight("Kafka was chosen", { section });
    const found = highlight("one table per aggregate", { section: [{ text: "Elsewhere", level: 2, occurrence: 0 }] });
    const { text } = formatReviewNotes([doc([rewritten])], null);
    expect(text.startsWith("1. docs/adr.md · Event store › Decision (passage not found)\n")).toBe(true);
    // Found in the source: its section there, not the stored one
    expect(formatReviewNotes([doc([found])], null).text).toContain(` · Event store › Decision\n`);
  });

  it("gives each of several documents a heading and numbers across them", () => {
    const a = doc([highlight("one table per aggregate")]);
    const b = doc([highlight("EventStoreDB was rejected")], { docId: "other", path: "docs/other.md", name: "other.md" });
    const { text, notes } = formatReviewNotes([a, b]);
    expect(text.startsWith("Review notes on 2 documents.")).toBe(true);
    expect(text).toContain("## docs/adr.md\n\n1. docs/adr.md:");
    expect(text).toContain("## docs/other.md\n\n2. docs/other.md:");
    expect(notes.map((n) => n.docId)).toEqual(["adr", "other"]);
  });

  it("uses a custom opening line, with {documents} replaced", () => {
    const { text } = formatReviewNotes([doc([highlight("one table per aggregate")])], "Fix {documents}, please.");
    expect(text.startsWith("Fix adr.md, please.\n\n1. docs/adr.md:")).toBe(true);
  });

  it("is empty with nothing to copy", () => {
    expect(formatReviewNotes([doc([])]).notes).toEqual([]);
  });

  it("puts the user's message first, and the notes' lines after it", () => {
    const h = highlight("one table per aggregate", { note: "Why?" });
    const { text, notes } = formatReviewNotes([doc([h])], undefined, { message: "Answered all.\nGo on to phase 2." });
    expect(text.startsWith("Message from the user: Answered all.\nGo on to phase 2.\n\nReview notes on adr.md.")).toBe(true);
    expect(notes[0]?.lines.start).toBe(5);
    expect(text.split("\n")[5]).toMatch(/^1\. docs\/adr\.md:/);
  });

  it("sends a message alone without the opening line", () => {
    expect(formatReviewNotes([], undefined, { message: "  Stop the loop.  " }).text).toBe("Message from the user: Stop the loop.");
    expect(formatReviewNotes([doc([])], "Fix {documents}.", { message: "Stop." }).text).toBe("Message from the user: Stop.");
  });

  it("says what each message is about", () => {
    const about = { kind: "document" as const, path: "/repo/docs/adr.md" };
    expect(formatReviewNotes([], undefined, { message: { text: "Implement it", about } }).text).toBe(
      "Message from the user, about /repo/docs/adr.md: Implement it",
    );
    const text = formatReviewNotes([], undefined, {
      message: [{ text: "Go on with these.", about: { kind: "folder", path: "/repo/docs/" } }, { text: "Then stop." }],
    }).text;
    expect(text).toBe("Message from the user, about the documents in /repo/docs/: Go on with these.\n\nMessage from the user: Then stop.");
  });
});

describe("reviewPath", () => {
  it("is absolute in the desktop app", () => {
    expect(reviewPath("docs/adr.md", "/Users/me/app/")).toBe("/Users/me/app/docs/adr.md");
    expect(reviewPath("docs/adr.md", "C:\\work\\app", "win32")).toBe("C:\\work\\app\\docs\\adr.md");
  });

  it("is the workspace-relative location in the browser", () => {
    expect(reviewPath("docs/adr.md", null)).toBe("docs/adr.md");
  });
});

describe("formatReviewNotes with a note on the document", () => {
  const ADR = "# ADR 3: HMAC\n\nStatus: proposed · 2026-10-02\n\n## Context\n\nSign with HMAC.\n";
  const note = (requestedStatus: string | null, text: string | null = null): DocumentNote => ({
    text,
    requestedStatus,
    created: "2026-11-09T10:00:00Z",
    updated: "2026-11-09T10:00:00Z",
  });
  const adr = (extra: Partial<ReviewDocument> = {}, highlights: Highlight[] = []): ReviewDocument =>
    doc(highlights, { source: ADR, status: "proposed", statusLine: 3, ...extra });

  it("copies the status change and the overall comment before the highlights", () => {
    const signed = highlight("Sign with HMAC", { position: { start: 40, end: 54 } });
    const result = formatReviewNotes([adr({ note: note("accepted", "Fine once answered.\nSecond line.") }, [signed])]);
    expect(result.text).toBe(
      [
        "Review notes on adr.md. My overall comment comes first, then each quote from the document followed by my comment. Please revise the document to address them.",
        "",
        "Document: docs/adr.md",
        'Status: I\'ve decided on "accepted": change it to that word. It is "proposed" now, on line 3: `Status: proposed · 2026-10-02`.',
        "",
        "Overall: Fine once answered.",
        "Second line.",
        "",
        "1. docs/adr.md:7 · ADR 3: HMAC › Context",
        "   > Sign with HMAC",
        "",
        "   (no comment)",
      ].join("\n"),
    );
    expect([result.documentNotes, result.requestsDone, result.notes.length]).toEqual([1, 0, 1]);
  });

  it("says where to change or add the status", () => {
    const front = "---\nstatus: proposed\n---\n# T\n";
    expect(statusRequest({ source: front, status: "proposed", statusLine: 2, note: note("Accepted") })).toBe(
      'Status: I\'ve decided on "Accepted": change it to that word. It is "proposed" now, on line 2: `status: proposed`.',
    );
    expect(statusRequest({ source: "---\ntitle: T\n---\n# T\n", status: null, note: note("accepted") })).toBe(
      'Status: I\'ve decided on "accepted": add `status: accepted` to its front matter.',
    );
    expect(statusRequest({ source: "# T\n", status: null, note: note("approved") })).toBe(
      'Status: I\'ve decided on "approved": add a `Status: approved` line under its title.',
    );
    expect(statusRequest({ source: "Status: `x`\n", status: "x", statusLine: 1, note: note("y") })).toBe(
      'Status: I\'ve decided on "y": change it to that word. It is "x" now, on line 1: `` Status: `x` ``.',
    );
    expect(statusRequest({ source: ADR, status: "proposed", note: note(null, "Text only") })).toBeNull();
  });

  it("asks for a spec-kit or OpenSpec unit's next step when it's approved", () => {
    const feature = (state: UnitState, parts: FrameworkPart[]) => ({
      preset: "spec-kit" as const,
      location: "specs/001-albums",
      state,
      parts: parts.map((part, i) => ({ id: String(i), part })),
    });
    const approve = (unit: ReturnType<typeof feature> | { preset: "openspec"; location: string; state: UnitState; parts: [] }) => ({
      note: { text: null, requestedStatus: null, approval: approvalFor(unit) ?? undefined },
      unit,
    });
    expect(approvalRequest(approve(feature("waiting", ["spec", "plan", "tasks"])))).toBe(
      "Approve: I've approved the spec-kit feature specs/001-albums (waiting for review). " +
        "Go ahead with its next step: implement its tasks (step `implement`). Don't change its status line.",
    );
    expect(approvalRequest(approve(feature("waiting", ["spec", "plan"])))).toContain("break its plan into tasks (step `tasks`)");
    expect(approvalRequest(approve(feature("specifying", ["spec"])))).toContain("plan it (step `plan`)");
    expect(approvalRequest(approve(feature("done", ["spec", "tasks"])))).toContain("(step `converge`)");
    expect(approvalRequest(approve({ preset: "openspec", location: "openspec/changes/add-2fa", state: "ready-to-archive", parts: [] }))).toBe(
      "Approve: I've approved the OpenSpec change openspec/changes/add-2fa (ready to archive). " +
        "Go ahead with its next step: archive it (step `archive`). Don't change its status line.",
    );
    // A status asked for on the same note is still a status change
    expect(statusRequest({ source: "# T\n", status: null, note: { text: null, requestedStatus: "approved" } })).toMatch(/^Status: /);
  });

  it("leaves out an approval whose unit has moved on, and counts it", () => {
    const unit = { preset: "openspec" as const, location: "openspec/changes/add-2fa", state: "in-progress" as const };
    const result = formatReviewNotes([adr({ status: null, note: { ...note(null, "Good."), approval: { step: "apply", state: "waiting" } }, unit })]);
    expect(result.text).not.toContain("Approve:");
    expect(result.text).toContain("Overall: Good.");
    expect(result.requestsDone).toBe(1);
  });

  it("sends an approval alone, even when the comment is private", () => {
    const approval = { step: "apply" as const, state: "waiting" as const };
    expect(sendableNote({ text: "mine", requestedStatus: null, private: true, approval }, null)).toMatchObject({ text: null, approval });
  });

  it("leaves out a change the document already has, and counts it", () => {
    const result = formatReviewNotes([adr({ status: "accepted", note: note("Accepted", "Good.") })]);
    expect(result.text).toBe(
      ["Review notes on adr.md. Please revise the document as described below.", "", "Document: docs/adr.md", "Overall: Good."].join("\n"),
    );
    expect([result.documentNotes, result.requestsDone]).toEqual([1, 1]);
  });

  it("copies the thread of a note whose status change is made and has no comment", () => {
    const replies: Reply[] = [
      { id: "r1", author: { kind: "agent", name: "Claude Code" }, text: "Changed the status line.", at: "2026-11-09T10:01:00Z" },
      { id: "r2", author: { kind: "user" }, text: "Implement it", at: "2026-11-09T10:02:00Z" },
    ];
    const result = formatReviewNotes([adr({ status: "accepted", note: { ...note(null), replies } })]);
    expect(result.text).toBe(
      [
        "Review notes on adr.md. Please revise the document as described below.",
        "",
        "Document: docs/adr.md",
        "Reply from Claude Code: Changed the status line.",
        "",
        "My reply: Implement it",
      ].join("\n"),
    );
    expect(result.documentNotes).toBe(1);
  });

  it("copies a document with a note and no highlights", () => {
    const result = formatReviewNotes([adr({ note: note("rejected") })]);
    expect(result.text).toBe(
      [
        "Review notes on adr.md. Please revise the document as described below.",
        "",
        "Document: docs/adr.md",
        'Status: I\'ve decided on "rejected": change it to that word. It is "proposed" now, on line 3: `Status: proposed · 2026-10-02`.',
      ].join("\n"),
    );
  });

  it("puts each document's note under its heading", () => {
    const other = highlight("Snapshots are taken every 100 events", { position: { start: 300, end: 336 } });
    const result = formatReviewNotes([
      adr({ docId: "a", path: "docs/a.md", name: "a.md", note: note("accepted", "Ship it.") }),
      doc([other], { docId: "b", path: "docs/b.md", name: "b.md" }),
    ]);
    const lines = result.text.split("\n");
    expect(lines[0]).toBe(
      "Review notes on 2 documents. Each document's overall comment comes first, then each quote from it followed by my comment. Please revise the documents to address them.",
    );
    expect(lines.slice(2, 8)).toEqual([
      "## docs/a.md",
      "",
      'Status: I\'ve decided on "accepted": change it to that word. It is "proposed" now, on line 3: `Status: proposed · 2026-10-02`.',
      "",
      "Overall: Ship it.",
      "",
    ]);
    expect(lines[8]).toBe("## docs/b.md");
    expect(lines[10]?.startsWith("1. docs/b.md:")).toBe(true);
  });
});

describe("formatReviewNotes for an agent", () => {
  it("gives each note's id with its replies", () => {
    const h = highlight("one table per aggregate", {
      id: "a1b2c3d4e5f60718",
      note: "Why not a single table?",
      replies: [
        { id: "r1", author: { kind: "agent", name: "Claude Code" }, text: "Which table?", at: "2026-11-10T10:02:00Z" },
        { id: "r2", author: { kind: "user" }, text: "The events table.\n\nOne for all.", at: "2026-11-10T10:05:00Z" },
      ],
    });
    const { text } = formatReviewNotes([doc([h])], null, { noteIds: true });
    expect(text).toBe(
      [
        `1. docs/adr.md:${lineOf("one table per")} · Event store › Decision · note a1b2c3d4`,
        "   > one table per aggregate",
        "",
        "   Why not a single table?",
        "",
        "   Reply from Claude Code: Which table?",
        "",
        "   My reply: The events table.",
        "",
        "   One for all.",
      ].join("\n"),
    );
    // Copied: the replies, without the id
    const copied = formatReviewNotes([doc([h])], null).text;
    expect(copied).not.toContain("a1b2c3d4");
    expect(copied).toContain("   Reply from Claude Code: Which table?\n\n   My reply: The events table.");
  });

  it("words an agent's notes as its own, with a decision's options and the user's pick in their reply", () => {
    const claude = { kind: "agent" as const, name: "Claude Code" };
    const question = highlight("one table per aggregate", { note: "Why per aggregate?", author: claude, kind: "question" });
    const decision = highlight("one table per aggregate", {
      note: "Which store?",
      author: claude,
      kind: "decision",
      options: ["Postgres", "SQLite"],
      replies: [{ id: "r1", author: { kind: "user" }, text: "SQLite", at: "2026-11-10T10:05:00Z", choice: 1 }],
    });
    const commented = {
      ...decision,
      replies: [{ id: "r1", author: { kind: "user" as const }, text: "Small enough.", at: "2026-11-10T10:05:00Z", choice: 1 }],
    };
    expect(formatReviewNotes([doc([question])], null).text.split("\n").slice(-1)).toEqual([
      "   Question from Claude Code: Why per aggregate?",
    ]);
    expect(formatReviewNotes([doc([decision])], null).text.split("\n").slice(-6)).toEqual([
      "   Decision from Claude Code: Which store?",
      "",
      "   1. Postgres",
      "   2. SQLite",
      "",
      "   My choice: 2. SQLite",
    ]);
    expect(formatReviewNotes([doc([commented])], null).text.split("\n").slice(-2)).toEqual(["   My choice: 2. SQLite", "   Small enough."]);
    expect([pickedOption(decision), pickedOption(question)]).toEqual([1, undefined]);
  });

  it("numbers the options an agent's reply offers, and words the user's pick of them", () => {
    const claude = { kind: "agent" as const, name: "Claude Code" };
    const h = highlight("one table per aggregate", {
      note: "Add more examples?",
      replies: [
        { id: "r1", author: claude, text: "Which ones?", at: "2026-11-10T10:02:00Z", options: ["TypeScript", "Shell"] },
        { id: "r2", author: { kind: "user" }, text: "Shell", at: "2026-11-10T10:05:00Z", choice: 1 },
      ],
    });
    expect(formatReviewNotes([doc([h])], null).text.split("\n").slice(-7)).toEqual([
      "",
      "   Reply from Claude Code: Which ones?",
      "",
      "   1. TypeScript",
      "   2. Shell",
      "",
      "   My choice: 2. Shell",
    ]);
    expect([openOptions(h), pickedOption(h)]).toEqual([["TypeScript", "Shell"], 1]);
    // The agent answers: nothing open any more
    const answered = { ...h, replies: [...(h.replies ?? []), { id: "r3", author: claude, text: "Added.", at: "2026-11-10T10:07:00Z" }] };
    expect([openOptions(answered), pickedOption(answered), optionsBefore(answered)[1]]).toEqual([undefined, undefined, ["TypeScript", "Shell"]]);
  });

  it("names an imported comment's author", () => {
    const h = highlight("one table per aggregate", { note: "Nit.", author: { kind: "github", login: "octocat" } });
    expect(formatReviewNotes([doc([h])], null).text.split("\n").slice(-2)).toEqual(["   Nit.", "   — @octocat"]);
  });

  it("gives the replies to the document's note", () => {
    const n: DocumentNote = {
      text: "Ship it.",
      requestedStatus: null,
      created: "2026-11-08T10:00:00Z",
      updated: "2026-11-08T10:00:00Z",
      replies: [{ id: "r1", author: { kind: "agent" as const, name: "Codex" }, text: "Done.", at: "2026-11-10T10:02:00Z" }],
    };
    const { text } = formatReviewNotes([doc([], { note: n })], null, { noteIds: true });
    expect(text).toBe(["Document: docs/adr.md", "Overall: Ship it.", "", "Reply from Codex: Done."].join("\n"));
  });
});

describe("answeredBy", () => {
  const agent = { author: { kind: "agent" as const, name: "Claude Code" } };
  const user = { author: { kind: "user" as const } };

  it("names the agent whose reply is the latest on a sent note", () => {
    expect(answeredBy({ state: "sent", replies: [user, agent] })).toBe("Claude Code");
  });

  it("names the agent that wrote a sent note nobody has replied to", () => {
    expect(answeredBy({ state: "sent", ...agent })).toBe("Claude Code");
    expect(answeredBy({ state: "sent", ...agent, replies: [user] })).toBeNull();
  });

  it("is null while the note waits on the agent, or isn't sent", () => {
    expect(answeredBy({ state: "sent" })).toBeNull();
    expect(answeredBy({ state: "sent", replies: [agent, user] })).toBeNull();
    expect(answeredBy({ state: "addressed", replies: [agent] })).toBeNull();
    expect(answeredBy({ replies: [agent] })).toBeNull();
  });
});
