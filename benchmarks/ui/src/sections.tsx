import { Fragment } from 'react';
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  Divider,
  DotBar,
  DotChart,
  Icon,
  List,
  ListItem,
  Muted,
  Path,
  Stack,
  Stat,
  StatusLine,
  Strong,
  Text,
  type IconName,
} from 'dotlight';
import { CopyButton, Metric, Swatch } from './bits';
import { contractCommand } from './commands';
import {
  isUsableMedian,
  languageColor,
  medianCpuMs,
  parityOf,
  peakRssMiB,
  shortHash,
  throughput,
  type BenchmarkId,
  type Combo,
  type Snapshot,
} from './data';
import {
  formatInteger,
  formatMs,
  formatMultiple,
  formatRate,
  formatShortDate,
  formatTimestamp,
  plural,
} from './format';

export interface ViewRow {
  language: string;
  combo: Combo | null;
}

const validMedian = (combo: Combo | null | undefined): number | null => {
  if (!combo || combo.latest.error) return null;
  const median = combo.latest.medianMs;
  return isUsableMedian(median) ? median : null;
};

// ── primary comparison ──────────────────────────────────────────────

export function PrimaryView({
  rows,
  noun = 'language',
}: {
  rows: readonly ViewRow[];
  noun?: 'language' | 'arm';
}) {
  const validRows = rows.filter((row) => validMedian(row.combo) !== null);
  const maxMedian = Math.max(1, ...validRows.map((row) => validMedian(row.combo) ?? 0));
  const totalRuns = validRows.reduce((total, row) => total + (row.combo?.latest.runs.length ?? 0), 0);

  return (
    <Card textured>
      <CardBody>
        <CardHeader
          title="Median wall clock"
          subtitle={
            <StatusLine icon={<Icon name="clock" />} color="teal">
              <Strong>{plural(validRows.length, noun, noun === 'arm' ? 'arms' : 'languages')}</Strong>
              <Muted>· {plural(totalRuns, 'run')}</Muted>
            </StatusLine>
          }
        />

        <div className="bench-rows">
          {rows.map((row) => {
            const latest = row.combo?.latest;
            const median = validMedian(row.combo);

            if (!latest) {
              return (
                <div className="bench-lang is-missing" key={row.language}>
                  <div className="bench-lang__head">
                    <Stack direction="row" gap={8} align="center">
                      <Swatch color={languageColor(row.language)} />
                      <Text size="md" weight="medium" tone="primary">
                        {row.language}
                      </Text>
                      <Badge color="yellow" variant="outline">
                        missing
                      </Badge>
                    </Stack>
                    <Text size="xs" tone="faint">
                      no result file
                    </Text>
                  </div>
                </div>
              );
            }

            if (median === null) {
              return (
                <div className="bench-lang is-missing" key={row.language}>
                  <div className="bench-lang__head">
                    <Stack direction="row" gap={8} align="center">
                      <Swatch color={languageColor(row.language)} />
                      <Text size="md" weight="medium" tone="primary">
                        {row.language}
                      </Text>
                      <Badge color="red" variant="outline">
                        failed
                      </Badge>
                    </Stack>
                    <Text size="xs" tone="faint">
                      no timing
                    </Text>
                  </div>
                  {latest.error && (
                    <Text size="sm" tone="muted" truncate title={latest.error}>
                      {latest.error}
                    </Text>
                  )}
                </div>
              );
            }

            const cpu = medianCpuMs(latest.runs);
            const rss = peakRssMiB(latest.runs);
            const rate = throughput(latest);
            const benchmarkId = latest.benchmark;

            return (
              <div className="bench-lang" key={row.language}>
                <div className="bench-lang__head">
                  <Stack direction="row" gap={8} align="center" className="bench-lang__id">
                    <Swatch color={languageColor(row.language)} />
                    <Text size="md" weight="medium" tone="primary">
                      {row.language}
                    </Text>
                    {latest.implementation && (
                      <Text size="xs" tone="faint" mono truncate className="bench-lang__impl">
                        {latest.implementation}
                      </Text>
                    )}
                  </Stack>
                  <Stat value={formatMs(median)} label="ms" size="lg" />
                </div>

                <DotBar
                  segments={[{ id: row.language, value: median, color: languageColor(row.language) }]}
                  max={maxMedian}
                  height={40}
                  radius={8}
                  dot={2.25}
                  gap={1.5}
                  glow={0.9}
                  aria-label={`${row.language} median ${formatMs(median)} milliseconds`}
                />

                <Stack direction="row" gap={18} wrap className="bench-metrics">
                  {latest.p95Ms !== null && <Metric label="p95" value={`${formatMs(latest.p95Ms)} ms`} />}
                  {cpu !== null && <Metric label="CPU" value={`${formatMs(cpu)} ms`} />}
                  {rss !== null && <Metric label="RSS" value={`${formatInteger(rss)} MiB`} />}
                  {rate !== null && (
                    <Metric
                      label={
                        benchmarkId === 'ingest'
                          ? 'rows/s'
                          : benchmarkId === 'audio-ai-batch'
                            ? 'clips/min'
                            : 'files/s'
                      }
                      value={formatRate(rate)}
                    />
                  )}
                </Stack>
              </div>
            );
          })}
        </div>
      </CardBody>
    </Card>
  );
}

