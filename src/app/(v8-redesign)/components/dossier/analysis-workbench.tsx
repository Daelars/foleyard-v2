"use client";

// The Dossier workbench panels: measured levels with the in/out range, the
// saved-region bar and the blind A/B comparison.
//
// This is presentation over `useDossierWorkbench`. Every number comes from
// `/api/analysis` or a saved row; missing measurements render an honest
// placeholder and a request action, never a guessed value. The gain toggle
// previews the loudness-matched peak/LUFS without writing anything back, and
// the loop flag is audition-local, matching `docs/dossier.md`.

import type { ReactNode } from "react";
import { AlertCircle, Check, Layers, Play, Plus, Repeat, RotateCcw, X } from "lucide-react";

import { useFileAnalysis } from "@/app/library/use-file-analysis";
import { useBlindCompare } from "@/app/library/use-blind-compare";
import type { FileAnalysis } from "@yard-core";

import { BarsWave, clock, formatDb } from "./parts";
import type { SimilarMatch } from "./similar";
import type { DossierWorkbench } from "./use-dossier-workbench";

function levelValue(
  value: number | null | undefined,
  gainDb: number,
  applied: boolean,
): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "silent";
  return `${formatDb(applied ? value + gainDb : value)} dB`;
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <span className="ds-cell">
      <span>{label}</span>
      <b className="mono">{value}</b>
    </span>
  );
}

function Toggle({
  on,
  onClick,
  label,
  title,
  disabled = false,
  icon,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
  title?: string;
  disabled?: boolean;
  icon: ReactNode;
}) {
  return (
    <button
      type="button"
      className="ds-toggle"
      data-on={on}
      aria-pressed={on}
      title={title ?? label}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
      {label}
    </button>
  );
}

export function V3DossierLevels({ workbench }: { workbench: DossierWorkbench }) {
  const {
    analysis,
    analysisStatus,
    analysisError,
    requestAnalysis,
    selection,
    gain,
    gainApplied,
    toggleGain,
    savingRegion,
    saveRegion,
    regionError,
    loop,
    toggleLoop,
    diff,
    toggleDiff,
    candidate,
    resetSelection,
  } = workbench;

  const ready = analysisStatus === "ready" && analysis !== null;
  const pending =
    analysisStatus === "idle" ||
    analysisStatus === "loading" ||
    analysisStatus === "pending";
  const failed = analysisStatus === "failed";
  const canPreviewGain = ready && gain.matched;
  const applied = canPreviewGain && gainApplied;
  const length = Math.max(0, selection.endSeconds - selection.startSeconds);
  const canSave = length > 0 && !savingRegion;

  return (
    <div className="ds-work">
      <div className="ds-grid" aria-label="File levels" aria-busy={pending || undefined}>
        <Cell label="in" value={clock(selection.startSeconds, true)} />
        <Cell label="out" value={clock(selection.endSeconds, true)} />
        <Cell label="length" value={`${length.toFixed(1)}s`} />
        <Cell
          label="peak"
          value={
            ready
              ? levelValue(analysis.samplePeakDb, gain.gainDb, applied)
              : "—"
          }
        />
        <Cell
          label="lufs"
          value={
            ready
              ? levelValue(analysis.integratedLufs, gain.gainDb, applied)
              : "—"
          }
        />
        <Cell label="gain" value={canPreviewGain ? `${formatDb(gain.gainDb)} dB` : "—"} />
      </div>

      {pending ? (
        <span className="sr-only" role="status">
          Measuring levels…
        </span>
      ) : null}
      {failed ? (
        <p className="ds-status" data-tone="error" role="alert">
          <AlertCircle aria-hidden />
          {analysisError ?? "Levels unavailable."}
          <button type="button" className="ds-status-action" onClick={requestAnalysis}>
            Analyse
          </button>
        </p>
      ) : null}

      <div className="ds-controlrow">
        <button
          type="button"
          className="ds-btn"
          data-applied={applied}
          aria-pressed={applied}
          disabled={!canPreviewGain}
          title={
            canPreviewGain
              ? `Preview the ${formatDb(gain.gainDb)} dB gain to the shared target`
              : ready
                ? "No finite LUFS to normalise (digital silence)"
                : "A measurement is needed first"
          }
          onClick={toggleGain}
        >
          {applied ? <Check aria-hidden /> : null}
          {applied ? "gain applied" : "normalise"}
        </button>
        <button
          type="button"
          className="ds-btn"
          disabled={!canSave}
          title="Save this in/out range"
          onClick={() => void saveRegion()}
        >
          <Plus aria-hidden />
          {savingRegion ? "saving…" : "save region"}
        </button>
        <span className="ds-controlrow-tools">
          <Toggle
            on={loop}
            onClick={toggleLoop}
            label="loop"
            title="Loop the selected region during audition"
            icon={<Repeat aria-hidden />}
          />
          <Toggle
            on={diff}
            onClick={toggleDiff}
            label="diff"
            disabled={!candidate}
            title={
              candidate
                ? `Compare the waveform with ${candidate.filename}`
                : "No similar match to compare yet"
            }
            icon={<Layers aria-hidden />}
          />
          <button
            type="button"
            className="ds-icon"
            onClick={resetSelection}
            aria-label="Reset in and out"
            title="Reset in and out"
          >
            <RotateCcw aria-hidden />
          </button>
        </span>
      </div>

      {regionError ? (
        <p className="ds-status" data-tone="error" role="alert">
          <AlertCircle aria-hidden />
          {regionError}
        </p>
      ) : null}
    </div>
  );
}

