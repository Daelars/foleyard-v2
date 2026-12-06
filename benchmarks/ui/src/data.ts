import type { ColorValue } from 'dotlight';

export const LANGUAGE_BENCHMARK_IDS = ['discover', 'metadata', 'peaks', 'ingest', 'browse'] as const;
export const CANDIDATE_BENCHMARK_IDS = [
  'duration-fallback',
  'rescan-100k',
  'audio-ai-batch',
  'watch-incremental',
  'search-typeahead',
  'find-similar',
  'collection-counts',
] as const;

export const BENCHMARK_IDS = [...LANGUAGE_BENCHMARK_IDS, ...CANDIDATE_BENCHMARK_IDS] as const;
export type BenchmarkId = (typeof BENCHMARK_IDS)[number];
export type BenchmarkKind = 'language' | 'candidate';

export interface BenchmarkDef {
  id: BenchmarkId;
  /** Fixture directory from the contract, used by the command hint. */
  fixture: string;
  /** Fixture size used when no result file describes it. */
  files: number;
  unit: 'files' | 'WAVs' | 'rows' | 'clips' | 'vectors';
  /** Throughput unit, only where a per-item rate is meaningful. */
  rate?: 'files/s' | 'rows/s' | 'clips/min';
  /** Language comparisons keep the original five-tab behaviour. */
  kind: BenchmarkKind;
  /** Expected arms for a candidate tab, shown as missing until a run lands. */
  arms?: readonly string[];
  /** One line explaining what the tab compares. */
  description?: string;
}

export const BENCHMARKS: readonly BenchmarkDef[] = [
  { id: 'discover', fixture: 'benchmarks/fixtures/discover', files: 100_000, unit: 'files', rate: 'files/s', kind: 'language' },
  { id: 'metadata', fixture: 'benchmarks/fixtures/metadata', files: 10_000, unit: 'files', rate: 'files/s', kind: 'language' },
  { id: 'peaks', fixture: 'benchmarks/fixtures/peaks', files: 3, unit: 'WAVs', kind: 'language' },
  { id: 'ingest', fixture: 'benchmarks/fixtures/db', files: 100_000, unit: 'rows', rate: 'rows/s', kind: 'language' },
  { id: 'browse', fixture: 'benchmarks/fixtures/db', files: 100_000, unit: 'rows', kind: 'language' },
  {
    id: 'duration-fallback',
    fixture: 'benchmarks/v2/fixtures/duration-fallback',
    files: 6,
    unit: 'files',
    kind: 'candidate',
    arms: ['baseline', 'optimized-scan', 'ffprobe'],
    description: 'Header-less duration extraction: full parse vs exact frame/atom scans.',
  },
  {
    id: 'rescan-100k',
    fixture: 'benchmarks/v2/fixtures/rescan-100k',
    files: 100_000,
    unit: 'files',
    rate: 'files/s',
    kind: 'candidate',
    arms: ['production', 'node-narrow', 'native-walk'],
    description: 'Unchanged 100k rescan: production reconcile vs narrow SQL and native enumeration.',
  },
  {
    id: 'audio-ai-batch',
    fixture: 'benchmarks/v2/fixtures/audio-ai-batch',
    files: 20,
    unit: 'clips',
    rate: 'clips/min',
    kind: 'candidate',
    arms: ['serial', 'batched', 'workers-8', 'native-ort'],
    description: 'CLAP tagging throughput: serial transformers.js vs batching, workers, native ORT.',
  },
  {
    id: 'watch-incremental',
    fixture: 'benchmarks/v2/fixtures/watch-incremental',
    files: 100_000,
    unit: 'files',
    kind: 'candidate',
    arms: ['full-rescan', 'incremental-watch'],
    description: 'One add/modify/delete: full rescan per change vs watcher-driven incremental updates.',
  },
  {
    id: 'search-typeahead',
    fixture: 'benchmarks/v2/fixtures/search-typeahead',
    files: 100_000,
    unit: 'rows',
    kind: 'candidate',
    arms: ['production-fts', 'prefix-index', 'hybrid'],
    description: 'Search-as-you-type: FTS page vs ordered prefix range.',
  },
  {
    id: 'find-similar',
    fixture: 'benchmarks/v2/fixtures/find-similar',
    files: 20_000,
    unit: 'vectors',
    kind: 'candidate',
    arms: ['baseline', 'cached-matrix', 'int8'],
    description: 'findSimilar top-k: repeated blob reads vs a cached Float32 matrix.',
  },
  {
    id: 'collection-counts',
    fixture: 'benchmarks/v2/fixtures/collection-counts',
    files: 100_000,
    unit: 'rows',
    kind: 'candidate',
    arms: ['production-join', 'covering-index', 'maintained-counter'],
    description: 'Collection sidebar counts: production join vs covering indexes vs a counter.',
  },
];

