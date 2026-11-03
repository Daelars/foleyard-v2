// Bundles the scan benchmark for Node with Bun (run through `bun` by run.mjs).
// Bun resolves the repository `tsconfig.json` path aliases, so `@/` imports
// resolve without tsx. Two entries are built into benchmarks/scan/generated:
//
//   driver.mjs           the scenario driver, executed with `node --expose-gc`
//   metadata-worker.mjs  the scan metadata worker (src/lib/metadata-worker.ts)
//
// The worker entry exists because the driver runs the pool outside Next: there
// is no Turbopack step to turn `new Worker("src/lib/metadata-worker.ts")` into
// an emitted chunk, and Node cannot load that TypeScript module from source
// (extensionless relative imports). run.mjs passes this bundle to the driver
// through FOLEYARD_METADATA_WORKER_PATH, so `bench:scan` measures the same
// worker-thread pool that production runs instead of its in-process fallback.
import path from "node:path";

const here = import.meta.dir;
const root = path.resolve(here, "../../..");
const outdir = path.join(root, "benchmarks", "scan", "generated");

// Native and heavy runtime dependencies stay outside the bundle and load from
// node_modules at run time, exactly as the app server does.
const external = [
  "better-sqlite3",
  "drizzle-orm",
  "music-metadata",
  "uuid",
  "ffmpeg-static",
];

/** Bundler settings shared by both entries: same target, format and externals. */
function bundle(entrypoint, plugins = []) {
  return Bun.build({
    entrypoints: [entrypoint],
    target: "node",
    format: "esm",
    outdir,
    naming: "[name].mjs",
    external,
    plugins,
  });
}

const driver = await bundle(path.join(here, "driver.ts"), [
  {
    // Rewrite `@/lib/db` to the timed re-export (see db-instrumented.ts).
    // The wrapper imports the real module through a relative path, so the
    // rewrite cannot loop.
    name: "scan-bench-db-timers",
    setup(build) {
      build.onResolve({ filter: /^@\/lib\/db$/ }, (args) => {
        if (args.importer.endsWith("db-instrumented.ts")) return undefined;
        return { path: path.join(here, "db-instrumented.ts") };
      });
    },
  },
]);

// Same settings, no plugins: the worker entry must stay free of benchmark
// instrumentation so its CPU is the product's.
const worker = await bundle(path.join(root, "src", "lib", "metadata-worker.ts"));

for (const result of [driver, worker]) {
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  for (const output of result.outputs) {
    console.error(`bundled ${path.relative(root, output.path)}`);
  }
}