export function V3DossierRegions({ workbench }: { workbench: DossierWorkbench }) {
  const {
    regions,
    regionsError,
    refreshRegions,
    selectRegion,
    activeRegionId,
    removeRegion,
    removingRegionId,
  } = workbench;

  if (regionsError) {
    return (
      <p className="ds-status" data-tone="error" role="alert">
        <AlertCircle aria-hidden />
        {regionsError}
        <button type="button" className="ds-status-action" onClick={refreshRegions}>
          Retry
        </button>
      </p>
    );
  }

  if (regions.length === 0) return null;

  return (
    <div className="ds-regionbar">
      {regions.map((region, index) => (
        <span
          key={region.id}
          className="ds-region"
          data-active={region.id === activeRegionId}
        >
          <button
            type="button"
            className="mono"
            onClick={() => selectRegion(region)}
            title={`Use ${region.label}`}
          >
            {index + 1} · {clock(region.startSeconds, true)}–
            {clock(region.endSeconds, true)}
          </button>
          <button
            type="button"
            className="ds-region-x"
            aria-label={`Remove region ${index + 1}`}
            title={`Remove ${region.label}`}
            disabled={removingRegionId === region.id}
            onClick={() => void removeRegion(region.id)}
          >
            <X aria-hidden />
          </button>
        </span>
      ))}
    </div>
  );
}

export function V3DossierBlind({
  fileId,
  filename,
  analysis,
  candidate,
  workbench,
  onAudition,
}: {
  fileId: string;
  filename: string;
  analysis: FileAnalysis | null;
  candidate: SimilarMatch | null;
  workbench: DossierWorkbench;
  /** Audition one side of the pair through the shared player. */
  onAudition: (fileId: string) => void;
}) {
  const match = useFileAnalysis(candidate?.fileId ?? null);
  const blind = useBlindCompare(
    { fileId, filename, analysis },
    candidate
      ? {
          fileId: candidate.fileId,
          filename: candidate.filename,
          analysis: match.analysis,
        }
      : null,
  );

  // No match means there is nothing honest to compare; the Similar panel
  // already explains why the list is empty.
  if (!candidate) return null;

  const slots = [
    { number: 1 as const, value: blind.x },
    { number: 2 as const, value: blind.y },
  ];
  const peaksFor = (id: string) =>
    id === fileId ? workbench.currentPeaks : workbench.candidatePeaks;

  return (
    <div className="ds-blind" data-revealed={blind.revealed}>
      <div className="ds-blind-slots">
        {slots.map(({ number, value }) => (
          <div className="ds-blind-slot" key={number}>
            <button
              type="button"
              className="ds-blind-hear"
              onClick={() => value && onAudition(value.fileId)}
              aria-label={`Hear ${number}`}
              title={`Hear ${number}`}
            >
              <Play aria-hidden />
            </button>
            <span className="ds-blind-num mono">{number}</span>
            <span className="ds-blind-figure">
              <span className="ds-blind-wave">
                <BarsWave
                  peaks={value ? peaksFor(value.fileId) : []}
                  bars={40}
                />
              </span>
              {blind.revealed ? (
                <span className="ds-blind-name" title={value?.filename ?? undefined}>
                  {value?.fileId === fileId
                    ? "this file"
                    : value?.filename ?? "—"}
                </span>
              ) : null}
            </span>
          </div>
        ))}
      </div>

      {blind.revealed ? (
        <div className="ds-blind-result">
          <span className="ds-blind-score mono">{candidate.score.toFixed(2)}</span>
          <span className="ds-blind-word">similarity</span>
          <button
            type="button"
            className="ds-blind-again"
            onClick={blind.reset}
            aria-label="Compare again"
            title="Compare again"
          >
            <RotateCcw aria-hidden />
          </button>
        </div>
      ) : (
        <div className="ds-blind-ask">
          <span>Which is closer?</span>
          <span className="ds-blind-ask-buttons">
            <button type="button" onClick={() => blind.pick("x")} aria-label="Pick 1">
              1
            </button>
            <button type="button" onClick={() => blind.pick("y")} aria-label="Pick 2">
              2
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
