/**
 * demo/guide.ts — The live demo's guide (`?guide`, docs/design/live-demo.md):
 * a visitor takes a small app from an idea to something that runs. The
 * project's stage (documents.ts) says which step they're at: each step ends
 * when its stage is there, however it got there.
 *
 * The agent is as simulated as in the sample repository (agent.ts). What it
 * writes is prepared; what it does follows from the visitor's own notes: the
 * option they picked, and the status they asked for.
 */

import { findPassage } from "../../../packages/core/src/sourceMap";
import type { Highlight } from "../types";
import { DEMO_AGENT, onPassage, UNANSWERED, wait, type Answer, type Work } from "./agent";
import type { DemoDocuments } from "./documents";
import type { AgentAnswer, DemoMarks } from "./marks";

export interface GuideStep {
  title: string;
  /** What to do and why, in Markdown. */
  text: string;
  /** The prompt its Run stands for; missing when the step is done in the document. */
  command?: string;
  /** The same step on the visitor's own project, in Markdown. */
  yours: string;
}

/** What the panel and the agent say (demo/guide/steps.json, checked by desktop/scripts/guide.mjs). */
export interface GuideScript {
  /** The spec, which every step is about. */
  docId: string;
  options: { label: string; cents: string; rule: string }[];
  /** The agent's note on the draft: which of the options? */
  decision: { passage: string; note: string };
  /** The passage the panel suggests a note on, and the answer to one. */
  suggested: { passage: string; reply: string };
  replies: Record<"chosen" | "skipped" | "words" | "accepted" | "undecided", string>;
  steps: GuideStep[];
  /** Said once the last step is done. */
  finished: string;
}

/** Where the guide is, for its panel. */
export interface GuideState {
  steps: GuideStep[];
  finished: string;
  /** The stage the project is at: the step to do is the one at this place in `steps`. */
  stage: number;
  /** The spec's id once it's written; null before. */
  docId: string | null;
  /** The agent is on the step's prompt. */
  running: boolean;
  /** The app's address, with the option chosen. */
  app: string;
}

// The stages, by what the project has at each (demo/guide/stages/)
const DRAFT = 1;
const REVIEWED = 2;
const PLANNED = 3;
const BUILT = 4;

export const WRITE_MS = 4_000;
export const TASK_MS = 2_000;

/** The option the visitor picked on the decision, if they did. */
function picked(decision: Highlight | undefined): number | undefined {
  return [...(decision?.replies ?? [])].reverse().find((reply) => reply.author.kind === "user")?.choice;
}

export class DemoGuide {
  /** Which run is on; one that isn't the latest any more stops. */
  private latest = 0;
  private running = false;

  constructor(
    private readonly script: GuideScript,
    private readonly documents: DemoDocuments,
    private readonly marks: DemoMarks,
    private readonly changed: () => void,
  ) {}

  state(): Omit<GuideState, "app"> & { cents: string } {
    const { steps, finished, docId, options } = this.script;
    const stage = this.documents.stagesApplied();
    return {
      steps,
      finished,
      stage,
      docId: stage >= DRAFT ? docId : null,
      running: this.running,
      cents: options[this.documents.choice() ?? 0]?.cents ?? "",
    };
  }

  /**
   * The plan is built. The status asked for was reached, and the spec has
   * moved on from it: the note is resolved, or it would ask for it again.
   */
  private built(): void {
    this.documents.advance(BUILT);
    this.marks.resolveNote(this.script.docId);
  }

  /** The draft, with the agent's decision on it. */
  private draft(): void {
    const { docId, decision, options } = this.script;
    if (!this.documents.advance(DRAFT)) return;
    this.marks.ask(
      docId,
      decision.passage,
      decision.note,
      options.map(({ label }) => label),
      DEMO_AGENT.client,
    );
  }

  /** The answer to the decision, on the text its option put there. */
  private decided(text: string, quote: string): AgentAnswer {
    const rule = this.script.options[this.documents.choice() ?? 0]?.rule;
    const gone = findPassage(this.documents.text(this.script.docId) ?? "", quote) === null;
    return { text, addressed: true, ...(gone && rule !== undefined ? { passage: rule } : {}) };
  }

  /** What the agent does with a round of notes: the choice is recorded, and an accepted spec gets its plan. */
  readonly work: Work = ({ docId, highlights, documentNote }) => {
    const { suggested, replies } = this.script;
    if (docId !== this.script.docId) {
      return [...highlights.map((h) => h.id), ...(documentNote === null ? [] : [null])].map((highlightId) => ({ highlightId, ...UNANSWERED }));
    }
    const source = this.documents.text(docId) ?? "";
    const answers = highlights.map((highlight): Answer => {
      const answer = (): AgentAnswer => {
        if (highlight.kind === "decision") {
          const choice = picked(highlight);
          // The options again: only the agent's latest message offers them
          if (choice === undefined && this.documents.stagesApplied() < REVIEWED) {
            return { text: replies.words, addressed: false, options: this.script.options.map(({ label }) => label) };
          }
          if (choice === undefined || !this.documents.advance(REVIEWED, choice)) return UNANSWERED;
          return this.decided(replies.chosen, highlight.quote.exact);
        }
        return onPassage(highlight, source, [suggested]) === undefined ? UNANSWERED : { text: suggested.reply, addressed: true };
      };
      return { highlightId: highlight.id, ...answer() };
    });
    if (documentNote !== null) {
      const accepts = documentNote.requestedStatus === "accepted" && this.documents.stagesApplied() < PLANNED;
      const open = this.documents.stagesApplied() < REVIEWED;
      if (accepts && !open) this.documents.advance(PLANNED);
      answers.push({
        highlightId: null,
        ...(!accepts ? UNANSWERED : open ? { text: replies.undecided, addressed: false } : { text: replies.accepted, addressed: true }),
      });
    }
    return answers;
  };

  /** Run the step's prompt: write the draft, or build the plan a task at a time. */
  async run(): Promise<void> {
    const stage = this.documents.stagesApplied();
    if (this.running || (stage !== DRAFT - 1 && stage !== BUILT - 1)) return;
    const run = ++this.latest;
    this.running = true;
    this.changed();
    if (stage === DRAFT - 1) {
      await wait(WRITE_MS);
      if (run !== this.latest) return;
      this.draft();
    } else {
      for (let open = Infinity; open > 0; ) {
        await wait(TASK_MS);
        if (run !== this.latest) return;
        open = this.documents.tick();
        if (open > 0) this.changed();
      }
      this.built();
    }
    this.running = false;
    this.changed();
  }

  /** Go straight to what the step ends with; a decision not made takes the first option. */
  async skip(): Promise<void> {
    this.stop();
    const { docId, replies } = this.script;
    const stage = this.documents.stagesApplied();
    if (stage === DRAFT - 1) this.draft();
    else if (stage === REVIEWED - 1) {
      const decision = this.marks.decision(docId);
      const choice = picked(decision);
      this.documents.advance(REVIEWED, choice ?? 0);
      if (decision !== undefined) {
        this.marks.answer(docId, decision.id, DEMO_AGENT.client, this.decided(choice === undefined ? replies.skipped : replies.chosen, decision.quote.exact));
      }
    } else if (stage === PLANNED - 1) this.documents.advance(PLANNED);
    else if (stage === BUILT - 1) this.built();
    this.changed();
  }

  /** Leave what's running where it is: its tasks are open again. */
  stop(): void {
    this.latest++;
    this.running = false;
    this.documents.untick();
  }
}
