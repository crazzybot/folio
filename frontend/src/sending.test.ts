import { describe, expect, it } from "vitest";
import {
  aboutChoices,
  aboutShown,
  plainMarkdown,
  agentNoteLabel,
  isOpenQuestion,
  agentProgress,
  countsByDoc,
  defaultSelection,
  feedbackSummary,
  filterOf,
  highlightKey,
  isCounted,
  isPrivate,
  loopKind,
  noteKey,
  picked,
  pickedUpBy,
  progressSentence,
  loopSentence,
  needsYou,
  othersSentence,
  othersTitles,
  othersToSend,
  noteFilterOf,
  sendableNote,
  sendDocuments,
  sendGroups,
  shownStates,
  unplacedFirst,
  unsentCount,
} from "./sending";
import type { DocumentMeta, DocumentNote, Highlight, Round } from "./types";

const doc = (location: string, status: string | null = null): DocumentMeta => ({
  id: location,
  filename: location,
  location,
  title: location,
  created: "",
  headings: [],
  ...(status === null ? {} : { meta: { status, statusDetail: null, date: null, people: [], tags: [], statusLine: 3 } }),
});

const highlight = (id: string, start: number, note: string | null, extra: Partial<Highlight> = {}): Highlight => ({
  id,
  color: "yellow",
  note,
  quote: { exact: id, prefix: "", suffix: "" },
  position: { start, end: start + 1 },
  created: "",
  updated: "",
  ...extra,
});

const docNote = (extra: Partial<DocumentNote> = {}): DocumentNote => ({
  text: "Overall",
  requestedStatus: null,
  created: "",
  updated: "",
  ...extra,
});

const agentReply = { id: "r", author: { kind: "agent" as const, name: "Claude Code" }, text: "Why not?", at: "" };
const userReply = { id: "u", author: { kind: "user" as const }, text: "Because.", at: "" };

describe("privacy", () => {
  it("makes highlights without a note private unless sent to the agent", () => {
    expect(isPrivate(highlight("a", 0, null))).toBe(true);
    expect(isPrivate(highlight("a", 0, "  "))).toBe(true);
    expect(isPrivate(highlight("a", 0, null, { private: false }))).toBe(false);
    expect(isPrivate(highlight("a", 0, "Why?"))).toBe(false);
    expect(isPrivate(highlight("a", 0, "Why?", { private: true }))).toBe(true);
  });

  it("keeps a locked document note's status change as feedback", () => {
    expect(sendableNote(docNote({ private: true }), null)).toBeNull();
    const request = sendableNote(docNote({ private: true, requestedStatus: "accepted" }), "proposed");
    expect([request?.text, request?.requestedStatus]).toEqual([null, "accepted"]);
    // A status the document already has isn't sent
    expect(sendableNote(docNote({ text: null, requestedStatus: "accepted" }), "accepted")).toBeNull();
    // Unless the user replied to the agent since: the thread goes, without the request
    const reply = sendableNote(docNote({ text: null, requestedStatus: "accepted", replies: [agentReply, userReply] }), "accepted");
    expect([reply?.text, reply?.requestedStatus, reply?.replies?.length]).toEqual([null, null, 2]);
    expect(sendableNote(docNote({ text: null, requestedStatus: "accepted", replies: [userReply, agentReply] }), "accepted")).toBeNull();
  });

  it("files marks under the state filter", () => {
    expect(filterOf(highlight("a", 0, null))).toBe("private");
    expect(filterOf(highlight("a", 0, "Why?", { state: "sent" }))).toBe("sent");
    expect(filterOf(highlight("a", 0, "Why?"))).toBe("open");
  });

  it("files resolved notes under Resolved, kept to yourself or not", () => {
    expect(filterOf(highlight("a", 0, "Mine", { private: true, state: "resolved" }))).toBe("resolved");
    // A status change the document now has leaves nothing to send, but the note stays resolved
    const done = docNote({ text: null, requestedStatus: "accepted", state: "resolved" });
    expect(noteFilterOf(done, "accepted")).toBe("resolved");
    expect(noteFilterOf(docNote({ text: null, requestedStatus: "accepted" }), "accepted")).toBe("private");
  });
});

