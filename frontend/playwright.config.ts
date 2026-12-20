import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests of the browser UI against the Folio server
 * (`folio-mcp serve --sample`, packages/mcp): e2e/server.setup.ts starts
 * one on a copy of the sample project, in a scratch data folder. Needs the
 * frontend's build and the MCP package's (`npm run build` in each, and
 * `npm run demo:bundle` in desktop/ for the sample). Locally they run in the
 * installed Google Chrome; in CI, in Playwright's Chromium.
 */
export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  globalSetup: "./e2e/server.setup.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  reporter: process.env["CI"] ? "github" : "list",
  use: {
    ...(process.env["CI"] ? {} : { channel: "chrome" }),
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
  },
});
