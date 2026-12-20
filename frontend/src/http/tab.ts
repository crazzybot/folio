/**
 * tab.ts — Folio in a browser tab, served by the Folio server
 * (docs/design/folio-server.md): which workspace the tab is on, and its
 * token.
 *
 * The tab's link is `/w/<id>#token=…`. The token is taken from the fragment
 * (which never reaches a server), kept in sessionStorage for reloads, and
 * removed from the address bar. It's sent in a header on every call, never
 * in a cookie, so a request from another site never carries it.
 */

/** The workspace a tab is on. */
export interface TabWorkspace {
  id: string;
  token: string;
  /** The router's base: `/w/<id>`. */
  base: string;
}

const PATH = /^\/w\/([0-9a-f]{16})(?:\/|$)/;
const tokenKey = (id: string) => `folio.token.${id}`;

/** The tab's workspace, from its URL and sessionStorage; null when the page isn't a workspace's. */
export function tabWorkspace(location: Pick<Location, "pathname" | "hash">, storage: Pick<Storage, "getItem" | "setItem">): TabWorkspace | null {
  const id = PATH.exec(location.pathname)?.[1];
  if (id === undefined) return null;
  const fromLink = /(?:^#|&)token=([\w-]+)/.exec(location.hash)?.[1];
  if (fromLink !== undefined) {
    try {
      storage.setItem(tokenKey(id), fromLink);
    } catch {
      // Not kept: a reload asks for the link again
    }
  }
  let token: string | null = fromLink ?? null;
  if (token === null) {
    try {
      token = storage.getItem(tokenKey(id));
    } catch {
      token = null;
    }
  }
  return token === null ? null : { id, token, base: `/w/${id}` };
}

/** The tab's workspace, read once; the token is taken out of the address bar. */
export const tab: TabWorkspace | null =
  import.meta.env.MODE === "demo" || typeof window === "undefined" || window.location.protocol !== "http:"
    ? null
    : (() => {
        const found = tabWorkspace(window.location, window.sessionStorage);
        if (found !== null && window.location.hash.includes("token=")) {
          window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
        }
        return found;
      })();
