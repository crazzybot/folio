/** A reply of the live demo's simulated agent, to a note on `passage`. */
export interface AgentReply {
  passage: string;
  replacement: string;
  text: string;
}

export function agentRound(round: {
  location: string;
  content: string;
  revision: string;
  replies: readonly AgentReply[];
  noted: readonly string[];
  findPassage: (text: string, passage: string) => { start: number; end: number } | null;
}): { revision: string; replies: AgentReply[] };

export function readAgentRounds(dir: string): { location: string; revision: string; replies: AgentReply[] }[];
