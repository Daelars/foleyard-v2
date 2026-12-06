/**
 * Run every v2 benchmark sequentially. Sequential is deliberate: the survey
 * ran four delegates in parallel and its absolute wall times were inflated.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

import { numberFlag, parseArgs, stringFlag } from "./lib/harness";
import { repoRoot } from "./lib/production";

const BENCHMARKS = [
  "duration-fallback",
  "rescan-100k",
  "audio-ai-batch",
  "watch-incremental",
  "search-typeahead",
  "find-similar",
  "collection-counts",
] as const;

const args = parseArgs();
const runs = numberFlag(args, "runs", 5);
const out = stringFlag(args, "out", path.join(repoRoot(), "benchmarks", "results"));
const only = stringFlag(args, "only", "");
const selected = only
  ? new Set(only.split(",").map((item) => item.trim()).filter(Boolean))
  : null;

const tsxCli = path.join(repoRoot(), "node_modules", "tsx", "dist", "cli.mjs");
const failures: string[] = [];

for (const benchmark of BENCHMARKS) {
  if (selected && !selected.has(benchmark)) continue;
  const script = path.join(repoRoot(), "benchmarks", "v2", benchmark, "run.ts");
  if (!existsSync(script)) {
    console.warn(`\n=== ${benchmark} === skipped: ${path.relative(repoRoot(), script)} not present`);
    continue;
  }
  console.log(`\n=== ${benchmark} ===`);
  const result = spawnSync(
    process.execPath,
    [tsxCli, script, "--runs", String(runs), "--out", out],
    { stdio: "inherit", env: { ...process.env, FORCE_COLOR: "0" }, windowsHide: true },
  );
  if (result.error) {
    console.error(`${benchmark}: ${result.error.message}`);
    failures.push(benchmark);
  } else if (result.status !== 0) {
    console.error(`${benchmark}: exited ${result.status}`);
    failures.push(benchmark);
  }
}

if (failures.length > 0) {
  console.error(`\nFailed: ${failures.join(", ")}`);
  process.exitCode = 1;
} else {
  console.log(`\nAll benchmarks completed. Results in ${out}`);
}
