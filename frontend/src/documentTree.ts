/**
 * documentTree.ts — The document list grouped by folder, for the sidebar.
 *
 * Only folders that hold documents appear, and the tree is kept shallow:
 *   - a folder whose only content is one subfolder merges with it
 *     ("api / v2 / endpoints"), as VS Code's compact folders do;
 *   - when everything sits inside one folder, its contents are the top level.
 * Folders come first, then documents; each in natural, case-insensitive order
 * ("v2" before "v10", "CHANGELOG" before "notes/…" before "README").
 */

import type { DocumentMeta } from "./types";

export interface FolderNode {
  kind: "folder";
  /** Path of the (last) folder it shows, e.g. "docs/api/v2" — stable across renders. */
  key: string;
  /** What the row shows: "api / v2" for merged folders. */
  label: string;
  children: TreeNode[];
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
}

const SEPARATOR = " / ";

function collect(documents: readonly DocumentMeta[]): Folder {
  const root: Folder = { name: "", path: "", folders: new Map(), docs: [] };
  for (const doc of documents) {
    const parts = doc.location.split("/").slice(0, -1);
    let folder = root;
    for (const part of parts) {
      let child = folder.folders.get(part);
      if (child === undefined) {
        const path = folder.path === "" ? part : `${folder.path}/${part}`;
        child = { name: part, path, folders: new Map(), docs: [] };
        folder.folders.set(part, child);
      }
      folder = child;
    }
    folder.docs.push(doc);
  }
  return root;
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Tree nodes for `folder`'s contents. */
function nodesOf(folder: Folder): TreeNode[] {
  const folders: FolderNode[] = [];
  const docs: DocumentNode[] = folder.docs.map((doc) => ({ kind: "document", doc }));

  for (const start of folder.folders.values()) {
    // Merge chains of folders that hold nothing but one subfolder
    let current = start;
    let label = start.name;
    while (current.docs.length === 0 && current.folders.size === 1) {
      const [only] = current.folders.values();
      if (only === undefined) break;
      current = only;
      label += SEPARATOR + only.name;
    }
    folders.push({ kind: "folder", key: current.path, label, children: nodesOf(current) });
  }

  folders.sort((a, b) => byName.compare(a.label, b.label));
  docs.sort((a, b) => byName.compare(a.doc.location, b.doc.location));
  return [...folders, ...docs];
}

/** The sidebar's tree for `documents`. */
export function buildDocumentTree(documents: readonly DocumentMeta[]): TreeNode[] {
  const nodes = nodesOf(collect(documents));
  // Everything inside one folder: show its contents at the top level
  const [only] = nodes;
  return nodes.length === 1 && only?.kind === "folder" ? only.children : nodes;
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
