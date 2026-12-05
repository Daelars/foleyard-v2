import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Checkbox,
  Icon,
  Legend,
  LegendItem,
  Muted,
  SegmentedControl,
  Spotlight,
  StatusLine,
  Strong,
} from 'dotlight';
import { Meta } from './bits';
import {
  BENCHMARKS,
  BENCHMARK_BY_ID,
  armsFor,
  compareLanguages,
  getView,
  isCandidateBenchmark,
  isUsableMedian,
  languageColor,
  type BenchmarkId,
  type Combo,
  type FixtureInfo,
  type Snapshot,
} from './data';
import { formatBytes, formatInteger, formatTimestamp, plural } from './format';
import {
  CandidateView,
  DetailView,
  MissingView,
  PrimaryView,
  RelativeView,
  type ViewRow,
} from './sections';

const SHORT_LABELS: Partial<Record<BenchmarkId, string>> = {
  'duration-fallback': 'duration',
  'rescan-100k': 'rescan',
  'audio-ai-batch': 'clap batch',
  'watch-incremental': 'watch',
  'search-typeahead': 'search',
  'find-similar': 'similar',
  'collection-counts': 'collections',
};

const BENCHMARK_OPTIONS = BENCHMARKS.map((benchmark) => ({
  value: benchmark.id,
  label: SHORT_LABELS[benchmark.id] ?? benchmark.id,
}));

const LIT_DOTS = new Set([0, 2, 4, 6, 8]);

const rankOf = (combo: Combo | null): number => {
  if (!combo || combo.latest.error) return Number.POSITIVE_INFINITY;
  return isUsableMedian(combo.latest.medianMs) ? combo.latest.medianMs : Number.POSITIVE_INFINITY;
};

const validMedian = (combo: Combo | null): number | null => {
  if (!combo || combo.latest.error) return null;
  return isUsableMedian(combo.latest.medianMs) ? combo.latest.medianMs : null;
};