// ── relative comparison ─────────────────────────────────────────────

export function RelativeView({ rows }: { rows: readonly ViewRow[] }) {
  const validRows = rows.filter((row) => validMedian(row.combo) !== null);
  const fastest = validRows.length
    ? Math.min(...validRows.map((row) => validMedian(row.combo) ?? Number.POSITIVE_INFINITY))
    : null;
  const maxRelative = fastest === null ? 100 : Math.max(100, ...validRows.map((row) => ((validMedian(row.combo) ?? 0) / fastest) * 100));
  const tick = maxRelative > 100.001 ? (100 / maxRelative) * 100 : null;

  return (
    <Card>
      <CardBody>
        <CardHeader title="Relative to fastest" />
        <div className="bench-rel">
          {tick !== null && (
            <div className="rel-scale" aria-hidden>
              <span />
              <span className="rel-scale__track">
                <span className="rel-scale__mark" style={{ left: `${tick}%` }}>
                  100%
                </span>
              </span>
              <span />
            </div>
          )}

          {rows.map((row) => {
            const median = validMedian(row.combo);
            if (median === null || fastest === null) {
              return (
                <div className="rel-row" key={row.language}>
                  <span className="rel-lang">{row.language}</span>
                  <span className="rel-empty">
                    {row.combo ? (row.combo.latest.error ? 'failed' : 'no timing') : 'no result'}
                  </span>
                  <span className="rel-value">—</span>
                </div>
              );
            }

            const relative = median / fastest;
            const isFastest = Math.abs(relative - 1) < 1e-9;
            return (
              <div className="rel-row" key={row.language}>
                <span className="rel-lang">{row.language}</span>
                <div className="rel-track">
                  <DotBar
                    segments={[{ id: row.language, value: relative * 100, color: languageColor(row.language) }]}
                    max={maxRelative}
                    height={24}
                    radius={6}
                    dot={2}
                    gap={1.5}
                    glow={0.8}
                    aria-label={`${row.language} is ${formatMultiple(relative)} the fastest median`}
                  />
                  {tick !== null && <span className="rel-tick" style={{ left: `${tick}%` }} aria-hidden />}
                </div>
                <span className={isFastest ? 'rel-value is-fastest' : 'rel-value'}>
                  {isFastest ? '100%' : formatMultiple(relative)}
                </span>
              </div>
            );
          })}
        </div>
      </CardBody>
    </Card>
  );
}

// ── runs, history and parity ────────────────────────────────────────

// ── candidate comparison (v2 benchmarks) ────────────────────────────────

/**
 * One table for baseline-vs-candidate benchmarks. The original five tabs keep
 * using PrimaryView/RelativeView untouched; this view exists only when the
 * benchmark definition says `kind: 'candidate'`.
 */
