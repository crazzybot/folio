// The simulated agent's rounds in the live demo (docs/design/live-demo.md §2):
// read from demo/agent-rounds/ by demo-bundle.mjs, and checked, so editing a
// demo document can't leave the agent answering about text that isn't there.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";

const isText = (value) => typeof value === "string" && value.trim() !== "";

/**
 * One document's round, for the bundle: its revision and the replies. Throws
 * when something in it doesn't fit the document.
 *
 * @param location the document's
 * @param content  its text before the round
 * @param revision its text after
 * @param replies  `[{ passage, replacement, text }]`
 * @param noted    the quotes of the notes a first visit starts with on it
 * @param findPassage the core's (packages/core/src/sourceMap.ts)
 */
export function agentRound({ location, content, revision, replies, noted, findPassage }) {
  const fail = (message) => {
    throw new Error(`agent round on ${location}: ${message}`);
  };
  if (revision === content) fail("its revision is the same as the document");
  if (!Array.isArray(replies) || replies.length === 0) fail("it needs replies");
  const spans = replies.map(({ passage, replacement, text }) => {
    if (!isText(passage) || !isText(replacement) || !isText(text)) fail("a reply needs a passage, a replacement and a text");
    const span = findPassage(content, passage);
    if (span === null) fail(`"${passage}" isn't in the document`);
    if (findPassage(revision, passage) !== null) fail(`"${passage}" is still in the revision`);
    if (findPassage(revision, replacement) === null) fail(`"${replacement}" isn't in the revision`);
    return span;
  });
  // A first visit's note the revision takes the text from must get an answer, and the new text
  for (const quote of noted) {
    const at = findPassage(content, quote);
    const answered = at !== null && spans.some((span) => at.start < span.end && span.start < at.end);
    if (findPassage(revision, quote) === null && !answered) fail(`the seeded note on "${quote}" loses its passage, and has no reply`);
  }
  return { revision, replies: replies.map(({ passage, replacement, text }) => ({ passage, replacement, text })) };
}

/** The rounds in `dir`: by the document's location (its path there without ".json"), the parsed file and the revision's text. */
export function readAgentRounds(dir) {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => {
      const location = file.slice(0, -".json".length).split(sep).join("/");
      const { revision, replies } = JSON.parse(readFileSync(join(dir, file), "utf8"));
      const path = isText(revision) ? join(dir, dirname(file), revision) : null;
      if (path === null || !existsSync(path)) throw new Error(`agent round on ${location}: its revision ${revision} doesn't exist`);
      return { location, revision: readFileSync(path, "utf8"), replies };
    });
}