export const BENCHMARK_BY_ID = Object.fromEntries(BENCHMARKS.map((b) => [b.id, b])) as Record<
  BenchmarkId,
  BenchmarkDef
>;

export const KNOWN_LANGUAGES = ['node', 'rust', 'go'] as const;

const LANGUAGE_COLORS: Record<string, ColorValue> = {
  node: 'blue',
  rust: 'orange',
  go: 'teal',
  python: 'violet',
  bun: 'pink',
};

const EXTRA_COLORS: readonly ColorValue[] = ['violet', 'pink', 'teal', 'blue', 'orange'];

export function languageColor(language: string): ColorValue {
  const known = LANGUAGE_COLORS[language];
  if (known) return known;
  let hash = 0;
  for (let i = 0; i < language.length; i += 1) hash = (hash * 31 + language.charCodeAt(i)) >>> 0;
  return EXTRA_COLORS[hash % EXTRA_COLORS.length]!;
}

export function compareLanguages(a: string, b: string): number {
  const ai = KNOWN_LANGUAGES.indexOf(a as (typeof KNOWN_LANGUAGES)[number]);
  const bi = KNOWN_LANGUAGES.indexOf(b as (typeof KNOWN_LANGUAGES)[number]);
  if (ai !== -1 || bi !== -1) {
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  }
  return a.localeCompare(b);
}

// ── contract shape ───────────────────────────────────────────────────

export interface RunSample {
  ms: number;
  cpuMs?: number;
  rssMiB?: number;
}

export interface FixtureInfo {
  path?: string;
  files?: number;
  bytes?: number;
}

export interface MachineInfo {
  os?: string;
  arch?: string;
  cpu?: string;
  runtime?: string;
}

export type DataSource = 'real' | 'mock';
export type ArmRole = 'baseline' | 'candidate' | 'unavailable';
export type ArmParity = 'pass' | 'fail' | 'unavailable';

export interface Snapshot {
  benchmark: BenchmarkId;
  language: string;
  implementation: string;
  runAt: string;
  runAtMs: number;
  machine: MachineInfo;
  fixture: FixtureInfo;
  warmup: number;
  runs: RunSample[];
  medianMs: number | null;
  p95Ms: number | null;
  outputHash: string | null;
  checksum: string | null;
  notes: string[];
  error: string | null;
  source: DataSource;
  file: string;
  /** v2 optional fields; absent on the original five benchmarks. */
  role: ArmRole | null;
  baseline: string | null;
  speedup: number | null;
  armParity: ArmParity | null;
  mock: boolean;
  unavailable: string | null;
  subject: string | null;
}

export interface Combo {
  latest: Snapshot;
  /** Snapshots for the same fixture, oldest first. Includes the latest. */
  snapshots: Snapshot[];
}

export interface BenchmarkView {
  benchmark: BenchmarkId;
  source: DataSource;
  combos: Map<string, Combo>;
}

// ── normalising what the benchmark CLI writes ───────────────────────

type Rec = Record<string, unknown>;

const isRecord = (value: unknown): value is Rec =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value : undefined;

function normalizeRuns(value: unknown): RunSample[] {
  if (!Array.isArray(value)) return [];
  const runs: RunSample[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const ms = num(item.ms);
    if (ms === null) continue;
    runs.push({
      ms,
      cpuMs: num(item.cpuMs) ?? undefined,
      // The contract says rssMiB; one implementation writes rssMib.
      rssMiB: num(item.rssMiB) ?? num(item.rssMib) ?? undefined,
    });
  }
  return runs;
}

function normalizeFixture(value: unknown): FixtureInfo {
  if (!isRecord(value)) return {};
  return {
    path: str(value.path),
    files: num(value.files) ?? undefined,
    bytes: num(value.bytes) ?? undefined,
  };
}

