/**
 * useAgents.ts — The agents in a review loop on the workspace, kept up to
 * date: from the desktop app or the Folio server, or the live demo's
 * simulated one (demo/agent.ts).
 */

import { useEffect, useState } from "react";
import { fetchDemoAgent } from "./api";
import type { AgentSession } from "./types";

/** The agents in a loop now. */
export function useAgents(): readonly AgentSession[] {
  const [sessions, setSessions] = useState<readonly AgentSession[]>([]);
  useEffect(() => {
    const api = window.markdownApi;
    let live = true;
    if (!api) {
      fetchDemoAgent().then(
        (agent) => {
          if (live && agent !== null) setSessions([agent]);
        },
        () => {},
      );
      return () => {
        live = false;
      };
    }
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
