// The stages of the live demo's guide (docs/design/live-demo.md §3): read
// from demo/guide/ by demo-bundle.mjs. Each stage's documents are laid over
// the ones before it and scanned, once for each option the visitor can
// choose, so they have the ids, titles and headings the app would give them.

import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";

// What an option has besides the texts for the documents
const NOT_TEXTS = new Set(["label", "cents"]);
const isText = (value) => typeof value === "string" && value.trim() !== "";
const PLACEHOLDER = /\{\{([\w-]+)\}\}/g;

/** The files in `dir`, as paths in it with "/", sorted. */
function filesIn(dir) {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => !file.split(sep).pop().startsWith(".") && statSync(join(dir, file)).isFile())
    .map((file) => file.split(sep).join("/"))
    .sort();
}

/**
 * The guide in `dir`, for the bundle: for each stage, the documents it adds
 * or replaces, by id. Each has one version, or one per option when its text
 * depends on the choice. Throws when a stage doesn't fit the others.
 *
 * @param dir  has workspace/, stages/ and steps.json
 * @param scan the documents in a folder, as `[{ meta, content }]`
 */
export async function guideStages(dir, scan) {
  const fail = (message) => {
    throw new Error(`guide: ${message}`);
  };
  const { options, stages: names } = JSON.parse(readFileSync(join(dir, "steps.json"), "utf8"));
  if (!Array.isArray(options) || options.length < 2) fail("it needs two options or more");
  if (!Array.isArray(names) || names.length === 0) fail("it needs stages");
  if (new Set(options.map((texts) => JSON.stringify(texts))).size < options.length) fail("two options have the same text");
  const folders = readdirSync(join(dir, "stages")).filter((name) => !name.startsWith("."));
  for (const name of folders) if (!names.includes(name)) fail(`stages/${name} isn't in steps.json`);
  for (const name of names) if (!folders.includes(name)) fail(`stages/${name} doesn't exist`);

  const used = new Set();
  const stages = names.map(() => ({}));
  for (const [choice, texts] of options.entries()) {
    const work = mkdtempSync(join(tmpdir(), "folio-guide-"));
    try {
      cpSync(join(dir, "workspace"), work, { recursive: true });
      let before = new Map((await scan(work)).map((doc) => [doc.meta.location, doc.content]));
      for (const [i, name] of names.entries()) {
        const files = filesIn(join(dir, "stages", name));
        if (files.length === 0) fail(`stage ${name} has no documents`);
        for (const file of files) {
          const text = readFileSync(join(dir, "stages", name, file), "utf8").replace(PLACEHOLDER, (_, key) => {
            if (typeof texts[key] !== "string" || texts[key].trim() === "") fail(`${name}/${file}: option ${choice + 1} has no text for {{${key}}}`);
            used.add(key);
            return texts[key];
          });
          if (before.get(file) === text) fail(`stage ${name} doesn't change ${file}`);
          mkdirSync(dirname(join(work, file)), { recursive: true });
          writeFileSync(join(work, file), text);
        }
        const now = await scan(work);
        for (const file of files) {
          const doc = now.find(({ meta }) => meta.location === file);
          if (doc === undefined) fail(`${name}/${file} isn't a document`);
          (stages[i][doc.meta.id] ??= []).push(doc);
        }
        before = new Map(now.map((doc) => [doc.meta.location, doc.content]));
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
  for (const texts of options) {
    for (const key of Object.keys(texts)) if (!NOT_TEXTS.has(key) && !used.has(key)) fail(`no stage has {{${key}}}`);
  }

  // The same whatever was chosen: one version is enough
  for (const documents of stages) {
    for (const [id, versions] of Object.entries(documents)) {
      if (versions.every(({ content }) => content === versions[0].content)) documents[id] = [versions[0]];
    }
  }
  return stages;
}

/**
 * What the panel and the simulated agent say, for the bundle: `steps.json`
 * with its documents' ids. Throws when it doesn't fit the stages.
 *
 * @param dir         as for guideStages
 * @param stages      what guideStages returned
 * @param findPassage the core's (packages/core/src/sourceMap.ts)
 */
export function guideScript(dir, stages, findPassage) {
  const fail = (message) => {
    throw new Error(`guide: ${message}`);
  };
  const { options, decision, suggested, change, replies, steps } = JSON.parse(readFileSync(join(dir, "steps.json"), "utf8"));
  for (const [i, option] of options.entries()) {
    if (!isText(option.label) || !isText(option.cents) || !isText(option.rule)) fail(`option ${i + 1} needs a label, cents and a rule`);
  }

  /** The id of a stage's `document`, which must have `passage`; the first stage unless given. */
  const placed = (name, { document, passage } = {}, stage = stages[0]) => {
    const [id, [draft]] = Object.entries(stage).find(([, [doc]]) => doc.meta.location === document) ?? [null, []];
    if (id === null) fail(`the ${name}'s ${document} isn't in its stage`);
    // One line of plain text: it's found in the rendered document too
    if (!isText(passage) || passage.includes("\n") || !draft.content.split("\n").some((line) => line.includes(passage))) fail(`"${passage}" isn't on a line of ${document}`);
    return id;
  };
  const docId = placed("decision", decision);
  if (!isText(decision.note)) fail("the decision needs a note");
  if (placed("suggested note", suggested) !== docId) fail("the suggested note is on another document than the decision");
  if (!isText(suggested.reply)) fail("the suggested note needs a reply");
  // Sent on the built spec, the stage before the last
  if (stages.length < 2 || placed("change", change, stages.at(-2)) !== docId) fail("the change is on another document than the decision");
  if (!isText(change.note) || !isText(change.reply) || !isText(change.word)) fail("the change needs a note, a word and a reply");
  if (!change.note.toLowerCase().split(/\W+/).includes(change.word)) fail(`the change's note doesn't say "${change.word}"`);
  // The note on the decision moves to the option's rule
  for (const [i, { rule }] of options.entries()) {
    const reviewed = stages[1]?.[docId]?.[i];
    if (reviewed === undefined || findPassage(reviewed.content, rule) === null) fail(`option ${i + 1}'s rule isn't in the second stage`);
  }
  for (const key of ["chosen", "skipped", "words", "accepted", "undecided", "built"]) if (!isText(replies?.[key])) fail(`it needs the reply "${key}"`);
  if (!Array.isArray(steps) || steps.length === 0) fail("it needs steps");
  for (const { title, text, yours, command, message, commands = [] } of steps) {
    if (!isText(title) || !isText(text) || !isText(yours) || (command !== undefined && !isText(command)) || (message !== undefined && !isText(message)) || !commands.every(isText)) fail("a step needs a title, a text and yours");
  }
  return {
    docId,
    options: options.map(({ label, cents, rule }) => ({ label, cents, rule })),
    decision: { passage: decision.passage, note: decision.note },
    suggested: { passage: suggested.passage, reply: suggested.reply },
    change: { passage: change.passage, note: change.note, word: change.word, reply: change.reply },
    replies,
    steps,
  };
}
