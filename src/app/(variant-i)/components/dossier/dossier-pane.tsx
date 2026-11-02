"use client";

// The dossier: the library's file detail pane. It opens for the selected row
// and renders real library data only — identity and technical fields from
// `/api/files`, tags and their origins, collection membership, waveform peaks,
// the existing similar-sounds command, and the existing context-menu
// contributions.
//
// This is the V8 redesign's v4 "dossier, variant C (Mixed)" layout: the tone
// sleeve with the filename inside, then full-width panels. The analysis
// workbench (peak/LUFS, regions, gain, blind A/B) is not implemented here;
// `slots` is the empty-safe seam the analysis branch plugs into.

import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  Ellipsis,
  Heart,
  Pause,
  Play,
  Plus,
  Trash2,
  X,
} from "lucide-react";

import { TagOriginMark } from "@/components/FileTable/tag-origin-mark";
import {
  ConfirmInline,
  Menu,
  MenuItem,
  MenuSeparator,
} from "@/components/variant-i";
import { Waveform } from "@/components/ui/waveform";
import { useWaveformPeaks } from "@/components/AudioPlayer/use-waveform-peaks";
import { formatDuration } from "@/lib/format";
import type { V2ResolvedContribution } from "@yard-core";

import type {
  FileCollectionRecord,
  FileRecord,
  TagRecord,
} from "@/app/library/types";
import {
  findSimilarSounds,
  SIMILAR_IDLE,
  type SimilarSoundsState,
} from "./similar";

import "./dossier.css";

/**
 * Slots owned by the dossier analysis branch (feat/v8-dossier-analysis).
 * Every slot is optional and renders nothing when omitted.
 */
export type DossierSlots = {
  /** Peak + LUFS readout, under the sleeve. */
  levels?: ReactNode;
  /** Saved regions list, under the level readout. */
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
  onToggleFavorite: (id: string) => Promise<void>;
  onToggleTag: (fileId: string, tagId: string) => Promise<unknown> | unknown;
  /** Open another file's dossier (similar list). */
  onOpenFile: (fileId: string) => void;
  onRemoveFile: (file: FileRecord) => Promise<void>;
  /** Resolved `file-context-menu` contributions for this file. */
  v2Items?: V2ResolvedContribution[];
  onV2Command?: (item: V2ResolvedContribution) => void;
  /** Auto Tag is enabled and its similarity command is available. */
  similarEnabled?: boolean;
  slots?: DossierSlots;
};

const TONES = [
  { bg: "hsl(14 52% 22%)", ink: "hsl(14 62% 84%)" },
  { bg: "hsl(202 42% 20%)", ink: "hsl(198 58% 84%)" },
  { bg: "hsl(263 34% 23%)", ink: "hsl(265 58% 86%)" },
  { bg: "hsl(96 28% 19%)", ink: "hsl(96 42% 82%)" },
  { bg: "hsl(34 40% 21%)", ink: "hsl(36 58% 84%)" },
];

/** Stable folder tone for the sleeve; content, not chrome. */
function toneStyle(file: FileRecord): CSSProperties {
  let hash = 0;
  const source = file.directory ?? file.path;
  for (let index = 0; index < source.length; index += 1) {
    hash = (hash * 31 + source.charCodeAt(index)) | 0;
  }
  const tone = TONES[Math.abs(hash) % TONES.length];
  return {
    "--ds-tone-bg": tone.bg,
    "--ds-tone-ink": tone.ink,
  } as CSSProperties;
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
  return `${channels} ch`;
}

function splitFilename(filename: string): { stem: string; ext: string } {
  const dot = filename.lastIndexOf(".");
  if (dot <= 0) return { stem: filename, ext: "" };
  return { stem: filename.slice(0, dot), ext: filename.slice(dot) };
}

