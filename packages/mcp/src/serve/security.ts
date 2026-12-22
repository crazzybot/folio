/**
 * security.ts — What the TCP listener checks before anything else
 * (docs/design/folio-server.md, Security). Any page in the user's browser can
 * reach a local web server, so:
 *
 * - `Host` must be `127.0.0.1:<port>` or `localhost:<port>`: a page on
 *   another name that resolves here (DNS rebinding) is refused;
 * - an `Origin`, when there is one, must be the server's own: no other site
 *   calls the API, and there are no CORS headers to let it. One exception:
 *   the desktop app's window, whose page is the app's own files
 *   (`app://bundle`), calls a workspace's API (`/api/w/<id>/`), with CORS
 *   answers for that origin only. No web page can send that Origin, and
 *   the token is still needed;
 * - the API's routes need the workspace's token, in a header: a page sends
 *   it, a cross-site request never carries it (it's in no cookie).
 *
 * The socket needs none of this: its file's permissions are the check.
 */

import { randomBytes, timingSafeEqual } from "node:crypto";

/** The header a page sends its workspace's token in. */
export const TOKEN_HEADER = "x-folio-token";

/** A new token: 256 random bits, URL-safe. */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Whether `host` (the Host header) names this server's TCP listener on `port`. */
export function hostAllowed(host: string | undefined, port: number): boolean {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

/** Whether an `Origin` header is absent or the page's own, as served from `host`. */
export function originAllowed(origin: string | undefined, host: string): boolean {
  return origin === undefined || origin === `http://${host}`;
}

/** The desktop app's page (desktop/src/main.ts, the `app://` scheme): the one other origin allowed. */
export const SHELL_ORIGIN = "app://bundle";

/** The routes the desktop app's page may call: a workspace's API, which needs its token. */
export function shellRoute(route: string): boolean {
  return /^\/api\/w\/[0-9a-f]{16}\//.test(route);
}

/** The CORS answer to the desktop app's page. */
export const SHELL_CORS: Record<string, string> = {
  "access-control-allow-origin": SHELL_ORIGIN,
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE",
  "access-control-allow-headers": `${TOKEN_HEADER}, content-type, x-folio-api`,
  "access-control-max-age": "600",
  vary: "Origin",
};

/** Compare a token sent with the one kept, in constant time. */
export function tokenMatches(sent: string | string[] | undefined, kept: string): boolean {
  if (typeof sent !== "string") return false;
  const a = Buffer.from(sent);
  const b = Buffer.from(kept);
  return a.length === b.length && timingSafeEqual(a, b);
}
