/**
 * refused.ts — What a tab shows when the Folio server doesn't know its
 * token: the workspace was closed (no tab on it for a while), or the server
 * restarted, which makes new tokens. A new link comes from `/folio:open`.
 */

export const REFUSED_TITLE = "This Folio tab has expired";
export const REFUSED_TEXT =
  "Folio closed this folder, or its server restarted. Run /folio:open in your coding agent to open it again in a new tab.";

export function showTabRefused(root: HTMLElement | null = document.getElementById("root")): void {
  if (root === null) return;
  const box = document.createElement("main");
  box.className = "tab-refused";
  const title = document.createElement("h1");
  title.textContent = REFUSED_TITLE;
  const text = document.createElement("p");
  text.textContent = REFUSED_TEXT;
  box.append(title, text);
  root.replaceChildren(box);
  document.title = "Folio";
}
