"use client";

// The dossier: the library's file detail pane. It opens for the selected row
// and renders real library data only — identity and technical fields from
// `/api/files`, tags and their origins, collection membership, waveform peaks,
// the existing similar-sounds command, and the existing context-menu
// contributions.
//
// This is the V8 prototype's v4 "dossier, variant C (Mixed)" sleeve: the tone
// sleeve with the filename, wave band and spec line, the analysis card, then
// the Tags, Similar and Used in panels. The workbench state is passed in, so
// the band's in/out handles and the analysis card share one selection.

import {
  useEffect,
  useId,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Pause, Play, Plus, X } from "lucide-react";

import { useWaveformPeaks } from "@/components/AudioPlayer/use-waveform-peaks";

import type {
  FileCollectionRecord,
  FileRecord,
  TagRecord,
} from "@/app/library/types";
import { relativeAge } from "../file-table/label";
import {
  BarsWave,
  ORIGIN_LABEL,
  WaveBand,
  clock,
  toneStyle,
} from "./parts";
import {
  findSimilarSounds,
  SIMILAR_IDLE,
  type SimilarMatch,
  type SimilarSoundsState,
} from "./similar";
import {
  useFilePeaks,
  type DossierWorkbench,
} from "./use-dossier-workbench";

import "./dossier.css";

/**
 * Slots owned by the dossier analysis branch (feat/v8-dossier-analysis).
 * Every slot is optional and renders nothing when omitted.
 */
export type DossierSlots = {
  /** Level readout and its action row, inside the analysis card. */
  levels?: ReactNode;
  /** Saved regions, under the level action row. */
  regions?: ReactNode;
  /** Compare / blind A-B section, above the similar list. */
  compare?: ReactNode;
};

export type DossierPaneProps = {
  file: FileRecord;
  allTags: TagRecord[];
  isPlaying?: boolean;
  onTogglePlayback?: () => void;
  onClose: () => void;
  onToggleTag: (fileId: string, tagId: string) => Promise<unknown> | unknown;
  /** Open another file's dossier (similar list). */
  onOpenFile: (fileId: string) => void;
  /** Auto Tag is enabled and its similarity command is available. */
  similarEnabled?: boolean;
  slots?: DossierSlots;
  /** The shared range, levels and blind candidate for this file. */
  workbench?: DossierWorkbench;
};

const TONES = [
  { bg: "#1e3a38", ink: "#8fd6c9" },
  { bg: "#3a2a22", ink: "#e2a882" },
  { bg: "#282b42", ink: "#a9b0ef" },
  { bg: "#3a3220", ink: "#dcc07a" },
  { bg: "#2a3325", ink: "#a9c795" },
  { bg: "#332639", ink: "#cba6d6" },
  { bg: "#22303a", ink: "#9fc3d6" },
  { bg: "#3a2428", ink: "#e2a1a9" },
];

/** Stable folder tone for the sleeve; content, not chrome. */
function toneForFile(file: FileRecord): CSSProperties {
  let hash = 0;
  const source = file.directory ?? file.path;
  for (let index = 0; index < source.length; index += 1) {
    hash = (hash * 31 + source.charCodeAt(index)) >>> 0;
  }
  const tone = TONES[hash % TONES.length];
  return toneStyle(tone.bg, tone.ink);
}

function formatFileSize(bytes: number | null | undefined): string | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) return null;
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

function formatSampleRate(hz: number | null | undefined): string | null {
  if (typeof hz !== "number" || !Number.isFinite(hz) || hz <= 0) return null;
  return `${(hz / 1000).toFixed(hz % 1000 === 0 ? 0 : 1)} kHz`;
}

function formatChannels(channels: number | null | undefined): string | null {
  if (typeof channels !== "number" || !Number.isFinite(channels) || channels <= 0) {
    return null;
  }
  if (channels === 1) return "Mono";
  if (channels === 2) return "Stereo";
  return `${channels} ch`;
}

function formatFormat(format: string | null | undefined): string | null {
  if (!format) return null;
  return format.replace(/^\./, "").toUpperCase();
}

