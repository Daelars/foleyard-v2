# Benchmark viewer

A small standalone Vite + React 19 + TypeScript page for the benchmarks in
`benchmarks/CONTRACT.md` and `benchmarks/v2/`. It compares median wall clock
(p50), p95, CPU, peak RSS and throughput across languages, then shows per-run
history and output-hash parity.

The original five tabs (`discover`, `metadata`, `peaks`, `ingest`, `browse`)
compare languages. The seven v2 tabs (`duration`, `rescan`, `clap batch`,
`watch`, `search`, `similar`, `collections`) compare a production baseline with
candidate arms, and show speedup, parity and a real-vs-mock badge per arm.

Generated results and fixtures are gitignored; the source and the vendored
dotlight build are tracked.

## Run

```sh
cd benchmarks/ui
pnpm install
pnpm dev
```

Open http://localhost:5188.

```sh
pnpm build      # tsc --noEmit && vite build
pnpm typecheck  # tsc --noEmit
pnpm shots      # starts Vite + headless Edge/Chrome, captures every tab
```

`pnpm shots` writes one full-page PNG per tab to
`%TEMP%\foleyard-bench-shots-v2\`, then stops both processes. It attaches to a
CDP page target, not the browser target.

`pnpm-workspace.yaml` keeps this directory its own workspace root; the home
directory has an unrelated pnpm workspace, and without the local file pnpm
would install against that one instead.

## Where the data comes from

- Real results: `benchmarks/results/**/*.json`, in the contract's shape.
  `benchmarks/results/<language>/<benchmark>.json` is the latest run; files
  under `benchmarks/results/history/` feed the sparklines.
- Mock results: `benchmarks/ui/mock/` (45 files: 5 benchmarks x 3 languages x
  3 snapshots, each snapshot with 3 measured runs). They exist only so the page
  renders before real benchmarks run.
- For each benchmark, if any real result exists, the viewer uses real results
  and ignores mock data for that benchmark. Otherwise it uses mock data. This
  keeps fabricated and measured numbers out of the same comparison. The header
  badge and the line under the masthead say which one is on screen.
- A selected language with no result is never hidden: it gets a `missing` row
  and a command to run under **Missing runs**.

Regenerate the mock set deterministically:

```sh
pnpm mock
```

## Missing results

The viewer prints the contract command with the conventional binary per language:

- node: `node benchmarks/bench-node/dist/cli.js`
- rust: `benchmarks/bench-rust/target/release/bench-rust`
- go: `benchmarks/bench-go/bench-go`

For example:

```sh
node benchmarks/bench-node/dist/cli.js peaks \
  --fixtures benchmarks/fixtures/peaks \
  --out benchmarks/results/node/peaks.json
```

Copy buttons copy the whole command. Any language without a known binary gets
`benchmarks/bench-<language>`.

## Layout

```
src/App.tsx        shell: header metadata, benchmark switch, language selection
src/sections.tsx   primary and relative comparison, runs/history, missing card
src/data.ts        result loading, normalising, real-vs-mock selection, parity
src/commands.ts    contract command builder
src/format.ts      ms, bytes, rates, UTC timestamps
src/bits.tsx       swatch, metric, meta and copy pieces
mock/              generated placeholder results
scripts/           deterministic mock generator
```

dotlight is committed under `vendor/dotlight` (its built `dist/lib` and
`dotlight/style.css`) and consumed as a `file:` dependency, so the viewer works
from a fresh checkout without the separate experiments directory. The Vite
config dedupes React so the linked package and the app share one copy.

## Data handling notes

- The contract's field names are used as-is. `outputHash` is compared across all
  results for the selected benchmark (not only the visible languages), so a
  deselected language can still make parity `match` or `mismatch`.
- A result with a non-null `error`, or a non-positive/missing median, is shown as
  `failed` and excluded from rankings, relative bars and history points. Its
  file still counts as present, so it is not listed as `missing`.
- v2 results may carry `role`, `baseline`, `speedup`, `parity`, `mock`,
  `unavailable` and `subject`. The candidate table reads them; the original
  five tabs ignore them. `parity` is pass/fail from `outputHash`; a missing
  hash or an unavailable arm is shown as `unavailable`, never as a pass.
- Rust currently writes `rssMib`; the loader accepts that as an alias for the
  contract's `rssMiB`.
- History is filtered to the same fixture file count as the latest run, so a
  development fixture (`--small`) never sits on the same line as a full one.
- Throughput (`files/s` or `rows/s`) is derived only for `discover`, `metadata`
  and `ingest`, where a per-item rate is meaningful.