function normalizeMachine(value: unknown): MachineInfo {
  if (!isRecord(value)) return {};
  return {
    os: str(value.os),
    arch: str(value.arch),
    cpu: str(value.cpu),
    runtime: str(value.runtime),
  };
}

function errorText(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() || null;
  if (isRecord(value)) {
    const message = str(value.message);
    if (message) return message;
  }
  return null;
}

function medianOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function p95Of(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)]!;
}

function asSnapshot(raw: unknown, file: string, source: DataSource): Snapshot | null {
  if (!isRecord(raw)) return null;
  const benchmark = str(raw.benchmark);
  if (!benchmark || !BENCHMARK_IDS.includes(benchmark as BenchmarkId)) return null;
  const language = str(raw.language)?.trim().toLowerCase();
  if (!language) return null;

  const runs = normalizeRuns(raw.runs);
  const medianMs = num(raw.medianMs) ?? medianOf(runs.map((run) => run.ms));
  const error = errorText(raw.error);
  if (medianMs === null && error === null) return null;

  const runAt = str(raw.runAt) ?? '';
  const parsed = Date.parse(runAt);

  return {
    benchmark: benchmark as BenchmarkId,
    language,
    implementation: str(raw.implementation) ?? '',
    runAt,
    runAtMs: Number.isFinite(parsed) ? parsed : 0,
    machine: normalizeMachine(raw.machine),
    fixture: normalizeFixture(raw.fixture),
    warmup: num(raw.warmup) ?? 0,
    runs,
    medianMs,
    p95Ms: num(raw.p95Ms) ?? p95Of(runs.map((run) => run.ms)),
    outputHash: str(raw.outputHash) ?? null,
    checksum: str(raw.checksum) ?? null,
    notes: Array.isArray(raw.notes) ? raw.notes.filter((note): note is string => typeof note === 'string') : [],
    error,
    source,
    file,
    role:
      raw.role === 'baseline' || raw.role === 'candidate' || raw.role === 'unavailable'
        ? raw.role
        : null,
    baseline: str(raw.baseline) ?? null,
    speedup: num(raw.speedup),
    armParity:
      raw.parity === 'pass' || raw.parity === 'fail' || raw.parity === 'unavailable'
        ? raw.parity
        : null,
    mock: raw.mock === true,
    unavailable: str(raw.unavailable) ?? null,
    subject: str(raw.subject) ?? null,
  };
}

function collect(modules: Record<string, unknown>, source: DataSource): Snapshot[] {
  const snapshots: Snapshot[] = [];
  for (const [file, raw] of Object.entries(modules)) {
    const snapshot = asSnapshot(raw, file, source);
    if (snapshot) snapshots.push(snapshot);
  }
  return snapshots;
}

