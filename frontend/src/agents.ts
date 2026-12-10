/**
 * agents.ts — Agents in a review loop on the workspace (desktop): which
 * folders they listen on, and which of them get notes sent from a document.
 * The browser and the demo have none.
 */

import { useEffect, useState } from "react";
import type { AgentSession } from "./types";

/** The agents in a loop now; [] outside the desktop app. */
export function useAgents(): readonly AgentSession[] {
  const [sessions, setSessions] = useState<readonly AgentSession[]>([]);
  useEffect(() => {
    const api = window.markdownApi;
    if (!api) return;
    let live = true;
    api.agents.list().then(
      (initial) => {
        if (live) setSessions(initial);
      },
      () => {},
    );
    const unsubscribe = api.agents.onChange(setSessions);
    return () => {
      live = false;
      unsubscribe();
    };
  }, []);
  return sessions;
}

/** The agents that take notes from the document at `location`. */
export function agentsFor(sessions: readonly AgentSession[], location: string): AgentSession[] {
  return sessions.filter((s) => s.location === "" || location.startsWith(`${s.location}/`));
}

/**
 * The agents listening on a folder row. A row can stand for a chain of
 * folders ("projects / api", `folders` long): any of them counts.
 */
export function agentsAtFolder(sessions: readonly AgentSession[], folderKey: string, folders = 1): AgentSession[] {
  const parts = folderKey.split("/");
  const chain = new Set<string>();
  for (let n = Math.max(1, parts.length - folders + 1); n <= parts.length; n++) chain.add(parts.slice(0, n).join("/"));
  return sessions.filter((s) => s.location !== "" && chain.has(s.location));
}

/**
 * The agents on a focused folder: listening on it or on a folder that holds
 * it, for the focus bar's dot. Not those on the whole workspace, which hold
 * every folder. The status bar's pill shows them all.
 */
export function agentsOnFolder(sessions: readonly AgentSession[], folder: string): AgentSession[] {
  return sessions.filter((s) => s.location !== "" && (folder === s.location || folder.startsWith(`${s.location}/`)));
}

/** The agents' names: "Claude Code", "Claude Code and Cursor". */
export function agentNames(agents: readonly AgentSession[]): string {
  return listed([...new Set(agents.map((a) => a.client))]) || "the agent";
}

/** "a", "a and b", "a, b and c". */
function listed(items: readonly string[]): string {
  const [first = "", ...rest] = items;
  return rest.length === 0 ? first : `${[first, ...rest.slice(0, -1)].join(", ")} and ${rest.at(-1) ?? ""}`;
}

/** Agents in a loop on the workspace whose folders don't hold a document. */
export interface AgentsElsewhere {
  /** "Claude Code takes notes only from specs." */
  sentence: string;
  /** One of them runs in the agent panel, which can start again in the workspace. */
  inPanel: boolean;
}

/**
 * Why a document's note editors offer no Send while agents are in a loop:
 * none of them takes notes from it. Null when one does, or none is in a loop.
 */
export function agentsElsewhere(sessions: readonly AgentSession[], location: string): AgentsElsewhere | null {
  if (sessions.length === 0 || agentsFor(sessions, location).length > 0) return null;
  const clients = new Set(sessions.map((s) => s.client));
  const folders = [...new Set(sessions.map((s) => s.location))].sort();
  return {
    sentence: `${agentNames(sessions)} ${clients.size === 1 ? "takes" : "take"} notes only from ${listed(folders)}.`,
    inPanel: sessions.some((s) => s.panelSession !== undefined),
  };
}

/** Where the agents are, in a sentence: "Claude Code is waiting for notes in api". */
export function agentsSentence(sessions: readonly AgentSession[]): string {
  return sessions
    .map((s) => {
      const where = s.root.split(/[\\/]/).filter(Boolean).pop() ?? s.root;
      return s.state === "waiting"
        ? `${s.client} is waiting for notes in ${where}`
        : `${s.client} is working on notes in ${where}, and takes new ones next`;
    })
    .join("\n");
}
