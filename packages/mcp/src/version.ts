/** version.ts — The package's version, set by the build (build.mjs); "0.0.0-dev" from source. */

declare const FOLIO_MCP_VERSION: string;
export const VERSION = typeof FOLIO_MCP_VERSION === "string" ? FOLIO_MCP_VERSION : "0.0.0-dev";

/**
 * The Folio server's API version: raised when a client needs a route or a
 * field an older server doesn't have. A server older than its client
 * serves it while its apiVersion is enough (docs/design/folio-server.md,
 * Versions).
 */
// 2: agents' sessions (serve/sessions.ts)
export const API_VERSION = 2;

/** -1, 0 or 1 as version `a` is older than, the same as or newer than `b` ("0.12.0", "0.0.0-dev"). */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.split("-")[0]?.split(".").map((n) => Number.parseInt(n, 10) || 0) ?? [];
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return Math.sign(d);
  }
  return 0;
}
