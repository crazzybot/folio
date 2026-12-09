#!/usr/bin/env node
// Checks the map of the code for coding agents (docs/agent/ and the
// packages' CLAUDE.md files) against the repository, so it can't quietly
// go stale. See docs/design/agent-layer.md §5.
//
//   node scripts/check-agent-docs.mjs
//
// Fails when:
//   - a repository path in backticks doesn't exist;
//   - a name in a Files table isn't found as a word in the file on its row;
//   - a relative link doesn't lead to a file.
// It can't tell whether a rule is still true: renamed and deleted files and
// functions are what it catches.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const MAP_FILES = [
  ...readdirSync(join(ROOT, "docs/agent"))
    .filter((name) => name.endsWith(".md"))
    .map((name) => `docs/agent/${name}`),
  "frontend/CLAUDE.md",
  "desktop/CLAUDE.md",
  "packages/core/CLAUDE.md",
  "packages/mcp/CLAUDE.md",
].filter((file) => existsSync(join(ROOT, file)));

// The folders a path in backticks starts with. Anything else in backticks
// (a function, a key, `~/.folio/marks`) isn't a repository path.
const TOP_LEVEL = /^(frontend|desktop|packages|plugins|docs|docs-site|scripts|tests|demo|site|\.github)\//;
// Placeholders and globs: `docs/agent/<subsystem>.md`, `scripts/media/*.mjs`
const NOT_A_PATH = /[<>*…{}\s]/;

const problems = [];

for (const file of MAP_FILES) {
  const text = readFileSync(join(ROOT, file), "utf8");
  const lines = text.split("\n");
  // Fenced code blocks are diagrams and commands, not references.
  let inFence = false;
  lines.forEach((line, index) => {
    const where = `${file}:${index + 1}`;
    if (line.trimStart().startsWith("```")) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;

    for (const [, code] of line.matchAll(/`([^`]+)`/g)) {
      if (!code || !TOP_LEVEL.test(code) || NOT_A_PATH.test(code)) continue;
      if (!existsSync(join(ROOT, code.replace(/\/$/, "")))) {
        problems.push(`${where}: \`${code}\` doesn't exist`);
      }
    }

    for (const [, target] of line.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (!target || /^([a-z]+:|#)/.test(target)) continue;
      const path = join(ROOT, dirname(file), target.split("#")[0] ?? "");
      if (!existsSync(path)) {
        problems.push(`${where}: the link to ${target} is broken`);
      }
    }

    // A Files table row: | `path` | `name`, `name`: words |
    const row = /^\|\s*`([^`]+)`\s*\|(.*)\|\s*$/.exec(line);
    if (row && row[1] && TOP_LEVEL.test(row[1])) {
      const path = join(ROOT, row[1]);
      if (!existsSync(path) || statSync(path).isDirectory()) return;
      const source = readFileSync(path, "utf8");
      for (const [, name] of (row[2] ?? "").matchAll(/`([^`]+)`/g)) {
        if (!name) continue;
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (!new RegExp(`(^|[^\\w$])${escaped}($|[^\\w$])`).test(source)) {
          problems.push(`${where}: \`${name}\` isn't in ${row[1]}`);
        }
      }
    }
  });
}

if (problems.length > 0) {
  console.error(
    `The map of the code is out of date (${problems.length}):\n` +
      problems.map((problem) => `  ${problem}`).join("\n") +
      "\nUpdate docs/agent/ or the packages' CLAUDE.md files in this change.",
  );
  process.exit(1);
}
console.log(`The map of the code agrees with the repository (${MAP_FILES.length} files).`);
