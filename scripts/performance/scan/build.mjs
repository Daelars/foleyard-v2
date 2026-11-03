// Bundles the scan benchmark driver for Node with Bun (run through `bun` by
// run.mjs). Bun resolves the repository `tsconfig.json` path aliases, so `@/`
// imports resolve without tsx. The driver is written to benchmarks/scan/generated
// and executed with `node --expose-gc`.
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

const result = await Bun.build({
  entrypoints: [path.join(here, "driver.ts")],
  target: "node",
  format: "esm",
  outdir,
  naming: "[name].mjs",
  external,
  plugins: [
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
  ],
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

console.error(`bundled ${path.relative(root, result.outputs[0].path)}`);
