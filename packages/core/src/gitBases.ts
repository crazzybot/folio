/**
 * gitBases.ts — The branch each repository is compared with, when the user
 * chose one in the desktop app's branch menu (Compare With). Kept by the
 * repository's main checkout, so its worktrees share the choice, in
 * ~/.folio/git-bases.json, by the Folio server, which computes git state:
 * app state, not a preference to edit by hand. The desktop app kept it in
 * its own data folder before, and hands it over once (`adopt`).
 */

import fs from "node:fs";
import path from "node:path";

// Repositories forgotten first when there are more, oldest choice first
const MAX_REPOSITORIES = 100;

/** The choices in a git-bases.json's text: repository → branch. */
export function parseBases(text: string): Map<string, string> {
  const bases = new Map<string, string>();
  try {
    const raw: unknown = JSON.parse(text);
    if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
      for (const [repo, base] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof base === "string" && base !== "") bases.set(repo, base);
      }
    }
  } catch {
    // Unreadable: none chosen
  }
  return bases;
}

export class GitBases {
  private bases: Map<string, string> | null = null;

  constructor(private readonly file: string) {}

  private load(): Map<string, string> {
    if (this.bases !== null) return this.bases;
    let text = "";
    try {
      text = fs.readFileSync(this.file, "utf8");
    } catch {
      // Missing: none chosen
    }
    this.bases = parseBases(text);
    return this.bases;
  }

  /** The branch chosen for the repository at `mainCheckout`, or null to use the one found. */
  chosen(mainCheckout: string): string | null {
    return this.load().get(mainCheckout) ?? null;
  }

  /** Remember `base` for the repository (null: forget the choice and use the one found). */
  choose(mainCheckout: string, base: string | null): void {
    const map = this.load();
    map.delete(mainCheckout);
    if (base !== null) map.set(mainCheckout, base);
    this.save();
  }

  /** The app's choices from before: each is kept unless one was made here since. */
  adopt(older: ReadonlyMap<string, string>): void {
    const map = this.load();
    const merged = new Map([...older, ...map]);
    map.clear();
    for (const [repo, base] of merged) map.set(repo, base);
    this.save();
  }

  private save(): void {
    const map = this.load();
    while (map.size > MAX_REPOSITORIES) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      // Through a temporary file: a reader never sees half of it
      const temporary = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(Object.fromEntries(map), null, 2) + "\n");
      fs.renameSync(temporary, this.file);
    } catch {
      // Not remembered after a restart this time
    }
  }
}