describe("unplacedFirst", () => {
  it("shows notes still in the loop, and any with new replies", () => {
    expect(unplacedFirst(highlight("a", 0, "Cut this"))).toBe(true);
    expect(unplacedFirst(highlight("a", 0, "Cut this", { state: "addressed" }))).toBe(true);
    expect(unplacedFirst(highlight("a", 0, "Mine", { private: true }))).toBe(true);
    expect(unplacedFirst(highlight("a", 0, null, { private: false }))).toBe(true);
    const reply = { id: "r", author: { kind: "agent" as const, name: "Claude Code" }, text: "Removed it", at: "2026-11-15T10:00:00Z" };
    expect(unplacedFirst(highlight("a", 0, "Cut this", { state: "resolved", replies: [reply] }))).toBe(true);
  });

  it("keeps resolved notes and bare highlights for later", () => {
    expect(unplacedFirst(highlight("a", 0, null))).toBe(false);
    expect(unplacedFirst(highlight("a", 0, "Cut this", { state: "resolved" }))).toBe(false);
    const seen = { id: "r", author: { kind: "agent" as const, name: "Claude Code" }, text: "Removed it", at: "2026-11-15T10:00:00Z" };
    expect(unplacedFirst(highlight("a", 0, "Cut this", { state: "resolved", replies: [seen], seen: "2026-11-15T11:00:00Z" }))).toBe(false);
  });
});

describe("isCounted", () => {
  it("counts every highlight but resolved notes, kept to yourself or not", () => {
    expect(isCounted(highlight("a", 0, null))).toBe(true);
    expect(isCounted(highlight("a", 0, "Why?", { state: "addressed" }))).toBe(true);
    expect(isCounted(highlight("a", 0, "Why?", { state: "resolved" }))).toBe(false);
    expect(isCounted(highlight("a", 0, "Mine", { private: true, state: "resolved" }))).toBe(false);
  });

  it("leaves out documents with nothing counted", () => {
    const byDoc = new Map([
      ["a.md", { highlights: [highlight("x", 0, null), highlight("y", 2, "Done", { state: "resolved" })] }],
      ["b.md", { highlights: [highlight("z", 0, "Done", { state: "resolved" })] }],
    ]);
    expect([...countsByDoc(byDoc, isCounted)]).toEqual([["a.md", 1]]);
    expect([...countsByDoc(byDoc, (h) => !isCounted(h))]).toEqual([["a.md", 1], ["b.md", 1]]);
  });
});

describe("shownStates", () => {
  it("shows all but resolved notes until states are picked, then only those", () => {
    expect([...shownStates(new Set())].sort()).toEqual(["addressed", "open", "private", "sent"]);
    expect([...shownStates(new Set(["resolved"]))]).toEqual(["resolved"]);
  });
});

describe("feedbackSummary", () => {
  it("counts feedback by state, leaving private marks out", () => {
    const highlights = [
      highlight("a", 0, "One"),
      highlight("b", 1, "Two"),
      highlight("c", 2, "Three", { state: "sent" }),
      highlight("d", 3, "Four", { state: "addressed" }),
      highlight("e", 4, null),
      highlight("f", 5, "Mine", { private: true }),
      highlight("g", 6, "Five", { state: "sent", replies: [agentReply] }),
    ];
    expect(feedbackSummary(highlights, docNote(), null)).toBe("3 unsent · 1 sent · 1 answered · 1 addressed");
    expect(feedbackSummary([highlight("e", 4, null)], undefined, null)).toBe("");
  });
});

