import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lineCount, readRound, sumNumstat } from "../src/round";

describe("sumNumstat", () => {
  it("sums the lines of the files kept, binary ones as a file without lines", () => {
    const out = ["3\t1\tsrc/a.ts", "-\t-\timg/logo.png", "10\t0\tdocs/spec.md", "0\t7\tsrc/old.ts", ""].join("\0");
    expect(sumNumstat(out, (file) => !file.endsWith(".md"))).toEqual({ files: 3, added: 3, removed: 8 });
  });
});

describe("a round in a repository", () => {
  let tmp = "";
  let repo = "";
  const run = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, {
      cwd,
      env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" },
    });
  const write = (file: string, text: string) => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  };

  beforeAll(() => {
    tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "folio-round-")));
    repo = path.join(tmp, "app");
    mkdirSync(repo);
    run(repo, "init", "-q", "-b", "main");
    write(path.join(repo, "docs", "plan.md"), "# Plan\n\n- [x] One\n- [ ] Two\n- [ ] Three\n");
    write(path.join(repo, "docs", "done.md"), "# Done\n");
    write(path.join(repo, "src", "app.ts"), "a\nb\nc\n");
    run(repo, "add", ".");
    run(repo, "commit", "-q", "-m", "feat: the plan");
  });

  afterAll(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  it("has nothing in it right after a commit", async () => {
    const round = await readRound(repo, repo);
    expect(round).toEqual({
      branch: "main",
      since: { subject: "feat: the plan", date: expect.stringMatching(/^\d{4}-/) },
      documents: [],
      code: { files: 0, added: 0, removed: 0 },
    });
  });

  it("gives the documents with their tasks then and now, and the code as counts", async () => {
    write(path.join(repo, "docs", "plan.md"), "# Plan\n\n- [x] One\n- [x] Two\n- [x] Three\n");
    write(path.join(repo, "docs", "new.md"), "# New\n\n- [ ] Later\n");
    write(path.join(repo, "src", "app.ts"), "a\nB\nc\nd\n");
    write(path.join(repo, "src", "added.ts"), "x\ny");
    write(path.join(repo, "notes.txt"), "one\n");
    run(repo, "add", "notes.txt");

    const round = await readRound(repo, path.join(repo, "docs"));
    expect(round.documents).toEqual([
      { location: "new.md", status: "A", tasks: { done: 0, total: 1 }, tasksBefore: null },
      { location: "plan.md", status: "M", tasks: { done: 3, total: 3 }, tasksBefore: { done: 1, total: 3 } },
    ]);
    // app.ts +2 −1, notes.txt +1 (staged), added.ts +2 (untracked); Markdown left out
    expect(round.code).toEqual({ files: 3, added: 5, removed: 1 });
  });
});

describe("lineCount", () => {
  it("counts a last line without a newline, and none in a binary file", async () => {
    const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), "folio-lines-")));
    writeFileSync(path.join(dir, "a.txt"), "a\nb");
    writeFileSync(path.join(dir, "b.bin"), Buffer.from([1, 0, 2, 10]));
    expect(await lineCount(path.join(dir, "a.txt"))).toBe(2);
    expect(await lineCount(path.join(dir, "b.bin"))).toBe(0);
    expect(await lineCount(path.join(dir, "missing"))).toBe(0);
    rmSync(dir, { recursive: true, force: true });
  });
});
