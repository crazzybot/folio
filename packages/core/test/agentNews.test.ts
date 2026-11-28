import { describe, expect, it } from "vitest";
import { newsOn, newsSentence, newsWords, type News } from "../src/agentNews";
import type { Author, Reply } from "../src/markTypes";
import { agentAsks } from "../src/reviewNotes";

const claude: Author = { kind: "agent", name: "Claude Code" };
const user: Author = { kind: "user" };
const reply = (author: Author, extra: Partial<Reply> = {}): Reply => ({ id: "r", author, text: "x", at: "2026-11-28T10:00:00Z", ...extra });

describe("agentAsks", () => {
  it("reads the kind of the agent's latest message", () => {
    expect(agentAsks({ author: claude, kind: "question" })).toBe(true);
    expect(agentAsks({ author: claude, kind: "decision", options: ["A", "B"] })).toBe(true);
    expect(agentAsks({ author: claude, kind: "comment" })).toBe(false);
    // The user's note: only the agent's reply can ask
    expect(agentAsks({})).toBe(false);
    expect(agentAsks({ replies: [reply(claude)] })).toBe(false);
    expect(agentAsks({ replies: [reply(claude, { kind: "question" })] })).toBe(true);
    expect(agentAsks({ replies: [reply(claude, { options: ["A", "B"] })] })).toBe(true);
    // Its own question, answered by the user, then by the agent without asking again
    expect(agentAsks({ author: claude, kind: "question", replies: [reply(user), reply(claude)] })).toBe(false);
    // The user's reply after the agent's question doesn't change what the agent's message is
    expect(agentAsks({ replies: [reply(claude, { kind: "question" }), reply(user)] })).toBe(true);
  });
});

describe("newsOn", () => {
  it("names the agent's note not opened yet by its kind", () => {
    expect(newsOn({ author: claude, kind: "question" }, 0)).toBe("question");
    expect(newsOn({ author: claude, kind: "decision", options: ["A", "B"] }, 0)).toBe("question");
    expect(newsOn({ author: claude, kind: "comment" }, 0)).toBe("comment");
    expect(newsOn({ author: claude, kind: "question", seen: "2026-11-28T10:00:00Z" }, 0)).toBeNull();
  });

  it("names new replies by whether the latest asks", () => {
    expect(newsOn({ replies: [reply(claude)] }, 1)).toBe("reply");
    expect(newsOn({ replies: [reply(claude, { kind: "question" })] }, 1)).toBe("question");
    expect(newsOn({ replies: [reply(claude)] }, 0)).toBeNull();
  });
});

describe("newsWords", () => {
  const notes = (counts: Partial<Record<News, number>>, authors = ["Claude Code"]) =>
    (Object.entries(counts) as [News, number][]).flatMap(([news, n]) => Array.from({ length: n }, () => ({ authors, news })));

  it("never calls a comment a question", () => {
    expect(newsSentence(notes({ question: 7 }))).toBe("Claude Code asked 7 questions");
    expect(newsSentence(notes({ question: 7, comment: 2 }))).toBe("Claude Code asked 7 questions and left 2 comments");
    expect(newsSentence(notes({ comment: 1 }))).toBe("Claude Code left a comment");
    expect(newsSentence(notes({ reply: 3, question: 2 }))).toBe("Claude Code replied to 3 notes and asked 2 questions");
    expect(newsSentence(notes({ reply: 1, question: 1, comment: 2 }))).toBe("Claude Code replied to a note, asked a question and left 2 comments");
    expect(newsSentence([])).toBeNull();
  });

  it("puts the first count apart, for the pill", () => {
    expect(newsWords(notes({ question: 7, comment: 2 }))).toEqual({ who: "Claude Code", did: "asked", count: "7 questions", rest: " and left 2 comments" });
  });

  it("names two agents, and more as agents", () => {
    expect(newsWords([...notes({ reply: 1 }), ...notes({ reply: 1 }, ["Codex"])])?.who).toBe("Claude Code and Codex");
    expect(newsWords([...notes({ reply: 1 }, ["A", "B", "C"])])?.who).toBe("Agents");
  });
});
