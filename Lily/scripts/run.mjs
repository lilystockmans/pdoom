// One command for the daily job: fetch news, then classify it.
// Run: node Lily/scripts/run.mjs
// The schedule (phase 5) runs exactly this file.

import { spawnSync } from "node:child_process";
import path from "node:path";

// Classify always runs, even if fetch fails: the queue may still hold articles.
const here = import.meta.dirname;
let failed = [];
for (const step of ["fetch.mjs", "classify.mjs"]) {
  console.log(`\n=== ${step} ===`);
  const r = spawnSync(process.execPath, [path.join(here, step)], { stdio: "inherit" });
  if (r.status !== 0) failed.push(step);
}
if (failed.length) {
  console.error(`\nDaily run finished with problems in: ${failed.join(", ")}`);
  process.exit(1);
}
console.log("\nDaily run finished.");
