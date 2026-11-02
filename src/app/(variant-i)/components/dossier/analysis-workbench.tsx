"use client";

// The Dossier workbench panels: measured levels with the in/out range, the
// saved-region list and the blind A/B comparison.
//
// This is presentation over `useDossierWorkbench`. Every number comes from
// `/api/analysis` or a saved row; missing measurements render an honest
// placeholder and a request action, never a guessed value. The gain toggle
// previews the loudness-matched peak/LUFS without writing anything back, and
// the loop flag is audition-local, matching `docs/dossier.md`.

import type { ReactNode } from "react";
import { AlertCircle, Check, Layers, Plus, Repeat, RotateCcw, X } from "lucide-react";

import { useFileAnalysis } from "@/app/library/use-file-analysis";
import { useBlindCompare } from "@/app/library/use-blind-compare";
import { Waveform } from "@/components/ui/waveform";
import type { FileAnalysis } from "@yard-core";

import type { SimilarMatch } from "./similar";
import type { DossierWorkbench } from "./use-dossier-workbench";

function clock(seconds: number, tenths = false): string {
  const total = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(total / 60);
  const secs = total - mins * 60;
  return tenths
    ? `${mins}:${secs.toFixed(1).padStart(4, "0")}`
    : `${mins}:${Math.round(secs).toFixed(0).padStart(2, "0")}`;
}

function formatDb(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 10) / 10;
  const sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "";
  return `${sign}${Math.abs(rounded).toFixed(1)}`;
}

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
    currentPeaks,
    candidatePeaks,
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
      <div className="ds-grid" aria-label="File levels">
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
        <Cell
          label="gain"
          value={
            canPreviewGain ? `${formatDb(gain.gainDb)} dB` : "—"
          }
        />
      </div>

      {pending ? (
        <p className="ds-status" role="status">
          Measuring levels…
        </p>
      ) : null}
      {failed ? (
        <p className="ds-status" data-tone="error" role="alert">
          <AlertCircle aria-hidden />
          {analysisError ?? "Levels unavailable."}
          <button
            type="button"
            className="ds-status-action"
            onClick={requestAnalysis}
          >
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

      {diff && candidate ? (
        <div className="ds-diffwave">
          <span className="ds-diffwave-label mono">this</span>
          <Waveform
            data={currentPeaks}
            height={26}
            barWidth={2}
            barGap={1}
            barRadius={1}
            barColor="rgba(255,255,255,0.62)"
            fadeEdges={false}
            aria-hidden="true"
          />
          <span className="ds-diffwave-label mono" title={candidate.filename}>
            match
          </span>
          <Waveform
            data={candidatePeaks}
            height={26}
            barWidth={2}
            barGap={1}
            barRadius={1}
            barColor="rgba(255,143,112,0.62)"
            fadeEdges={false}
            aria-hidden="true"
          />
        </div>
      ) : null}
    </div>
  );
}