describe("the Send dialog", () => {
  const adr = doc("adr.md", "proposed");
  const guide = doc("guide.md");
  const groups = sendGroups([
    {
      doc: adr,
      source: "",
      note: docNote({ requestedStatus: "accepted" }),
      highlights: [
        highlight("late", 9, "Second"),
        highlight("early", 1, "First"),
        highlight("bare", 2, null),
        highlight("sent", 3, "Again?", { state: "sent" }),
        highlight("done", 4, "Fixed", { state: "addressed" }),
        highlight("gone", 5, "Moved"),
      ],
      unplaced: new Set(["gone"]),
    },
    { doc: guide, source: "", highlights: [highlight("mine", 0, "Ask Dana", { private: true })] },
    { doc: doc("empty.md"), source: "", highlights: [] },
  ]);

  it("lists open notes, offers sent ones apart and counts the rest", () => {
    expect(groups.map((g) => g.doc.id)).toEqual(["adr.md", "guide.md"]);
    const [first, second] = groups;
    expect(first?.items.map((i) => i.key)).toEqual([noteKey("adr.md"), highlightKey("adr.md", "early"), highlightKey("adr.md", "late")]);
    expect(first?.sentBefore.map((i) => i.highlight?.id)).toEqual(["sent"]);
    expect([first?.privateCount, first?.unplacedCount]).toEqual([1, 1]);
    expect([second?.items.length, second?.privateCount]).toEqual([0, 1]);
  });

  it("ticks open notes and sends what's ticked", () => {
    const selected = defaultSelection(groups);
    expect(selected.size).toBe(3);
    expect(unsentCount(groups)).toBe(selected.size);
    selected.delete(highlightKey("adr.md", "late"));
    selected.add(highlightKey("adr.md", "sent"));
    const picks = picked(groups, selected);
    expect(picks.map((p) => p.highlights.map((h) => h.id))).toEqual([["early", "sent"]]);
    expect(picks[0]?.note?.requestedStatus).toBe("accepted");
    expect(sendDocuments(picks)).toEqual([{ docId: "adr.md", highlightIds: ["early", "sent"], documentNote: true }]);
  });
});

describe("pickedUpBy", () => {
  const round = (id: string, extra: Partial<Round>): Round => ({ id, at: "2026-11-14T10:00:00Z", via: "send", sha1: "", notes: ["h1"], ...extra });

  it("names the agent that took the round that last sent the note", () => {
    expect(pickedUpBy([round("r1", { client: "Claude Code" })], "h1")).toBeNull();
    expect(pickedUpBy([round("r1", { client: "Claude Code", picked: "2026-11-14T10:00:01Z" })], "h1")).toBe("Claude Code");
    // The agent's own fetch is picked up as it's recorded; a copy never is
    expect(pickedUpBy([round("r1", { via: "mcp", client: "Cursor" })], "h1")).toBe("Cursor");
    expect(pickedUpBy([round("r1", { via: "copy" })], "h1")).toBeNull();
    // Sent again since: the new round decides
    expect(pickedUpBy([round("r1", { client: "Claude Code", picked: "x" }), round("r2", { client: "Claude Code" })], "h1")).toBeNull();
  });

  it("says so in the note's loop sentence", () => {
    expect(loopSentence("sent", null, "Claude Code")).toBe("Sent · Claude Code is working on it");
    expect(loopSentence("sent")).toBe("Sent · waiting for the agent");
  });
});

describe("agentProgress", () => {
  const round = (extra: Partial<Round>): Round => ({ id: "r1", at: "2026-11-14T10:00:00Z", via: "send", client: "Claude Code", sha1: "", notes: ["h1"], ...extra });
  const sent = { state: "sent" as const };

  it("follows a note sent from a review loop until the agent answers it", () => {
    expect(agentProgress(sent, [round({})], "h1", "Claude Code")).toEqual({ stage: "queued", agent: "Claude Code" });
    expect(agentProgress(sent, [round({ picked: "2026-11-14T10:00:01Z" })], "h1", "Claude Code")).toEqual({ stage: "working", agent: "Claude Code" });
    // Answered, or addressed: nothing to wait for
    expect(agentProgress({ state: "sent", replies: [agentReply] }, [round({ picked: "x" })], "h1", "Claude Code")).toBeNull();
    expect(agentProgress({ state: "addressed" }, [round({ picked: "x" })], "h1", "Claude Code")).toBeNull();
    // The user's reply sent again: waiting once more
    expect(agentProgress({ state: "sent", replies: [agentReply, userReply] }, [round({})], "h1", "Claude Code")?.stage).toBe("queued");
  });

  it("says when the loop ended before an answer", () => {
    expect(agentProgress(sent, [round({ picked: "x" })], "h1", null)).toEqual({ stage: "stopped", agent: "Claude Code" });
  });

  it("waits only on a loop: not for copied or fetched notes", () => {
    expect(agentProgress(sent, [{ id: "r1", at: "", via: "copy", sha1: "", notes: ["h1"] }], "h1", "Claude Code")).toBeNull();
    expect(agentProgress(sent, [round({ via: "mcp" })], "h1", "Claude Code")).toBeNull();
    expect(agentProgress(sent, [round({ notes: [], documentNote: true })], null, "Claude Code")?.stage).toBe("queued");
  });

  it("says so in a sentence", () => {
    expect(progressSentence({ stage: "working", agent: "Claude Code" })).toBe("Claude Code is working on it");
  });
});