export function CandidateView({
  rows,
  source,
}: {
  rows: readonly ViewRow[];
  source: 'real' | 'mock';
}) {
  const baseline =
    rows.find((row) => row.language === 'baseline' || row.combo?.latest.role === 'baseline') ??
    rows.find((row) => row.combo !== null && row.combo !== undefined) ??
    null;
  const baselineMedian = baseline ? validMedian(baseline.combo) : null;
  const baselineHash = baseline?.combo?.latest.outputHash ?? null;

  return (
    <Card textured>
      <CardBody>
        <CardHeader
          title="Baseline vs candidates"
          subtitle={
            <StatusLine icon={<Icon name="sparkle" />} color="teal">
              <Strong>{plural(rows.length, 'arm')}</Strong>
              <Muted>· p50 and p95 · speedup is baseline ÷ arm</Muted>
            </StatusLine>
          }
        />
        <div className="candidate-table">
          <div className="candidate-row candidate-row--head">
            <span>arm</span>
            <span>p50</span>
            <span>p95</span>
            <span>speedup</span>
            <span>parity</span>
            <span>source</span>
          </div>
          {rows.map((row) => {
            const latest = row.combo?.latest;
            const median = validMedian(row.combo);
            const speedup =
              latest?.speedup ??
              (median !== null && baselineMedian !== null && median > 0
                ? baselineMedian / median
                : null);
            const parity =
              latest?.armParity ??
              (latest?.outputHash && baselineHash
                ? latest.outputHash === baselineHash
                  ? 'pass'
                  : 'fail'
                : 'unavailable');
            const role = latest?.role ?? null;
            const isBaseline = role === 'baseline' || row.language === 'baseline';

            return (
              <div className="candidate-row" key={row.language}>
                <span className="candidate-arm">
                  <Swatch color={languageColor(row.language)} />
                  <span className="candidate-arm__text">
                    <Text size="sm" weight="medium" tone="primary">
                      {row.language}
                    </Text>
                    {latest?.subject && (
                      <Text size="xs" tone="faint" truncate title={latest.subject}>
                        {latest.subject}
                      </Text>
                    )}
                  </span>
                  {isBaseline ? (
                    <Badge color="blue" variant="outline">
                      baseline
                    </Badge>
                  ) : role === 'unavailable' ? (
                    <Badge color="yellow" variant="outline">
                      unavailable
                    </Badge>
                  ) : (
                    <Badge color="green" variant="outline">
                      candidate
                    </Badge>
                  )}
                </span>
                <span className="candidate-number">{median === null ? '—' : `${formatMs(median)} ms`}</span>
                <span className="candidate-number">
                  {latest?.p95Ms === null || latest?.p95Ms === undefined ? '—' : `${formatMs(latest.p95Ms)} ms`}
                </span>
                <span className={isBaseline ? 'candidate-speed is-baseline' : 'candidate-speed'}>
                  {isBaseline ? '1.00×' : speedup === null ? '—' : formatMultiple(speedup)}
                </span>
                <span>
                  <Badge
                    color={parity === 'pass' ? 'green' : parity === 'fail' ? 'red' : 'yellow'}
                    variant="outline"
                  >
                    {parity}
                  </Badge>
                </span>
                <span>
                  <Badge color={latest?.mock ? 'yellow' : source === 'mock' ? 'yellow' : 'green'} variant="outline" dot>
                    {latest?.mock || source === 'mock' ? 'mock' : 'real'}
                  </Badge>
                </span>
              </div>
            );
          })}
        </div>
        {baseline?.combo?.latest.unavailable && (
          <StatusLine icon={<Icon name="warning" size={13} />} color="yellow" className="bench-mixed">
            <Muted>{baseline.combo.latest.unavailable}</Muted>
          </StatusLine>
        )}
      </CardBody>
    </Card>
  );
}

const PARITY_ICON: Record<string, IconName> = {
  match: 'check',
  mismatch: 'x',
  missing: 'minus',
};

