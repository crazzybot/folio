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
import { DEMO_AGENT, onPassage, runAgent, UNANSWERED, wait, type Answer, type Work } from "./agent";
import type { DemoDocuments } from "./documents";
import type { AgentAnswer, DemoMarks } from "./marks";

export interface GuideStep {
  title: string;
  /** What to do and why, in Markdown. */
  text: string;
  /** The prompt its Run stands for; missing when the step is done in the document. */
  command?: string;
  /** The same request in plain language, as sent from Messages. */
  message?: string;
  /** What to type on the visitor's own project, to copy. */
  commands?: string[];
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
  /** The note the visitor sends once the app is built; one of their own with `word` in it counts too. */
  change: { passage: string; note: string; word: string; reply: string };
  replies: Record<"chosen" | "skipped" | "words" | "accepted" | "undecided" | "built", string>;
  steps: GuideStep[];
}

/** The step's request sent from Messages, and how the agent is getting on with it. */
export interface GuideMessage {
  text: string;
  at: string;
  /** What the agent is doing now, or its answer once it's done. */
  progress: string;
  answer: { text: string; at: string } | null;
}

/** Where the guide is, for its panel. */
export interface GuideState {
  steps: GuideStep[];
  /** The stage the project is at (stepAt). */
  stage: number;
  /** The change's note, for its step. */
  note: string;
  /** The spec's id once it's written; null before. */
  docId: string | null;
  /** The agent is on the step's prompt. */
  running: boolean;
  /** Sent from Messages instead of run as a command; null when it wasn't, and after a reload. */
  message: GuideMessage | null;
  /** The app's address, with the option chosen. */
  app: string;
}

// The stages, by what the project has at each (demo/guide/stages/)
const DRAFT = 1;
const REVIEWED = 2;
const PLANNED = 3;
const BUILT = 4;
const CHANGED = 5;

// The steps that aren't a stage of their own, by their place in the list
export const RUN_STEP = 4;
export const CHANGE_STEP = 5;
export const PROJECT_STEP = 6;

/** The step to do at a stage; `ran`: the app was opened, which changes no document. */
export function stepAt(stage: number, ran: boolean): number {
  if (stage < BUILT) return stage;
  if (stage >= CHANGED) return PROJECT_STEP;
  return ran ? CHANGE_STEP : RUN_STEP;
}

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
  private message: GuideMessage | null = null;

  constructor(
    private readonly script: GuideScript,
    private readonly documents: DemoDocuments,
    private readonly marks: DemoMarks,
    private readonly changed: () => void,
  ) {}

  state(): Omit<GuideState, "app"> & { cents: string; tip: boolean } {
    const { steps, change, docId, options } = this.script;
    const stage = this.documents.stagesApplied();
    return {
      steps,
      stage,
      note: change.note,
      docId: stage >= DRAFT ? docId : null,
      running: this.running,
      message: this.message,
      cents: options[this.documents.choice() ?? 0]?.cents ?? "",
      tip: stage >= CHANGED,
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
    const { suggested, change, replies } = this.script;
    if (docId !== this.script.docId) {
      return [...highlights.map((h) => h.id), ...(documentNote === null ? [] : [null])].map((highlightId) => ({ highlightId, ...UNANSWERED }));
    }
    const source = this.documents.text(docId) ?? "";
    // What the note says, as the change can be asked for anywhere; once made, the answer stays true
    const changes = (text: string | null) => {
      if (text === null || !text.toLowerCase().split(/\W+/).includes(change.word) || this.documents.stagesApplied() < BUILT) return false;
      this.documents.advance(CHANGED);
      return true;
    };
    const answers = highlights.map((highlight): Answer => {
      const answer = (): AgentAnswer => {
        if (highlight.kind === undefined && changes(highlight.note)) return { text: change.reply, addressed: true };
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
      const changed = changes(documentNote.text);
      const accepts = documentNote.requestedStatus === "accepted" && this.documents.stagesApplied() < PLANNED;
      const open = this.documents.stagesApplied() < REVIEWED;
      if (accepts && !open) this.documents.advance(PLANNED);
      answers.push({
        highlightId: null,
        ...(changed ? { text: change.reply, addressed: true } : !accepts ? UNANSWERED : open ? { text: replies.undecided, addressed: false } : { text: replies.accepted, addressed: true }),
      });
    }
    return answers;
  };

  /** Put the change's note on the spec, as the visitor would, and send it. */
  private async sendChange(): Promise<void> {
    const { docId, change } = this.script;
    const { id } = this.marks.addHighlight(docId, {
      quote: { exact: change.passage, prefix: "", suffix: "" },
      position: { start: 0, end: change.passage.length },
      color: "yellow",
      note: change.note,
    });
    const { roundId } = this.marks.send([{ docId, highlightIds: [id], documentNote: false }], true, DEMO_AGENT.client);
    this.changed();
    await runAgent(roundId, this.work, this.marks, this.changed);
  }

  /**
   * Run the step's prompt: write the draft, build the plan a task at a time,
   * or send the change's note. `fromMessages`: the build was asked for in
   * plain language, and is answered there.
   */
  async run(fromMessages = false): Promise<void> {
    const stage = this.documents.stagesApplied();
    if (this.running || (stage !== DRAFT - 1 && stage !== BUILT - 1 && stage !== CHANGED - 1)) return;
    const run = ++this.latest;
    this.running = true;
    const text = this.script.steps[stage]?.message;
    this.message = fromMessages && stage === BUILT - 1 && text !== undefined ? { text, at: new Date().toISOString(), progress: "Reading the plan", answer: null } : null;
    this.changed();
    if (stage === DRAFT - 1) {
      await wait(WRITE_MS);
      if (run !== this.latest) return;
      this.draft();
    } else if (stage === CHANGED - 1) {
      await this.sendChange();
      if (run !== this.latest) return;
    } else {
      for (let done = 1; ; done++) {
        await wait(TASK_MS);
        if (run !== this.latest) return;
        const open = this.documents.tick();
        if (open === 0) break;
        if (this.message !== null) this.message = { ...this.message, progress: `Working on task ${done + 1} of ${done + open}` };
        this.changed();
      }
      this.built();
      if (this.message !== null) this.message = { ...this.message, answer: { text: this.script.replies.built, at: new Date().toISOString() } };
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
    else if (stage === CHANGED - 1) this.documents.advance(CHANGED);
    this.changed();
  }

  /** Leave what's running where it is: its tasks are open again. */
  stop(): void {
    this.latest++;
    this.running = false;
    this.message = null;
    this.documents.untick();
  }
}
