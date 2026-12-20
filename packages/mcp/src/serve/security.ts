/**
 * security.ts — What the TCP listener checks before anything else
 * (docs/design/folio-server.md, Security). Any page in the user's browser can
 * reach a local web server, so:
 *
 * - `Host` must be `127.0.0.1:<port>` or `localhost:<port>`: a page on
 *   another name that resolves here (DNS rebinding) is refused;
 * - an `Origin`, when there is one, must be the server's own: no other site
 *   calls the API, and there are no CORS headers to let it;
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

/** Compare a token sent with the one kept, in constant time. */
export function tokenMatches(sent: string | string[] | undefined, kept: string): boolean {
  if (typeof sent !== "string") return false;
  const a = Buffer.from(sent);
  const b = Buffer.from(kept);
  return a.length === b.length && timingSafeEqual(a, b);
}