export function V3DossierRegions({ workbench }: { workbench: DossierWorkbench }) {
  const {
    regions,
    regionsLoading,
    regionsError,
    refreshRegions,
    selectRegion,
    activeRegionId,
    removeRegion,
    removingRegionId,
  } = workbench;

  return (
    <section className="ds-sec" aria-label="Saved regions">
      <h2>
        Regions <span className="mono">{regions.length}</span>
      </h2>

      {regionsLoading ? (
        <p className="ds-status" role="status">
          Loading regions…
        </p>
      ) : null}
      {regionsError ? (
        <p className="ds-status" data-tone="error" role="alert">
          <AlertCircle aria-hidden />
          {regionsError}
          <button type="button" className="ds-status-action" onClick={refreshRegions}>
            Retry
          </button>
        </p>
      ) : null}

      {!regionsLoading && !regionsError && regions.length === 0 ? (
        <p className="ds-empty">No saved regions yet</p>
      ) : null}

      {regions.length > 0 ? (
        <ul className="ds-regionbar">
          {regions.map((region, index) => (
            <li key={region.id}>
              <span
                className="ds-region"
                data-active={region.id === activeRegionId}
              >
                <button
                  type="button"
                  className="ds-region-apply mono"
                  onClick={() => selectRegion(region)}
                  title={`Use ${region.label}`}
                >
                  <span className="ds-region-name">{region.label}</span>
                  <span className="ds-region-time">
                    {clock(region.startSeconds, true)}–
                    {clock(region.endSeconds, true)}
                  </span>
                </button>
                <button
                  type="button"
                  className="ds-region-x"
                  aria-label={`Remove region ${index + 1}`}
                  title={`Remove ${region.label}`}
                  disabled={removingRegionId === region.id}
                  onClick={() => void removeRegion(region.id)}
                >
                  {removingRegionId === region.id ? (
                    <span aria-hidden>…</span>
                  ) : (
                    <X aria-hidden />
                  )}
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function V3DossierBlind({
  fileId,
  filename,
  analysis,
  candidate,
  onOpenFile,
}: {
  fileId: string;
  filename: string;
  analysis: FileAnalysis | null;
  candidate: SimilarMatch | null;
  onOpenFile: (fileId: string) => void;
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
    { number: 1 as const, slot: "x" as const, value: blind.x },
    { number: 2 as const, slot: "y" as const, value: blind.y },
  ];
  const picked = blind.pickResult;
  const pickedThisFile = picked?.pickedWasA ?? false;
  const measuringMatch =
    match.status === "idle" ||
    match.status === "loading" ||
    match.status === "pending";

  return (
    <section className="ds-sec ds-blind" data-revealed={blind.revealed}>
      <h2>
        Blind A/B <span className="mono">{Math.round(candidate.score * 100)}%</span>
      </h2>

      <div className="ds-blind-slots">
        {slots.map(({ number, slot, value }) => (
          <div className="ds-blind-slot" key={number}>
            <span className="ds-blind-num mono">{number}</span>
            <span className="ds-blind-figure">
              <span className="ds-blind-gain mono">
                {value?.matched ? `${formatDb(value.gainDb)} dB` : "unity"}
              </span>
              {blind.revealed ? (
                <span
                  className="ds-blind-name"
                  title={value?.filename ?? undefined}
                >
                  {value?.fileId === fileId ? "this file" : value?.filename ?? "—"}
                </span>
              ) : null}
            </span>
            {!blind.revealed ? (
              <button
                type="button"
                className="ds-blind-pick"
                aria-label={`Pick ${number}`}
                onClick={() => blind.pick(slot)}
              >
                pick {number}
              </button>
            ) : null}
          </div>
        ))}
      </div>

      {measuringMatch ? (
        <p className="ds-status" role="status">
          Measuring the match…
        </p>
      ) : null}
      {match.status === "failed" ? (
        <p className="ds-status" data-tone="error" role="alert">
          <AlertCircle aria-hidden />
          {match.error ?? "The match could not be measured."}
          <button
            type="button"
            className="ds-status-action"
            onClick={match.analyze}
          >
            Analyse
          </button>
        </p>
      ) : null}

      {blind.revealed ? (
        <>
          <div className="ds-blind-result">
            <span className="ds-blind-score mono">
              {Math.round(candidate.score * 100)}%
            </span>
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
          <p className="ds-blind-reveal">
            You picked slot {picked?.pickedSlot === "x" ? 1 : 2} —{" "}
            {pickedThisFile ? "this file" : candidate.filename}
          </p>
          {!pickedThisFile ? (
            <button
              type="button"
              className="ds-blind-open"
              onClick={() => onOpenFile(candidate.fileId)}
            >
              Open {candidate.filename}
            </button>
          ) : null}
        </>
      ) : (
        <p className="ds-blind-note">
          Two levels, matched in loudness. Which one is closer?
        </p>
      )}
    </section>
  );
}
