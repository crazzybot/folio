// electron-builder's artifactBuildCompleted hook (docs/design/build-size.md):
// the macOS DMG is built uncompressed (UDRO), and converted here to LZMA
// (ULMO), which electron-builder's dmg.format doesn't offer. 121 MB becomes
// about 95. The hook runs before the artifact is published, so the release
// gets the converted file. Other artifacts pass through.
//
// The DMG is left out of the update info (dmg.writeUpdateInfo: false): the
// updater downloads the zip, and the DMG's hash would be the one before this.

import { execFileSync } from "node:child_process";
import { renameSync, rmSync, statSync } from "node:fs";

const mb = (file) => `${(statSync(file).size / 1024 / 1024).toFixed(1)} MB`;

export default async function compressDmg(event) {
  const file = event.file;
  if (typeof file !== "string" || !file.endsWith(".dmg")) return;
  const converted = `${file.slice(0, -".dmg".length)}.ulmo.dmg`;
  rmSync(converted, { force: true });
  const before = mb(file);
  execFileSync("hdiutil", ["convert", file, "-format", "ULMO", "-o", converted, "-quiet"], { stdio: "inherit" });
  renameSync(converted, file);
  console.log(`  • compressed DMG  file=${file} ${before} → ${mb(file)}`);
}
