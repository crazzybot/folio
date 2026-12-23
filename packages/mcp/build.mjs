// Bundles the server, the core and the MCP SDK into one file, dist/folio-mcp.mjs,
// so `npx @crazzybot/folio-mcp` installs no dependencies. The bundled
// packages' licenses go beside it, in dist/THIRD_PARTY_LICENSES.txt.
//
// The Folio server (`folio-mcp serve`) serves the UI from dist/ui, the
// frontend's build, and opens the sample from dist/sample: copied here when
// they're built (`npm run build` in frontend/, `npm run demo:bundle` in
// desktop/). prepublishOnly builds them; a build without them serves no UI.
import { build } from "esbuild";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const { version } = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8"));

const { metafile } = await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/folio-mcp.mjs",
  bundle: true,
  platform: "node",
  target: "node20.19",
  format: "esm",
  define: { FOLIO_MCP_VERSION: JSON.stringify(version) },
  // A CommonJS dependency's require() needs one in an ES module
  banner: { js: "#!/usr/bin/env node\nimport { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  legalComments: "none",
  metafile: true,
  logLevel: "info",
});

// Each bundled package once: node_modules/<name> or node_modules/@scope/<name>
const packages = new Set();
for (const input of Object.keys(metafile.inputs)) {
  const match = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input);
  if (match) packages.add(match[1]);
}
const notices = [...packages].sort().map((name) => {
  const folder = path.join("node_modules", name);
  const { version: v, license } = JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8"));
  const file = readdirSync(folder).find((f) => /^licen[cs]e/i.test(f));
  if (file === undefined || !existsSync(path.join(folder, file))) throw new Error(`No license file in ${folder}`);
  return `${name} ${v} (${license})\n\n${readFileSync(path.join(folder, file), "utf8").trim()}\n`;
});
// The desktop app ships dist/ and reads its copy's version from here (desktop/src/server.ts)
writeFileSync("dist/version.json", `${JSON.stringify({ version })}\n`);
writeFileSync("dist/THIRD_PARTY_LICENSES.txt", notices.join(`\n${"-".repeat(72)}\n\n`));
console.log(`  dist/THIRD_PARTY_LICENSES.txt  ${packages.size} packages: ${[...packages].sort().join(", ")}`);

// The UI: the frontend's build without source maps or the desktop's agent panel
const ui = "../../frontend/dist";
rmSync("dist/ui", { recursive: true, force: true });
if (existsSync(path.join(ui, "index.html"))) {
  cpSync(ui, "dist/ui", { recursive: true, filter: (src) => !src.endsWith(".map") && path.basename(src) !== "agent.html" });
} else {
  console.warn("  No frontend build in frontend/dist: the Folio server will have no UI. Run `npm run build` in frontend/.");
}

// The sample: the live demo's repository, its bundle (seed marks, versions read) and the sample's README
const demo = "../../demo";
rmSync("dist/sample", { recursive: true, force: true });
if (existsSync(path.join(demo, "build", "bundle.json"))) {
  cpSync(path.join(demo, "relay"), "dist/sample/relay", { recursive: true });
  cpSync(path.join(demo, "build", "bundle.json"), "dist/sample/bundle.json");
  cpSync(path.join(demo, "sample", "README.md"), "dist/sample/README.md");
} else {
  console.warn("  No demo bundle in demo/build: `serve --sample` won't work. Run `npm run demo:bundle` in desktop/.");
}

/** The bytes of everything under `dir`. */
function sizeOf(dir) {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir, { recursive: true }).reduce((sum, f) => {
    const stat = statSync(path.join(dir, f));
    return sum + (stat.isFile() ? stat.size : 0);
  }, 0);
}
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
console.log(`  dist: ${mb(sizeOf("dist"))} unpacked (ui ${mb(sizeOf("dist/ui"))}, sample ${mb(sizeOf("dist/sample"))})`);
