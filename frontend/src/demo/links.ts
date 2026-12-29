/**
 * links.ts — Whether this is the live demo (`vite build --mode demo`), and
 * where it links to: its agent is simulated (agent.ts), so its banner and the
 * Send dialog point to the docs on a real one.
 */

/** The live demo build, not the desktop app's frontend. */
export const IS_DEMO = import.meta.env.MODE === "demo";

/**
 * The guide's workspace (`demo/?guide`) rather than the sample repository:
 * a project that starts from one idea (demo/guide/). Each has its own bundle
 * and its own keys in localStorage. Not when the demo was built without one.
 */
export const HAS_GUIDE = IS_DEMO && __GUIDE_START__ !== "";
export const IS_GUIDE = HAS_GUIDE && new URLSearchParams(window.location.search).has("guide");

/** The guide's address from the sample repository, and the way back. */
export const GUIDE_LINK = "?guide";
export const SAMPLE_LINK = "./";

/** What the guide's keys in localStorage start with, instead of "folio.". */
export const GUIDE_KEYS = "folio.guide.";

// The site's own key in the same origin: not the demo's to clear
const SITE_KEYS = new Set(["folio.latestRelease"]);

/** Of the keys in localStorage, those Reset demo removes: the shown workspace's (`guide`: the guide's), not the other's. */
export function keysToReset(keys: readonly string[], guide: boolean): string[] {
  if (guide) return keys.filter((key) => key.startsWith(GUIDE_KEYS));
  return keys.filter((key) => key.startsWith("folio.") && !key.startsWith(GUIDE_KEYS) && !SITE_KEYS.has(key));
}

/** The user docs (docs-site/), published beside the demo (…/folio/demo/ → …/folio/docs/). */
export const DOCS = "../docs/";

/** The guide's section on a coding agent in a review loop. */
export const REVIEW_LOOP_DOCS = `${DOCS}guide/review-loop#review-in-a-loop`;
