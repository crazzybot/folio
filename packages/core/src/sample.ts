/**
 * sample.ts — Try It on a Sample (docs/design/first-run.md §2): copy the
 * sample project into a new folder the user chose, with the marks a coding
 * agent left on it.
 *
 * The sample is the live demo's: its files (demo/relay) and the demo's
 * bundle (demo/build/bundle.json, made by desktop/scripts/demo-bundle.mjs),
 * which has the seed marks by document id, the documents' locations, and
 * the versions read before the seeded review round. The app ships both,
 * and a README of its own (demo/sample/README.md) for the copy: the demo's
 * is about the browser demo.
 *
 * Folio writes only the folder it makes here, which must not exist yet:
 * no document of the user's is touched.
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { MarksStore } from "./marks";
import { ReadsStore } from "./reads";

/** What the sample takes from the demo's bundle.json. */
interface SampleBundle {
  documents: { id: string; location: string }[];
  seedMarks: Record<string, unknown>;
  readVersions: Record<string, { text: string; at: string }>;
}

/** Where the sample's parts are. */
export interface SampleSource {
  /** The sample project's folder, copied as it is. */
  files: string;
  /** The demo's bundle.json. */
  bundle: string;
  /** The app's own README.md, copied over the demo's, which is about the browser demo. */
  readme: string;
}

function isBundle(value: unknown): value is SampleBundle {
  if (typeof value !== "object" || value === null) return false;
  const { documents, seedMarks, readVersions } = value as Record<string, unknown>;
  return Array.isArray(documents) && typeof seedMarks === "object" && seedMarks !== null && typeof readVersions === "object" && readVersions !== null;
}

/**
 * Copy the sample into `target`, a new folder (an existing one is refused
 * with EEXIST), then give its documents the seed marks and read versions.
 */
export async function installSample(source: SampleSource, target: string, marks: MarksStore, reads: ReadsStore): Promise<void> {
  const bundle: unknown = JSON.parse(await fs.readFile(source.bundle, "utf8"));
  if (!isBundle(bundle)) throw new Error(`${source.bundle} isn't the demo's bundle`);
  // Not recursive: the folder is new, or nothing is written
  await fs.mkdir(target);
  try {
    // Entry by entry, into the folder just made: newer Node (Electron's)
    // refuses to copy a directory onto an existing one with errorOnExist
    for (const entry of await fs.readdir(source.files)) {
      if (entry === ".DS_Store") continue;
      await fs.cp(path.join(source.files, entry), path.join(target, entry), {
        recursive: true,
        errorOnExist: true,
        force: false,
        filter: (src) => path.basename(src) !== ".DS_Store",
      });
    }
    await fs.copyFile(source.readme, path.join(target, "README.md"));
  } catch (error) {
    // The folder is Folio's own, made above: a half copy would only block the next try
    await fs.rm(target, { recursive: true, force: true });
    throw error;
  }
  for (const { id, location } of bundle.documents) {
    const file = path.join(target, ...location.split("/"));
    const seed = bundle.seedMarks[id];
    if (seed !== undefined) await marks.seed(file, seed);
    const read = bundle.readVersions[id];
    if (read !== undefined) await reads.seed(file, read.text, read.at);
  }
}
