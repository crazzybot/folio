/**
 * links.ts — Whether this is the live demo (`vite build --mode demo`), and
 * where it links to: its agent is simulated (agent.ts), so its banner and the
 * Send dialog point to the docs on a real one.
 */

/** The live demo build, not the desktop app's frontend. */
export const IS_DEMO = import.meta.env.MODE === "demo";

/** The user docs (docs-site/), published beside the demo (…/folio/demo/ → …/folio/docs/). */
export const DOCS = "../docs/";

/** The guide's section on a coding agent in a review loop. */
export const REVIEW_LOOP_DOCS = `${DOCS}guide/review-loop#review-in-a-loop`;