describe("answered notes", () => {
  it("are sent notes whose latest reply is the agent's", () => {
    expect(loopKind(highlight("a", 0, "Why?", { state: "sent", replies: [agentReply] }))).toBe("answered");
    expect(loopKind(highlight("a", 0, "Why?", { state: "sent", replies: [agentReply, userReply] }))).toBe("sent");
    expect(loopKind(highlight("a", 0, "Why?", { state: "sent" }))).toBe("sent");
    expect(loopKind(highlight("a", 0, "Why?", { state: "addressed", replies: [agentReply] }))).toBe("addressed");
    expect(loopKind(docNote({ state: "sent", replies: [agentReply] }))).toBe("answered");
  });

  it("include the agent's own questions, which wait on the user until they answer", () => {
    const claude = { kind: "agent" as const, name: "Claude Code" };
    const question = highlight("a", 0, "Postgres?", { state: "sent", author: claude, kind: "question" });
    expect([loopKind(question), agentNoteLabel(question)]).toEqual(["question", "Question from Claude Code"]);
    expect(loopKind({ ...question, replies: [userReply] })).toBe("sent");
    expect(agentNoteLabel(highlight("a", 0, "Why?"))).toBeNull();
    // Open questions, for the Documents list: until the user answers
    expect([isOpenQuestion(question), isOpenQuestion({ ...question, state: "open", replies: [{ ...userReply, choice: 0 }] })]).toEqual([true, false]);
    expect(isOpenQuestion(highlight("a", 0, "Why?", { state: "sent", replies: [agentReply] }))).toBe(false);
    // A choice the agent offers in a reply to the user's note
    const offering = { ...agentReply, options: ["A", "B"] };
    expect(isOpenQuestion(highlight("a", 0, "Why?", { state: "sent", replies: [offering] }))).toBe(true);
    // A question in words the agent says it asks; an answer without it stays answered
    const asking = highlight("a", 0, "Why?", { state: "sent", replies: [{ ...agentReply, kind: "question" as const }] });
    expect([loopKind(asking), isOpenQuestion(asking)]).toEqual(["question", true]);
    expect(loopKind(highlight("a", 0, "Why?", { state: "sent", replies: [agentReply] }))).toBe("answered");
    // The agent's own question, answered by the user and then by the agent without asking again
    expect(loopKind({ ...question, replies: [userReply, agentReply] })).toBe("answered");
    expect(needsYou("question")).toBe(true);
  });

  it("show the agent's Markdown as plain text where it can't be rendered", () => {
    expect(plainMarkdown("Keep **Goals** and `retries`; see [the ADR](docs/adr.md), _not_ snake_case.")).toBe(
      "Keep Goals and retries; see the ADR, not snake_case.",
    );
    expect(plainMarkdown("# Title\n- one\n2. two")).toBe("Title\none\ntwo");
  });

  it("wait on the user", () => {
    expect(needsYou("answered")).toBe(true);
    expect(loopSentence("answered", null, "Claude Code")).toBe("Answered by Claude Code · reply or resolve it");
  });
});