function splitFilename(filename: string): { stem: string; ext: string } {
  const dot = filename.lastIndexOf(".");
  if (dot <= 0) return { stem: filename, ext: "" };
  return { stem: filename.slice(0, dot), ext: filename.slice(dot) };
}

function originText(tag: FileRecord["tags"][number]): string | null {
  if (!tag.origin) return null;
  const label = ORIGIN_LABEL[tag.origin];
  return typeof tag.confidence === "number"
    ? `${label} ${tag.confidence.toFixed(2)}`
    : label;
}

function SimilarRow({
  match,
  onOpenFile,
}: {
  match: SimilarMatch;
  onOpenFile: (fileId: string) => void;
}) {
  const peaks = useFilePeaks(match.fileId);

  return (
    <li>
      <button
        type="button"
        className="ds-sim"
        onClick={() => onOpenFile(match.fileId)}
        title={match.filename}
      >
        <span className="ds-sim-wave">
          <BarsWave peaks={peaks} bars={14} />
        </span>
        <span className="ds-sim-body">
          <span className="ds-sim-name">{match.filename}</span>
        </span>
        <span className="ds-sim-score mono">{match.score.toFixed(2)}</span>
      </button>
    </li>
  );
}

export function V3DossierPane({
  file,
  allTags,
  isPlaying = false,
  onTogglePlayback,
  onClose,
  onToggleTag,
  onOpenFile,
  similarEnabled = false,
  slots,
  workbench,
}: DossierPaneProps) {
  const peaks = useWaveformPeaks(file);
  const tagListId = `dossier-tags-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [draftTag, setDraftTag] = useState("");
  const [similar, setSimilar] = useState<SimilarSoundsState>(() =>
    similarEnabled ? { status: "loading" } : SIMILAR_IDLE,
  );

  useEffect(() => {
    if (!similarEnabled) return;
    let cancelled = false;
    void findSimilarSounds(file.id)
      .then((next) => {
        if (!cancelled) setSimilar(next);
      })
      .catch(() => {
        if (!cancelled) {
          setSimilar({
            status: "unavailable",
            reason: "Similarity unavailable.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [file.id, similarEnabled]);

  const { stem, ext } = splitFilename(file.filename);
  const duration = workbench?.duration ?? file.duration ?? 0;
  const inPoint = workbench?.selection.startSeconds ?? 0;
  const outPoint = workbench?.selection.endSeconds ?? duration;
  // Row age moved here: the table's second line is the folder now, and the
  // dossier is where the technical facts live.
  const modified = relativeAge(file.mtimeMs);
  const spec = [
    duration > 0 ? clock(duration) : "—",
    formatFormat(file.format),
    formatSampleRate(file.sampleRate),
    formatChannels(file.channels),
    formatFileSize(file.fileSize),
    modified ? `Modified ${modified}` : null,
  ].filter((value): value is string => Boolean(value));
  const collections: FileCollectionRecord[] = file.collections ?? [];
  const availableTags = allTags.filter(
    (tag) => !file.tags.some((attached) => attached.id === tag.id),
  );
  const similarCount = similar.status === "ready" ? similar.matches.length : null;
  const showSimilar = similarEnabled || Boolean(slots?.compare);
  const diff =
    workbench?.diff && workbench.candidate
      ? {
          peaks: workbench.currentPeaks,
          other: workbench.candidatePeaks,
        }
      : null;

  const submitTag = () => {
    const name = draftTag.trim();
    if (!name) return;
    const match = allTags.find(
      (tag) => tag.name.toLowerCase() === name.toLowerCase(),
    );
    if (match && !file.tags.some((tag) => tag.id === match.id)) {
      void onToggleTag(file.id, match.id);
    }
    setDraftTag("");
  };

  return (
    <aside className="fy-dossier" aria-label={`Dossier for ${file.filename}`}>
      <div className="ds-scroll">
        <div className="ds-sleeve" style={toneForFile(file)}>
          <h1 className="ds-sleeve-name" title={file.filename}>
            {stem}
            <span className="ds-ext">{ext}</span>
          </h1>

          <div className="ds-sleeve-top">
            <button
              type="button"
              className="ds-play"
              aria-pressed={isPlaying}
              aria-label={isPlaying ? "Pause audio" : "Play audio"}
              onClick={onTogglePlayback}
            >
              {isPlaying ? <Pause aria-hidden /> : <Play aria-hidden />}
            </button>
            <p className="ds-sleeve-path mono" title={file.path}>
              {file.directory ?? file.path}
            </p>
            <button
              type="button"
              className="ds-close"
              onClick={onClose}
              aria-label="Close dossier"
              title="Close dossier"
            >
              <X aria-hidden />
            </button>
          </div>

          <WaveBand
            peaks={peaks}
            duration={duration}
            inPoint={inPoint}
            outPoint={outPoint}
            loop={workbench?.loop ?? false}
            diff={diff}
            editable={Boolean(workbench)}
            height={118}
            onRegion={workbench?.setSelection}
          />

          <div className="ds-sleeve-spec mono">
            {spec.map((value, index) => (
              <span key={`${index}-${value}`}>{value}</span>
            ))}
          </div>
        </div>

        {slots?.levels || slots?.regions ? (
          <div className="ds-controls">
            {slots?.levels ? (
              <div data-dossier-slot="levels">{slots.levels}</div>
            ) : null}
            {slots?.regions ? (
              <div data-dossier-slot="regions">{slots.regions}</div>
            ) : null}
          </div>
        ) : null}

        <section className="ds-sec ds-sec--tags">
          <h2>
            Tags <span className="mono">{file.tags.length}</span>
          </h2>
          <div className="ds-chips">
            {file.tags.map((tag) => {
              const origin = originText(tag);
              return (
                <span
                  key={tag.id}
                  className="ds-chip"
                  data-origin={tag.origin ?? "manual"}
                >
                  <span className="ds-chip-dot" aria-hidden />
                  <span className="ds-chip-name">{tag.name}</span>
                  {origin ? (
                    <span className="ds-chip-origin">{origin}</span>
                  ) : null}
                  <button
                    type="button"
                    className="ds-chip-x"
                    aria-label={`Remove tag ${tag.name}`}
                    title={`Remove ${tag.name}`}
                    onClick={() => void onToggleTag(file.id, tag.id)}
                  >
                    <X aria-hidden />
                  </button>
                </span>
              );
            })}

            <form
              className="ds-chip ds-chip--suggest ds-tagadd"
              onSubmit={(event) => {
                event.preventDefault();
                submitTag();
              }}
            >
              <Plus aria-hidden />
              <input
                aria-label="Add tag"
                list={tagListId}
                value={draftTag}
                placeholder="Add tag"
                onChange={(event) => setDraftTag(event.target.value)}
              />
              <datalist id={tagListId}>
                {availableTags.map((tag) => (
                  <option key={tag.id} value={tag.name} />
                ))}
              </datalist>
            </form>
          </div>
        </section>

        {showSimilar ? (
          <section className="ds-sec ds-sec--similar">
            <h2>
              Similar
              {similarCount !== null ? (
                <span className="mono">{similarCount}</span>
              ) : null}
            </h2>

            {slots?.compare}

            {similar.status === "loading" || similar.status === "idle" ? (
              <p className="ds-empty">Finding…</p>
            ) : null}
            {similar.status === "unavailable" ? (
              <p className="ds-empty">{similar.reason}</p>
            ) : null}
            {similar.status === "empty" ? (
              <p className="ds-empty">Nothing close yet</p>
            ) : null}
            {similar.status === "ready" ? (
              <ul className="ds-sims">
                {similar.matches.map((match) => (
                  <SimilarRow
                    key={match.fileId}
                    match={match}
                    onOpenFile={onOpenFile}
                  />
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        <section className="ds-sec ds-sec--used">
          <h2>Used in</h2>
          <ul className="ds-use">
            {collections.map((collection) => (
              <li key={collection.id}>
                <span className="ds-use-name">{collection.name}</span>
                <span className="ds-use-kind mono">collection</span>
              </li>
            ))}
            {collections.length === 0 ? (
              <li className="ds-empty">Not filed anywhere yet</li>
            ) : null}
          </ul>
        </section>
      </div>
    </aside>
  );
}
