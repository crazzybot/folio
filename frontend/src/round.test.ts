import { describe, expect, it } from "vitest";
import { codeText, commitRequest, committer, decisionsSince, decisionsText, documentsWithTicks, hasChanges, tickedTasks } from "./round";
import type { AgentSession, DocumentNote, Highlight, Reply, WorkRound } from "./types";

const agent = { kind: "agent", name: "Claude Code" } as const;
const user = { kind: "user" } as const;

function highlight(fields: Partial<Highlight>): Highlight {
  return {
    id: "h1",
    color: "yellow",
    note: "Why?",
    quote: { exact: "x", prefix: "", suffix: "" },
    position: { start: 0, end: 1 },
    created: "2026-12-10T08:00:00Z",
    updated: "2026-12-10T08:00:00Z",
    ...fields,
  };
}

function reply(fields: Partial<Reply> & Pick<Reply, "author" | "at">): Reply {
  return { id: fields.at, text: "…", ...fields };
}

function note(fields: Partial<DocumentNote>): DocumentNote {
  return { text: null, requestedStatus: null, created: "2026-12-10T08:00:00Z", updated: "2026-12-10T10:00:00Z", ...fields };
}

const SINCE = "2026-12-10T09:00:00Z";

describe("tickedTasks", () => {
  it("counts the tasks ticked since the last commit, none for unticked ones", () => {
    const documents = [
      { location: "plan.md", status: "M" as const, tasks: { done: 6, total: 6 }, tasksBefore: { done: 2, total: 6 } },
      { location: "new.md", status: "A" as const, tasks: { done: 1, total: 3 }, tasksBefore: null },
      { location: "undone.md", status: "M" as const, tasks: { done: 0, total: 2 }, tasksBefore: { done: 1, total: 2 } },
      { location: "notes.md", status: "M" as const, tasks: null, tasksBefore: null },
    ];
    expect(tickedTasks(documents)).toBe(5);
    expect(documentsWithTicks(documents).map((doc) => doc.location)).toEqual(["plan.md", "new.md", "undone.md"]);
  });
});

describe("decisionsSince", () => {
  it("counts the user's answers to an agent's questions since the last commit", () => {
    const marks = [
      {
        highlights: [
          // An agent's decision, answered after the commit
          highlight({ author: agent, kind: "decision", options: ["A", "B"], replies: [reply({ author: user, at: "2026-12-10T10:00:00Z", choice: 0 })] }),
          // An agent's question answered before it
          highlight({ author: agent, kind: "question", replies: [reply({ author: user, at: "2026-12-10T08:30:00Z" })] }),
          // The user's note: the agent's reply asks, the user answers
          highlight({
            replies: [
              reply({ author: agent, at: "2026-12-10T09:10:00Z", kind: "question" }),
              reply({ author: user, at: "2026-12-10T09:20:00Z" }),
              // A follow-up without a question in between isn't an answer
              reply({ author: user, at: "2026-12-10T09:30:00Z" }),
            ],
          }),
          // An agent's comment: a reply to it isn't a decision
          highlight({ author: agent, kind: "comment", replies: [reply({ author: user, at: "2026-12-10T10:00:00Z" })] }),
        ],
      },
    ];
    expect(decisionsSince(marks, SINCE)).toEqual({ answered: 2, approved: 0, statusChanged: 0 });
    expect(decisionsSince(marks, null).answered).toBe(3);
  });

  it("counts approvals and status changes made since the last commit", () => {
    const marks = [
      { highlights: [], note: note({ requestedStatus: "approved" }) },
      { highlights: [], note: note({ approval: { step: "tasks", state: "waiting" } }) },
      { highlights: [], note: note({ requestedStatus: "implemented" }) },
      { highlights: [], note: note({ requestedStatus: "approved", updated: "2026-12-10T08:00:00Z" }) },
    ];
    expect(decisionsSince(marks, SINCE)).toEqual({ answered: 0, approved: 2, statusChanged: 1 });
  });
});

describe("the texts", () => {
  it("says the decisions and the code in a line each", () => {
    expect(decisionsText({ answered: 1, approved: 2, statusChanged: 0 })).toBe("1 question answered, 2 documents approved");
    expect(decisionsText({ answered: 0, approved: 0, statusChanged: 0 })).toBe("None");
    expect(codeText({ files: 14, added: 420, removed: 95 })).toBe("14 files changed, +420 −95");
    expect(codeText({ files: 0, added: 0, removed: 0 })).toBe("None");
  });

  it("asks the agent to commit on the branch", () => {
    const round: WorkRound = { branch: "feat/x", since: null, documents: [], code: { files: 1, added: 1, removed: 0 } };
    expect(hasChanges(round)).toBe(true);
    expect(hasChanges({ ...round, code: { files: 0, added: 0, removed: 0 } })).toBe(false);
    expect(commitRequest(round, "/code/app")).toMatch(/^Commit this round on the branch feat\/x in \/code\/app: /);
    expect(commitRequest(round, "/code/app")).toMatch(/Then say in one line what you committed\.$/);
    expect(commitRequest(round, "/code/app", { answered: true })).toMatch(/Then answer this message with folio_reply: what you committed, in one line\.$/);
  });
});

describe("committer", () => {
  const session = (pid: number, location: string, panel?: boolean): AgentSession => ({
    pid,
    location,
    root: `/w/${location}`,
    client: "Claude Code",
    state: "waiting",
    ...(panel === true ? { panelSession: "s1" } : {}),
  });

  it("picks one session in the repository, the agent panel's first", () => {
    const sessions = [session(1, "other"), session(2, "api/docs"), session(3, "", true)];
    expect(committer(sessions, "api")?.pid).toBe(3);
    expect(committer(sessions.slice(0, 2), "api")?.pid).toBe(2);
    expect(committer(sessions.slice(0, 1), "api")).toBeNull();
  });
});