export function App() {
  const [benchmark, setBenchmark] = useState<BenchmarkId>('peaks');
  const [selected, setSelected] = useState<string[]>(() => armsFor('peaks'));
  const [copied, setCopied] = useState<string | null>(null);
  const copyTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  const view = useMemo(() => getView(benchmark), [benchmark]);
  const def = BENCHMARK_BY_ID[benchmark];
  const arms = useMemo(() => armsFor(benchmark), [benchmark]);
  const candidate = isCandidateBenchmark(benchmark);

  const changeBenchmark = (next: BenchmarkId) => {
    setBenchmark(next);
    setSelected(armsFor(next));
  };

  const rows = useMemo<ViewRow[]>(() => {
    const list = selected.map((language) => ({ language, combo: view.combos.get(language) ?? null }));
    // Candidate tabs keep the declared arm order so the baseline always leads.
    if (candidate) return list;
    return list.sort((a, b) => rankOf(a.combo) - rankOf(b.combo) || compareLanguages(a.language, b.language));
  }, [selected, view, candidate]);

  const latestSnapshots = useMemo(
    () => [...view.combos.values()].map((combo) => combo.latest),
    [view],
  );

  const newest = useMemo<Snapshot | null>(
    () =>
      latestSnapshots.reduce<Snapshot | null>(
        (current, snapshot) => (!current || snapshot.runAtMs > current.runAtMs ? snapshot : current),
        null,
      ),
    [latestSnapshots],
  );

  const machine = newest?.machine ?? {};
  const fixture: FixtureInfo = newest?.fixture ?? {
    path: def.fixture,
    files: def.files,
  };

  const fixtureFiles = fixture.files ?? def.files;
  const fixtureValue = `${formatInteger(fixtureFiles)} ${def.unit}${
    fixture.bytes !== undefined && fixture.bytes > 0 ? ` · ${formatBytes(fixture.bytes)}` : ''
  }`;
  const machineLine = [machine.os, machine.arch].filter(Boolean).join(' ') || 'machine unknown';
  const hasResults = view.combos.size > 0;
  const isMock = view.source === 'mock';
  const sourceLabel = !hasResults ? 'no results' : isMock ? 'mock results' : 'real results';
  const sourceColor = !hasResults ? 'slate' : isMock ? 'yellow' : 'green';

  const legendRows = rows.filter((row) => validMedian(row.combo) !== null);
  const legendColumns = Math.max(1, Math.min(4, legendRows.length)) as 1 | 2 | 3 | 4;

  const toggleLanguage = (language: string) => {
    setSelected((previous) => {
      if (previous.includes(language)) {
        if (previous.length === 1) return previous;
        return previous.filter((item) => item !== language);
      }
      return [...previous, language];
    });
  };

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(null), 1600);
    } catch {
      setCopied(null);
    }
  };

  return (
    <div className="bench-app">
      <main className="bench-page">
        <header className="bench-head">
          <div className="bench-brand">
            <span className="bench-mark" aria-hidden>
              {Array.from({ length: 9 }, (_, index) => (
                <i key={index} className={LIT_DOTS.has(index) ? 'is-on' : undefined} />
              ))}
            </span>
            <span className="bench-wordmark">
              foleyard <span>benchmarks</span>
            </span>
          </div>
          <Badge color={sourceColor} variant="outline" dot>
            {sourceLabel}
          </Badge>
        </header>

        <div className="bench-meta">
          <Meta
            icon="cpu"
            value={machine.cpu ?? 'Unknown machine'}
            sub={machineLine}
            title={machine.cpu}
          />
          <Meta
            icon="clock"
            value={newest ? formatTimestamp(newest.runAt) : 'No runs yet'}
            sub={newest ? 'latest run' : 'run a benchmark'}
          />
          <Meta
            icon="folder"
            value={fixtureValue}
            sub={fixture.path ?? def.fixture}
            title={fixture.path ?? def.fixture}
          />
        </div>

        {isMock && hasResults && (
          <StatusLine icon={<Icon name="warning" size={13} />} color="yellow" className="bench-source">
            <Strong>Mock data.</Strong>
            <Muted>benchmarks/results has no {benchmark} result.</Muted>
          </StatusLine>
        )}

        <div className="bench-controls">
          <SegmentedControl<BenchmarkId>
            options={BENCHMARK_OPTIONS}
            value={benchmark}
            onChange={changeBenchmark}
            aria-label="Benchmark"
          />
          <div className="bench-langs">
            {arms.map((language) => (
              <Checkbox
                key={language}
                checked={selected.includes(language)}
                onChange={() => toggleLanguage(language)}
                color={languageColor(language)}
                disabled={selected.length === 1 && selected.includes(language)}
                label={language}
              />
            ))}
          </div>
        </div>

        <Spotlight>
          {legendRows.length > 0 && (
            <Legend columns={legendColumns} className="bench-legend">
              {legendRows.map((row) => (
                <LegendItem
                  key={row.language}
                  id={row.language}
                  color={languageColor(row.language)}
                  label={row.language}
                  value={plural(row.combo!.latest.runs.length, 'run')}
                />
              ))}
            </Legend>
          )}

          <div className="bench-compare">
            <PrimaryView rows={rows} noun={candidate ? 'arm' : 'language'} />
            <RelativeView rows={rows} />
          </div>
        </Spotlight>

        {candidate && def.description && (
          <StatusLine icon={<Icon name="sparkle" size={13} />} color="teal">
            <Muted>{def.description}</Muted>
          </StatusLine>
        )}

        {candidate && <CandidateView rows={rows} source={view.source} />}
        <MissingView rows={rows} benchmark={benchmark} copied={copied} onCopy={copy} />
        <DetailView rows={rows} snapshots={latestSnapshots} />
      </main>
    </div>
  );
}
