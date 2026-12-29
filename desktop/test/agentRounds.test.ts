import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findPassage } from "../../packages/core/src/sourceMap";
import { agentRound, readAgentRounds } from "../scripts/agentRounds.mjs";

const reply = { passage: "Limits are per endpoint.", replacement: "Limits are per tenant.", text: "Per tenant now." };
const round = {
  location: "docs/limits.md",
  content: "# Limits\n\nLimits are per endpoint.\n\nNever dropped.\n",
  revision: "# Limits\n\nLimits are per tenant.\n\nNever dropped.\n",
  replies: [reply],
  noted: ["per endpoint", "Never dropped"],
  findPassage,
};

describe("the demo agent's rounds", () => {
  it("bundles a round that fits its document", () => {
    expect(agentRound(round)).toEqual({ revision: round.revision, replies: [reply] });
  });

  it("refuses one that doesn't", () => {
    expect(() => agentRound({ ...round, revision: round.content })).toThrow("same as the document");
    expect(() => agentRound({ ...round, replies: [] })).toThrow("needs replies");
    expect(() => agentRound({ ...round, replies: [{ ...reply, text: " " }] })).toThrow("needs a passage");
    expect(() => agentRound({ ...round, replies: [{ ...reply, passage: "Limits are weekly." }] })).toThrow("isn't in the document");
    expect(() => agentRound({ ...round, replies: [{ ...reply, passage: "Never dropped." }] })).toThrow("still in the revision");
    expect(() => agentRound({ ...round, replies: [{ ...reply, replacement: "Limits are weekly." }] })).toThrow("isn't in the revision");
  });

  it("refuses a revision that takes a seeded note's passage without answering it", () => {
    const revision = "# Limits\n\nLimits are per tenant.\n";
    expect(() => agentRound({ ...round, revision })).toThrow('the seeded note on "Never dropped"');
  });

  it("reads them by the document's location", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "folio-rounds-"));
    try {
      mkdirSync(path.join(dir, "docs"));
      const file = path.join(dir, "docs", "limits.md");
      writeFileSync(`${file}.json`, JSON.stringify({ revision: "limits.md", replies: [reply] }));
      expect(() => readAgentRounds(dir)).toThrow("doesn't exist");
      writeFileSync(file, round.revision);
      expect(readAgentRounds(dir)).toEqual([{ location: "docs/limits.md", revision: round.revision, replies: [reply] }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