const PARITY_COLOR = {
  match: 'green',
  mismatch: 'red',
  missing: 'yellow',
} as const;

export function DetailView({
  rows,
  snapshots,
}: {
  rows: readonly ViewRow[];
  snapshots: readonly Snapshot[];
}) {
  const withData = rows.filter((row): row is ViewRow & { combo: Combo } => row.combo !== null);
  if (withData.length === 0) return null;

  const parity = parityOf(snapshots);
  // Path spelling and os naming vary between implementations; CPU, arch and
  // fixture size are what actually make two results incomparable.
  const machineKeys = new Set(
    snapshots
      .map((snapshot) => [snapshot.machine.cpu, snapshot.machine.arch].filter(Boolean).join('|'))
      .filter(Boolean),
  );
  const fixtureKeys = new Set(
    snapshots
      .map((snapshot) =>
        [snapshot.fixture.files, snapshot.fixture.bytes].filter((v) => v !== undefined).join('|'),
      )
      .filter(Boolean),
  );
  const mixed = machineKeys.size > 1 || fixtureKeys.size > 1;

  return (
    <Card>
      <CardBody>
        <CardHeader
          title="Runs and history"
          subtitle={
            <StatusLine
              icon={<Icon name={PARITY_ICON[parity.state]} size={13} />}
              color={PARITY_COLOR[parity.state]}
            >
              <Strong>outputHash {parity.state}</Strong>
              <Path>{shortHash(parity.hash)}</Path>
              <Muted>{parity.note}</Muted>
            </StatusLine>
          }
        />

        {mixed && (
          <StatusLine icon={<Icon name="warning" size={13} />} color="yellow" className="bench-mixed">
            <Muted>Results disagree on machine or fixture.</Muted>
          </StatusLine>
        )}

        <div className="bench-detail__blocks">
          {withData.map((row, index) => {
            const latest = row.combo.latest;
            const history = row.combo.snapshots.filter(
              (snapshot) => snapshot.error === null && isUsableMedian(snapshot.medianMs),
            );
            const values = history.map((snapshot) => snapshot.medianMs!);
            const historyMax = Math.max(1e-9, ...values);
            const phases = latest.notes.flatMap((note) => {
              const match = /^phase:([^=]+)=(.*)$/.exec(note);
              return match ? [{ name: match[1]!, value: match[2]! }] : [];
            });

            return (
              <Fragment key={row.language}>
                {index > 0 && <Divider />}
                <div className="bench-detail__block">
                  <div className="bench-detail__head">
                    <Stack direction="row" gap={8} align="center" className="bench-detail__id">
                      <Swatch color={languageColor(row.language)} />
                      <Text size="md" weight="medium" tone="primary">
                        {row.language}
                      </Text>
                      {latest.implementation && (
                        <Text size="xs" tone="faint" mono truncate>
                          {latest.implementation}
                        </Text>
                      )}
                      {latest.error && (
                        <Badge color="red" variant="outline">
                          failed
                        </Badge>
                      )}
                    </Stack>
                    <StatusLine>
                      <Muted>{formatTimestamp(latest.runAt)}</Muted>
                      <Muted>·</Muted>
                      <Muted>
                        {plural(latest.runs.length, 'run')} · warmup {latest.warmup}
                      </Muted>
                    </StatusLine>
                  </div>

                  {latest.error && (
                    <StatusLine icon={<Icon name="warning" size={13} />} color="red">
                      <Muted>{latest.error}</Muted>
                    </StatusLine>
                  )}

                  <div className="bench-detail__grid">
                    <div className="bench-detail__runs">
                      {latest.runs.length > 0 ? (
                        <List className="bench-runs">
                          {latest.runs.map((run, runIndex) => {
                            const details = [
                              run.cpuMs !== undefined ? `CPU ${formatMs(run.cpuMs)} ms` : null,
                              run.rssMiB !== undefined ? `RSS ${formatInteger(run.rssMiB)} MiB` : null,
                            ].filter((detail): detail is string => detail !== null);
                            return (
                              <ListItem
                                key={runIndex}
                                label={`run ${runIndex + 1}`}
                                description={details.length ? details.join(' · ') : undefined}
                                trailing={`${formatMs(run.ms)} ms`}
                              />
                            );
                          })}
                        </List>
                      ) : (
                        <StatusLine>
                          <Muted>No measured runs.</Muted>
                        </StatusLine>
                      )}

                      {phases.length > 0 && (
                        <div className="bench-phases">
                          {phases.map((phase, phaseIndex) => (
                            <span className="phase" key={`${phase.name}-${phaseIndex}`}>
                              <span className="phase__name">{phase.name}</span>
                              <span className="phase__value">{phase.value}</span>
                            </span>
                          ))}
                        </div>
                      )}

                      {latest.checksum && (
                        <StatusLine icon={<Icon name="box" size={12} />} className="bench-checksum">
                          <Muted>checksum</Muted>
                          <Path>{latest.checksum}</Path>
                        </StatusLine>
                      )}
                    </div>

                    <div className="bench-history">
                      {values.length >= 2 ? (
                        <DotChart
                          data={values}
                          max={historyMax}
                          color={languageColor(row.language)}
                          height={84}
                          dot={2}
                          gap={1.6}
                          glow={0.8}
                          aria-label={`${row.language} median over time`}
                          tooltip={(chartIndex, value) => {
                            const snapshot = history[chartIndex];
                            return (
                              <Stack gap={1}>
                                <Text size="sm" weight="medium" numeric>
                                  {formatMs(value)} ms
                                </Text>
                                <Text size="xs" tone="muted">
                                  {snapshot ? formatShortDate(snapshot.runAt) : ''}
                                </Text>
                              </Stack>
                            );
                          }}
                        />
                      ) : (
                        <StatusLine>
                          <Muted>
                            {values.length === 1 ? 'One snapshot. Rerun to build history.' : 'No timed snapshots.'}
                          </Muted>
                        </StatusLine>
                      )}

                      {values.length >= 2 && (
                        <StatusLine icon={<Icon name="clock" size={12} />} className="bench-history__foot">
                          <Muted>{plural(values.length, 'snapshot')}</Muted>
                          <Muted>·</Muted>
                          <Strong>{formatMs(values[values.length - 1])} ms</Strong>
                        </StatusLine>
                      )}
                    </div>
                  </div>
                </div>
              </Fragment>
            );
          })}
        </div>
      </CardBody>
    </Card>
  );
}

