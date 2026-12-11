/**
 * documentTree.ts — The document list grouped by folder, for the sidebar.
 *
 * Only folders that hold documents appear, and the tree is kept shallow:
 *   - a folder whose only content is one subfolder merges with it
 *     ("api / v2 / endpoints"), as VS Code's compact folders do;
 *   - when everything sits inside one folder, its contents are the top level.
 * Folders come first, in natural, case-insensitive order ("v2" before
 * "v10"); then documents, by file name the same way unless the list's sort
 * (documentSort.ts) says otherwise.
 *
 * A spec-kit feature or an OpenSpec change (frameworks.ts) is a folder whose
 * row is the unit: its documents, at any depth, are listed under it in the
 * preset's order, and it's never merged with the folders around it.
 */

import type { FrameworkUnit } from "./frameworks";
import type { DocumentMeta } from "./types";

export interface FolderNode {
  kind: "folder";
  /** Path of the (last) folder it shows, e.g. "docs/api/v2" — stable across renders. */
  key: string;
  /** What the row shows: "api / v2" for merged folders. */
  label: string;
  children: TreeNode[];
  /** Set when the folder is a framework's unit: `children` are its parts, in order. */
  unit?: FrameworkUnit;
}

export interface DocumentNode {
  kind: "document";
  doc: DocumentMeta;
}

export type TreeNode = FolderNode | DocumentNode;

interface Folder {
  name: string;
  path: string;
  folders: Map<string, Folder>;
  docs: DocumentMeta[];
  /** Set when the folder is a unit: its documents at any depth are in `docs`. */
  unit?: FrameworkUnit;
}

const SEPARATOR = " / ";

function collect(documents: readonly DocumentMeta[], units: ReadonlyMap<string, FrameworkUnit>): Folder {
  const root: Folder = { name: "", path: "", folders: new Map(), docs: [] };
  for (const doc of documents) {
    const parts = doc.location.split("/").slice(0, -1);
    let folder = root;
    for (const part of parts) {
      // A unit holds everything under it
      if (folder.unit !== undefined) break;
      let child = folder.folders.get(part);
      if (child === undefined) {
        const path = folder.path === "" ? part : `${folder.path}/${part}`;
        const unit = units.get(path);
        child = { name: part, path, folders: new Map(), docs: [], ...(unit === undefined ? {} : { unit }) };
        folder.folders.set(part, child);
      }
      folder = child;
    }
    folder.docs.push(doc);
  }
  return root;
}

/** A unit's documents in its parts' order (FrameworkUnit.parts). */
function unitNodes(folder: Folder, unit: FrameworkUnit): TreeNode[] {
  const rank = new Map(unit.parts.map((part, i) => [part.id, i]));
  const at = (doc: DocumentMeta) => rank.get(doc.id) ?? unit.parts.length;
  return [...folder.docs].sort((a, b) => at(a) - at(b) || byName.compare(a.location, b.location)).map((doc) => ({ kind: "document", doc }));
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

type Compare = (a: DocumentMeta, b: DocumentMeta) => number;

const byLocation: Compare = (a, b) => byName.compare(a.location, b.location);

/** Tree nodes for `folder`'s contents, its documents in `compare`'s order. */
function nodesOf(folder: Folder, compare: Compare): TreeNode[] {
  const folders: FolderNode[] = [];
  const docs: DocumentNode[] = folder.docs.map((doc) => ({ kind: "document", doc }));

  for (const start of folder.folders.values()) {
    // Merge chains of folders that hold nothing but one subfolder
    let current = start;
    let label = start.name;
    while (current.unit === undefined && current.docs.length === 0 && current.folders.size === 1) {
      const [only] = current.folders.values();
      if (only === undefined || only.unit !== undefined) break;
      current = only;
      label += SEPARATOR + only.name;
    }
    const unit = current.unit;
    folders.push(
      unit === undefined
        ? { kind: "folder", key: current.path, label, children: nodesOf(current, compare) }
        : { kind: "folder", key: current.path, label: unit.name, children: unitNodes(current, unit), unit },
    );
  }

  folders.sort((a, b) => byName.compare(a.label, b.label));
  docs.sort((a, b) => compare(a.doc, b.doc));
  return [...folders, ...docs];
}

/**
 * The sidebar's tree for `documents`, with `units` (frameworks.ts) by
 * folder, and each folder's documents in `compare`'s order (a unit's keep
 * their preset's).
 */
export function buildDocumentTree(
  documents: readonly DocumentMeta[],
  units: ReadonlyMap<string, FrameworkUnit> = new Map(),
  compare: Compare = byLocation,
): TreeNode[] {
  const nodes = nodesOf(collect(documents, units), compare);
  // Everything inside one folder: show its contents at the top level (a unit stays a row)
  const [only] = nodes;
  return nodes.length === 1 && only?.kind === "folder" && only.unit === undefined ? only.children : nodes;
}

/** Keys of the folders containing `location` in `tree` (to expand them). */
export function foldersContaining(tree: readonly TreeNode[], location: string): string[] {
  for (const node of tree) {
    if (node.kind === "document") {
      if (node.doc.location === location) return [];
      continue;
    }
    const inside = foldersContaining(node.children, location);
    const found = inside.length > 0 || node.children.some((c) => c.kind === "document" && c.doc.location === location);
    if (found) return [node.key, ...inside];
  }
  return [];
}

/** Keys of the folders above the units in `tree` (to show them), the units' own left out. */
export function foldersAboveUnits(tree: readonly TreeNode[]): string[] {
  const keys: string[] = [];
  const visit = (nodes: readonly TreeNode[], above: readonly string[]): boolean => {
    let found = false;
    for (const node of nodes) {
      if (node.kind !== "folder") continue;
      if (node.unit !== undefined) found = true;
      else if (visit(node.children, [...above, node.key])) {
        keys.push(node.key);
        found = true;
      }
    }
    return found;
  };
  visit(tree, []);
  return keys;
}

/** Whether a workspace location ("docs/api/v2.md") is inside `folder`, at any depth; always when null. */
export function inFolder(location: string, folder: string | null): boolean {
  return folder === null || location.startsWith(folder + "/");
}

/** Documents inside `folder` ("docs/api"), at any depth; all of them when null (Focus on Folder). */
export function documentsInFolder(documents: DocumentMeta[], folder: string | null): DocumentMeta[] {
  if (folder === null) return documents;
  return documents.filter((doc) => inFolder(doc.location, folder));
}

/**
 * The document to open first in `folder` (the workspace when null): its own
 * README.md, in any case, since that's where a repository starts; else its
 * first document in scan order.
 */
export function startDocument(documents: DocumentMeta[], folder: string | null): DocumentMeta | undefined {
  const inside = documentsInFolder(documents, folder);
  const readme = (folder === null ? "" : folder + "/") + "readme.md";
  return inside.find((doc) => doc.location.toLowerCase() === readme) ?? inside[0];
}
