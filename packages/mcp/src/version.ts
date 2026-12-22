/** version.ts — The package's version, set by the build (build.mjs); "0.0.0-dev" from source. */

declare const FOLIO_MCP_VERSION: string;
export const VERSION = typeof FOLIO_MCP_VERSION === "string" ? FOLIO_MCP_VERSION : "0.0.0-dev";

// The server's API version, and comparing versions: in the core, with its client
export { API_VERSION, compareVersions } from "../../core/src/serverClient";