// ── missing data and the command that fixes it ──────────────────────

export function MissingView({
  rows,
  benchmark,
  copied,
  onCopy,
}: {
  rows: readonly ViewRow[];
  benchmark: BenchmarkId;
  copied: string | null;
  onCopy: (text: string, key: string) => void;
}) {
  const missing = rows.filter((row) => row.combo === null);
  if (missing.length === 0) return null;

  return (
    <Card>
      <CardBody>
        <CardHeader
          title="Missing runs"
          subtitle={
            <StatusLine icon={<Icon name="warning" size={13} />} color="yellow">
              <Muted>
                {plural(missing.length, 'selected language', 'selected languages')} without a {benchmark} result.
              </Muted>
            </StatusLine>
          }
        />
        <div className="bench-missing">
          {missing.map((row) => {
            const command = contractCommand(row.language, benchmark);
            const key = `${row.language}:${benchmark}`;
            return (
              <div className="missing-row" key={row.language}>
                <div className="missing-row__text">
                  <Stack direction="row" gap={8} align="center">
                    <Swatch color={languageColor(row.language)} />
                    <Text size="sm" weight="medium" tone="primary">
                      {row.language}
                    </Text>
                  </Stack>
                  <code className="cmd">{command}</code>
                </div>
                <CopyButton onClick={() => onCopy(command, key)} copied={copied === key} />
              </div>
            );
          })}
        </div>
      </CardBody>
    </Card>
  );
}