function SimilarPanel({
  state,
  onOpenFile,
}: {
  state: SimilarSoundsState;
  onOpenFile: (fileId: string) => void;
}) {
  const count = state.status === "ready" ? state.matches.length : null;
  return (
    <section className="ds-sec">
      <h2>
        Similar
        {count !== null ? <span className="mono">{count}</span> : null}
      </h2>

      {state.status === "loading" || state.status === "idle" ? (
        <p className="ds-empty">Finding…</p>
      ) : null}
      {state.status === "unavailable" ? (
        <p className="ds-empty">{state.reason}</p>
      ) : null}
      {state.status === "empty" ? (
        <p className="ds-empty">Nothing close</p>
      ) : null}
      {state.status === "ready" ? (
        <ul className="ds-sims">
          {state.matches.map((match) => (
            <li key={match.fileId}>
              <button
                type="button"
                className="ds-sim"
                onClick={() => onOpenFile(match.fileId)}
                title={match.filename}
              >
                <span className="ds-sim-name">{match.filename}</span>
                <span className="ds-sim-score mono">
                  {Math.round(match.score * 100)}%
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function DossierActions({
  file,
  items,
  onToggleFavorite,
  onRemoveFile,
  onV2Command,
}: {
  file: FileRecord;
  items: V2ResolvedContribution[];
  onToggleFavorite: (id: string) => Promise<void>;
  onRemoveFile: (file: FileRecord) => Promise<void>;
  onV2Command?: (item: V2ResolvedContribution) => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (wrapRef.current && !wrapRef.current.contains(target)) {
        setOpen(false);
        setConfirmingRemove(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setConfirmingRemove(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="ds-more" ref={wrapRef}>
      <button
        type="button"
        className="ds-icon"
        aria-label="File actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Ellipsis aria-hidden />
      </button>

      {open ? (
        <div className="ds-pop" role="presentation">
          <Menu label={file.filename}>
            <MenuItem
              icon={<Heart />}
              checked={file.isFavorite}
              onClick={() => {
                setOpen(false);
                void onToggleFavorite(file.id);
              }}
            >
              {file.isFavorite ? "Unsave" : "Save to favorites"}
            </MenuItem>

            {items.length > 0 ? <MenuSeparator /> : null}
            {items.map((item) => {
              const availability = item.availability;
              const disabled = !availability.available;
              return (
                <MenuItem
                  key={item.key}
                  disabled={disabled}
                  title={
                    availability.available
                      ? `${item.title} · ${item.extensionName}`
                      : availability.reason
                  }
                  onClick={() => {
                    if (disabled) return;
                    setOpen(false);
                    onV2Command?.(item);
                  }}
                >
                  {item.title}
                </MenuItem>
              );
            })}

            <MenuSeparator />
            {confirmingRemove ? (
              <div className="ds-confirm">
                <ConfirmInline
                  verb="Remove"
                  onCancel={() => setConfirmingRemove(false)}
                  onConfirm={() => {
                    setConfirmingRemove(false);
                    setOpen(false);
                    void onRemoveFile(file);
                  }}
                />
              </div>
            ) : (
              <MenuItem
                danger
                icon={<Trash2 />}
                onClick={() => setConfirmingRemove(true)}
              >
                Remove from library
              </MenuItem>
            )}
          </Menu>
        </div>
      ) : null}
    </div>
  );
}

export function V3DossierPane({
  file,
  allTags,
  isPlaying = false,
  onTogglePlayback,
  onClose,
  onToggleFavorite,
  onToggleTag,
  onOpenFile,
  onRemoveFile,
  v2Items = [],
  onV2Command,
  similarEnabled = false,
  slots,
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
  const spec = [
    formatDuration(file.duration),
    file.format,
    formatSampleRate(file.sampleRate),
    formatChannels(file.channels),
    formatFileSize(file.fileSize),
  ].filter((value): value is string => Boolean(value));
  const collections: FileCollectionRecord[] = file.collections ?? [];
  const availableTags = allTags.filter(
    (tag) => !file.tags.some((attached) => attached.id === tag.id),
  );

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
        <div className="ds-sleeve" style={toneStyle(file)}>
          <h2 className="ds-sleeve-name">
            {stem}
            <span className="ds-ext">{ext}</span>
          </h2>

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
            <DossierActions
              key={file.id}
              file={file}
              items={v2Items}
              onToggleFavorite={onToggleFavorite}
              onRemoveFile={onRemoveFile}
              onV2Command={onV2Command}
            />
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

          <div className="ds-band">
            <Waveform
              data={peaks}
              height={104}
              barWidth={3}
              barGap={2}
              barRadius={2}
              barColor="rgba(255,255,255,0.72)"
              fadeEdges={false}
              aria-hidden="true"
            />
          </div>

          <div className="ds-sleeve-spec mono">
            {spec.map((value, index) => (
              <span key={`${index}-${value}`}>{value}</span>
            ))}
          </div>
        </div>

        {slots?.levels ? (
          <div className="ds-slot" data-dossier-slot="levels">
            {slots.levels}
          </div>
        ) : null}
        {slots?.regions ? (
          <div className="ds-slot" data-dossier-slot="regions">
            {slots.regions}
          </div>
        ) : null}

        <section className="ds-sec">
          <h2>
            Tags <span className="mono">{file.tags.length}</span>
          </h2>
          <div className="ds-chips">
            {file.tags.map((tag) => (
              <span
                key={tag.id}
                className="ds-chip"
                data-origin={tag.origin ?? "manual"}
              >
                <span className="ds-chip-name">{tag.name}</span>
                <TagOriginMark
                  origin={tag.origin}
                  confidence={tag.confidence}
                  className="ds-chip-origin"
                />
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
            ))}

            <form
              className="ds-tagadd"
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

        <section className="ds-sec">
          <h2>
            Collections <span className="mono">{collections.length}</span>
          </h2>
          {collections.length > 0 ? (
            <div className="ds-filed">
              {collections.map((collection) => (
                <span key={collection.id} className="ds-filed-chip">
                  {collection.name}
                </span>
              ))}
            </div>
          ) : (
            <p className="ds-empty">Not in a collection</p>
          )}
        </section>

        {slots?.compare ? (
          <div className="ds-slot" data-dossier-slot="compare">
            {slots.compare}
          </div>
        ) : null}

        {similarEnabled ? (
          <SimilarPanel state={similar} onOpenFile={onOpenFile} />
        ) : null}
      </div>
    </aside>
  );
}