const realModules = import.meta.glob('../../results/**/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, unknown>;

const mockModules = import.meta.glob('../mock/**/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, unknown>;

export const REAL = collect(realModules, 'real');
export const MOCK = collect(mockModules, 'mock');

// Only the original five tabs compare languages. Candidate arms must not leak
// into their checkbox list just because their result files exist.
const languageBenchmarks = new Set<string>(LANGUAGE_BENCHMARK_IDS);
const languageSet = new Set<string>([...KNOWN_LANGUAGES]);
for (const snapshot of [...REAL, ...MOCK]) {
  if (languageBenchmarks.has(snapshot.benchmark)) languageSet.add(snapshot.language);
}

export const ALL_LANGUAGES = [...languageSet].sort(compareLanguages);

export function isCandidateBenchmark(benchmark: BenchmarkId): boolean {
  return BENCHMARK_BY_ID[benchmark].kind === 'candidate';
}

/**
 * The five original tabs compare languages and keep the global language list.
 * A candidate tab compares arms that only make sense inside that benchmark, so
 * its list is the declared arms plus anything a result file adds.
 */
export function armsFor(benchmark: BenchmarkId): string[] {
  const def = BENCHMARK_BY_ID[benchmark];
  if (def.kind === 'language') return ALL_LANGUAGES;
  const arms = new Set<string>(def.arms ?? []);
  for (const snapshot of [...REAL, ...MOCK]) {
    if (snapshot.benchmark === benchmark) arms.add(snapshot.language);
  }
  const ordered = (def.arms ?? []).filter((arm) => arms.has(arm));
  const extra = [...arms].filter((arm) => !ordered.includes(arm)).sort(compareLanguages);
  return [...ordered, ...extra];
}

const isHistoryFile = (file: string) => /(^|\/)history\//.test(file);

/**
 * Results for one benchmark. If any real result exists for it, mock data is
 * ignored for that benchmark so fabricated and measured numbers never mix.
 */
export function getView(benchmark: BenchmarkId): BenchmarkView {
  const source: DataSource = REAL.some((snapshot) => snapshot.benchmark === benchmark) ? 'real' : 'mock';
  const pool = (source === 'real' ? REAL : MOCK).filter((snapshot) => snapshot.benchmark === benchmark);

  const groups = new Map<string, Snapshot[]>();
  for (const snapshot of pool) {
    const group = groups.get(snapshot.language) ?? [];
    group.push(snapshot);
    groups.set(snapshot.language, group);
  }

  const combos = new Map<string, Combo>();
  for (const [language, snapshots] of groups) {
    // A result file and a history copy can describe the same run. Keep one,
    // preferring the canonical results/<language>/<benchmark>.json copy.
    const byTime = new Map<number, Snapshot>();
    for (const snapshot of snapshots) {
      const previous = byTime.get(snapshot.runAtMs);
      if (!previous || (isHistoryFile(previous.file) && !isHistoryFile(snapshot.file))) {
        byTime.set(snapshot.runAtMs, snapshot);
      }
    }

    const ordered = [...byTime.values()].sort((a, b) => a.runAtMs - b.runAtMs);
    const latest = ordered[ordered.length - 1];
    if (!latest) continue;

    // A history line across a 10k fixture and a 100k fixture is not a history.
    const fixtureFiles = latest.fixture.files;
    const sameFixture = ordered.filter(
      (snapshot) =>
        snapshot === latest ||
        fixtureFiles === undefined ||
        snapshot.fixture.files === undefined ||
        snapshot.fixture.files === fixtureFiles,
    );

    combos.set(language, { latest, snapshots: sameFixture });
  }

  return { benchmark, source, combos };
}

// ── derived metrics ─────────────────────────────────────────────────

/** A timing the comparison can use: present, finite and above zero. */
export function isUsableMedian(value: number | null | undefined): value is number {
  return value !== null && value !== undefined && Number.isFinite(value) && value > 0;
}

export function medianCpuMs(runs: readonly RunSample[]): number | null {
  return medianOf(runs.flatMap((run) => (run.cpuMs === undefined ? [] : [run.cpuMs])));
}

export function peakRssMiB(runs: readonly RunSample[]): number | null {
  const values = runs.flatMap((run) => (run.rssMiB === undefined ? [] : [run.rssMiB]));
  return values.length ? Math.max(...values) : null;
}

export function throughput(snapshot: Snapshot): number | null {
  const def = BENCHMARK_BY_ID[snapshot.benchmark];
  if (!def.rate) return null;
  const files = snapshot.fixture.files ?? def.files;
  const median = snapshot.medianMs;
  if (!files || median === null || median <= 0) return null;
  return def.rate === 'clips/min' ? (files / (median / 1000)) * 60 : files / (median / 1000);
}

// ── parity ──────────────────────────────────────────────────────────

export type ParityState = 'match' | 'mismatch' | 'missing';

export interface Parity {
  state: ParityState;
  count: number;
  distinct: number;
  hash: string | null;
  note: string;
}

export function parityOf(snapshots: readonly Snapshot[]): Parity {
  const hashes = snapshots.flatMap((snapshot) => (snapshot.outputHash ? [snapshot.outputHash] : []));
  const distinct = new Set(hashes).size;
  const hash = hashes[0] ?? null;

  if (snapshots.length < 2 || hashes.length !== snapshots.length) {
    return {
      state: 'missing',
      count: snapshots.length,
      distinct,
      hash,
      note: snapshots.length < 2 ? 'needs two languages' : 'a result has no hash',
    };
  }
  if (distinct === 1) {
    return { state: 'match', count: snapshots.length, distinct, hash, note: `${snapshots.length} languages agree` };
  }
  return { state: 'mismatch', count: snapshots.length, distinct, hash, note: `${distinct} distinct hashes` };
}

export function shortHash(hash: string | null): string {
  if (!hash) return 'no hash';
  const value = hash.startsWith('sha256:') ? hash.slice('sha256:'.length) : hash;
  return `${hash.startsWith('sha256:') ? 'sha256:' : ''}${value.slice(0, 12)}…`;
}
