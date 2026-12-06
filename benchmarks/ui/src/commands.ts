import { BENCHMARK_BY_ID, type BenchmarkId } from './data';

/**
 * The contract's command shape, with the conventional binary path for the
 * implementations the contract lays out. Unknown languages fall back to
 * `benchmarks/bench-<language>`.
 */
const BINARIES: Record<string, string> = {
  node: 'node benchmarks/bench-node/dist/cli.js',
  rust: 'benchmarks/bench-rust/target/release/bench-rust',
  go: 'benchmarks/bench-go/bench-go',
};

export function contractCommand(language: string, benchmark: BenchmarkId): string {
  const binary = BINARIES[language] ?? `benchmarks/bench-${language}`;
  const fixture = BENCHMARK_BY_ID[benchmark].fixture;
  return `${binary} ${benchmark} --fixtures ${fixture} --out benchmarks/results/${language}/${benchmark}.json`;
}