describe("notes left in other documents", () => {
  const claude = { kind: "agent" as const, name: "Claude Code" };
  const spec = doc("docs/spec.md");
  const adr = doc("docs/adr/0001.md");
  const plan = doc("docs/plan.md");
  const other = doc("other/notes.md");
  const documents = [spec, adr, plan, other];
  const byDoc = new Map([
    // The open document: never counted
    ["docs/spec.md", { highlights: [highlight("s", 0, "Mine")] }],
    // An answer to the agent's question, saved to send, and one of the user's notes
    [
      "docs/adr/0001.md",
      {
        highlights: [
          highlight("q", 0, "Postgres?", { author: claude, kind: "question", state: "open", replies: [userReply] }),
          highlight("n", 5, "Why 100?"),
        ],
      },
    ],
    // Sent, private and resolved: not what the dialog ticks; a reply after the agent's answer is
    [
      "docs/plan.md",
      {
        highlights: [
          highlight("sent", 0, "Sent", { state: "sent" }),
          highlight("private", 2, null),
          highlight("resolved", 4, "Done", { state: "resolved" }),
          highlight("reply", 6, "Why?", { state: "open", replies: [agentReply, userReply] }),
        ],
      },
    ],
    ["other/notes.md", { highlights: [], note: docNote() }],
  ]);

  it("counts answers and notes apart, in the documents the dialog would tick them in", () => {
    const left = othersToSend(documents, byDoc, spec.id, null);
    expect([left.answers, left.notes, left.docs.map((d) => d.id)]).toEqual([2, 2, ["docs/adr/0001.md", "docs/plan.md", "other/notes.md"]]);
  });

  it("keeps to the folders of the agents Live on the open document", () => {
    const left = othersToSend(documents, byDoc, spec.id, ["docs"]);
    expect([left.answers, left.notes, left.docs.length]).toEqual([2, 1, 2]);
    // An agent on the whole workspace reaches every document
    expect(othersToSend(documents, byDoc, spec.id, [""]).docs.length).toBe(3);
    expect(othersToSend(documents, byDoc, spec.id, ["elsewhere"]).docs).toEqual([]);
  });

  it("says what's left out, answers first", () => {
    const docs = [adr, plan];
    expect(othersSentence({ answers: 3, notes: 1, docs })).toBe("3 answers and 1 note in 2 other documents aren't included");
    expect(othersSentence({ answers: 0, notes: 4, docs })).toBe("4 notes in 2 other documents aren't included");
    expect(othersSentence({ answers: 1, notes: 0, docs: [adr] })).toBe("1 answer in 1 other document isn't included");
    expect(othersSentence({ answers: 0, notes: 0, docs: [] })).toBeNull();
  });

  it("names five documents on hover, then how many more", () => {
    expect(othersTitles([adr, plan])).toBe("docs/adr/0001.md\ndocs/plan.md");
    const seven = Array.from({ length: 7 }, (_, i) => doc(`d${i}.md`));
    expect(othersTitles(seven)).toBe("d0.md\nd1.md\nd2.md\nd3.md\nd4.md\nand 2 more");
  });
});

describe("what the message is about", () => {
  const spec = doc("docs/design/spec.md");
  const plan = doc("docs/design/plan.md");
  const adr = doc("docs/adr/0001.md");
  const kinds = (r: ReturnType<typeof aboutChoices>) => r.choices.map((c) => `${c.kind}:${c.label}`);

  it("starts on the document it was opened for, offering its folder and the workspace", () => {
    const about = aboutChoices({ docs: [spec], forDocument: true, focus: null, root: "" });
    expect(kinds(about)).toEqual(["document:docs/design/spec.md", "folder:docs/design/", "workspace:whole workspace"]);
    expect(about.preferred).toBe("document");
    // The focused folder, when it holds the document
    expect(kinds(aboutChoices({ docs: [spec], forDocument: true, focus: "docs", root: "" }))[1]).toBe("folder:docs/");
    // Nothing below the agent's root: no folder
    expect(kinds(aboutChoices({ docs: [spec], forDocument: true, focus: null, root: "docs/design" }))).toEqual([
      "document:docs/design/spec.md",
      "workspace:whole workspace",
    ]);
  });

  it("moves to the documents' folder once others are included, or the workspace", () => {
    expect(aboutChoices({ docs: [spec, plan], forDocument: true, focus: null, root: "" })).toEqual({
      choices: [
        { kind: "folder", label: "docs/design/", location: "docs/design" },
        { kind: "workspace", label: "whole workspace", location: "" },
      ],
      preferred: "folder",
    });
    expect(aboutChoices({ docs: [spec, adr], forDocument: true, focus: null, root: "" }).preferred).toBe("folder"); // docs/
    expect(aboutChoices({ docs: [spec, doc("README.md")], forDocument: true, focus: null, root: "" }).preferred).toBe("workspace");
  });

  it("starts from the Marks view on the focused folder, else the workspace", () => {
    expect(aboutChoices({ docs: [spec, plan], forDocument: false, focus: "docs/design", root: "" }).preferred).toBe("folder");
    expect(aboutChoices({ docs: [spec, plan], forDocument: false, focus: null, root: "" }).preferred).toBe("workspace");
  });

  it("keeps the user's choice while it's offered", () => {
    const { choices, preferred } = aboutChoices({ docs: [spec, plan], forDocument: true, focus: null, root: "" });
    expect(aboutShown(choices, preferred, "workspace").kind).toBe("workspace");
    expect(aboutShown(choices, preferred, "document").kind).toBe("folder");
  });
});
