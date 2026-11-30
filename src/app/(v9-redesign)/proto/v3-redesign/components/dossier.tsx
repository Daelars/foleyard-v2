"use client";

// PROTOTYPE ONLY — the per-asset dossier, not a chat. One decision unit opened
// up: waveform, capture metadata, tag provenance, suggested tags, similar
// sounds, and a persistent action bar whose primary verb is Settle.

import { useEffect, useState } from "react";
import type { RefObject } from "react";
import {
  AlertTriangle,
  Bookmark,
  ChevronDown,
  Clock,
  CornerUpLeft,
  Copy,
  ExternalLink,
  Folder,
  Pause,
  Play,
  Tag,
} from "lucide-react";

import {
  COLLECTIONS,
  assetById,
  formatClock,
  relativeSentence,
  untilLabel,
  type Asset,
  type RunSeed,
} from "../fixtures";
import type { InboxApi, InboxRow, RunView } from "../use-inbox";
import { isFavorite, isOnShelf } from "../use-inbox";
import { Kbd, OriginLabel, ReasonChip, SnoozeMenu } from "./ui";
import { Artwork, toneVars } from "./artwork";
import { SettleMenu, ActionsMenu } from "./settle-menu";
import { Waveform } from "./waveform";

export type Playback = {
  id: string | null;
  position: number;
  playing: boolean;
  toggle: () => void;
  seek: (fraction: number) => void;
};

export function ActionBar({
  row,
  api,
  onOpenInLibrary,
}: {
  row: InboxRow;
  api: InboxApi;
  onOpenInLibrary: (assetId: string) => void;
}) {
  const [settleOpen, setSettleOpen] = useState(false);
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const state = row.decision.state;
  const isRun = row.kind === "run";

  if (state === "settled") {
    const settledAsset = row.asset;
    return (
      <div className="fy-actionbar" role="group" aria-label="Settled actions">
        <button
          type="button"
          className="fy-btn fy-btn--primary"
          onClick={() => api.reopen(row.key)}
        >
          <CornerUpLeft aria-hidden />
          Reopen
        </button>
        {settledAsset ? (
          <button
            type="button"
            className="fy-btn"
            onClick={() => onOpenInLibrary(settledAsset.id)}
          >
            <ExternalLink aria-hidden />
            Open in Library
          </button>
        ) : null}
        <span className="fy-actionbar-spacer" />
        <span className="fy-actionbar-hint mono">
          Reopening puts it back at the top of Needs you
        </span>
      </div>
    );
  }

  if (state === "later") {
    const wakeIn = (row.decision.snoozeUntil ?? api.clock) - api.clock;
    return (
      <div className="fy-actionbar" role="group" aria-label="Snoozed actions">
        <button
          type="button"
          className="fy-btn fy-btn--primary"
          onClick={() => api.wake(row.key)}
        >
          <Clock aria-hidden />
          Wake now
        </button>
        <div className="fy-split">
          <button
            type="button"
            className="fy-btn"
            aria-haspopup="menu"
            aria-expanded={settleOpen}
            onClick={() => setSettleOpen((open) => !open)}
          >
            Settle
            <ChevronDown aria-hidden />
          </button>
          <SettleMenu
            open={settleOpen}
            onClose={() => setSettleOpen(false)}
            suggestions={row.suggestions}
            run={isRun}
            onPick={(outcome, detail) => api.settle(row.key, outcome, detail)}
          />
        </div>
        <div className="fy-split">
          <button
            type="button"
            className="fy-btn"
            aria-haspopup="menu"
            aria-expanded={snoozeOpen}
            onClick={() => setSnoozeOpen((open) => !open)}
          >
            <Clock aria-hidden />
            Snooze again
          </button>
          <SnoozeMenu
            open={snoozeOpen}
            onClose={() => setSnoozeOpen(false)}
            onPick={(seconds, label) =>
              api.snoozePreset(row.key, seconds, label)
            }
          />
        </div>
        <span className="fy-actionbar-spacer" />
        <span className="fy-actionbar-hint mono">
          Wakes {untilLabel(wakeIn)} · or wake it now
        </span>
      </div>
    );
  }

  const runId = row.run?.id;
  return (
    <div className="fy-actionbar" role="group" aria-label="Decisions">
      <span className="fy-actions">
        <button
          type="button"
          className="fy-btn fy-actions-btn"
          aria-haspopup="menu"
          aria-expanded={actionsOpen}
          onClick={() => setActionsOpen((open) => !open)}
        >
          Actions
          <ChevronDown aria-hidden />
        </button>
        <ActionsMenu
          open={actionsOpen}
          onClose={() => setActionsOpen(false)}
          run={isRun}
          onPick={(outcome, detail) => api.settle(row.key, outcome, detail)}
          onSnooze={(seconds, label) => api.snoozePreset(row.key, seconds, label)}
          onRetry={runId ? () => api.retryRun(runId) : undefined}
        />
      </span>

      {isRun ? null : (
        <>
          <button
            type="button"
            className="fy-btn"
            onClick={() => api.settle(row.key, "favorited")}
          >
            Favorite
          </button>
          <button
            type="button"
            className="fy-btn"
            disabled={row.suggestions.length === 0}
            onClick={() => api.settle(row.key, "tagged")}
          >
            <Tag aria-hidden />
            Apply tag
          </button>
        </>
      )}

      <span className="fy-actionbar-spacer" />
      <span className="fy-actionbar-hint mono">
        <Kbd>S</Kbd> shelve <Kbd>F</Kbd> favorite <Kbd>X</Kbd> dismiss · undo 5s
      </span>
    </div>
  );
}

export function LibraryActionBar({
  row,
  api,
}: {
  row: InboxRow;
  api: InboxApi;
}) {
  const asset = row.asset;
  if (!asset) return null;
  const mods = api.mods[asset.id];
  const favorite = isFavorite(asset, mods);
  const shelved = isOnShelf(asset, mods);
  const firstSuggestion = row.suggestions[0];

  return (
    <div className="fy-actionbar" role="group" aria-label="Library actions">
      <button
        type="button"
        className="fy-btn fy-btn--primary"
        onClick={() => api.patchAsset(asset.id, { onShelf: !shelved })}
      >
        <Bookmark aria-hidden />
        {shelved ? "Remove from shelf" : "Shelve"}
      </button>
      <button
        type="button"
        className="fy-btn"
        aria-pressed={favorite}
        onClick={() => api.patchAsset(asset.id, { favorite: !favorite })}
      >
        {favorite ? "Unfavorite" : "Favorite"}
      </button>
      <button
        type="button"
        className="fy-btn"
        disabled={!firstSuggestion}
        title={
          firstSuggestion
            ? `Attach #${firstSuggestion}`
            : "No filename suggestions on this file"
        }
        onClick={() =>
          firstSuggestion &&
          api.patchAsset(asset.id, {
            addedTags: [{ name: firstSuggestion, origin: "manual" }],
          })
        }
      >
        <Tag aria-hidden />
        {firstSuggestion ? `Apply #${firstSuggestion}` : "Apply tag"}
      </button>
      <button
        type="button"
        className="fy-btn"
        onClick={() => api.patchAsset(asset.id, { collection: COLLECTIONS[0].name })}
      >
        <Folder aria-hidden />
        File to {COLLECTIONS[0].name}
      </button>
      <span className="fy-actionbar-spacer" />
      <span className="fy-actionbar-hint mono">
        Library changes are session-only · undo in Inbox
      </span>
    </div>
  );
}

function RunDossier({
  row,
  seed,
  run,
  api,
}: {
  row: InboxRow;
  seed: RunSeed;
  run: RunView | undefined;
  api: InboxApi;
}) {
  const failed = Math.max(0, Math.min(seed.total, Math.round((run?.progress ?? 53) * seed.total / 100)));
  const deferred = ["a-gate-01", "a-glass-01", "a-thunder-02"]
    .map((id) => assetById(id))
    .filter((asset): asset is Asset => Boolean(asset));
  const pct = Math.round(run?.progress ?? 53);

  return (
    <>
      <div className="fy-dossier-scroll">
        <header className="fy-dos-head">
          <div className="fy-dos-crumbs mono">
            <span>Tools</span>
            <span className="fy-dos-sep">/</span>
            <span>{seed.tool}</span>
            <span className="fy-dos-spacer" />
            <span className="fy-dos-state" data-state="failed">
              Run failed
            </span>
          </div>
          <h2 className="fy-dos-title">{seed.label}</h2>
          <div className="fy-dos-sub mono">
            {seed.detail} · {seed.total.toLocaleString()} items ·{" "}
            {formatClock(run?.elapsed ?? 0)} elapsed
          </div>
          <div className="fy-chips">
            <ReasonChip reason="failed" />
            <span className="fy-chip fy-chip--quiet">
              Returned {relativeSentence(api.clock - row.decision.returnedAt)}
            </span>
          </div>
        </header>

        <section className="fy-fail" aria-label="Failure detail">
          <div className="fy-fail-head">
            <AlertTriangle aria-hidden className="fy-fail-icon" />
            <div>
              <h3>Destination locked</h3>
              <p>
                The pack stopped at {pct}% and handed itself back to Needs you.
                No files were deleted; the partial zip was discarded.
              </p>
            </div>
          </div>
          <dl className="fy-fail-stats">
            <div>
              <dt>Walked</dt>
              <dd className="mono">
                {failed.toLocaleString()} / {seed.total.toLocaleString()}
              </dd>
            </div>
            <div>
              <dt>Affected</dt>
              <dd className="mono">{seed.failedItems ?? 0} files</dd>
            </div>
            <div>
              <dt>Output</dt>
              <dd className="mono">discarded</dd>
            </div>
            <div>
              <dt>Elapsed</dt>
              <dd className="mono">{formatClock(run?.elapsed ?? 0)}</dd>
            </div>
          </dl>
          <div className="fy-log" role="log" aria-label="Run log">
            <p>
              <span className="mono">00:00</span> started —{" "}
              {seed.total.toLocaleString()} items queued
            </p>
            <p>
              <span className="mono">{formatClock(seed.durationSec * 0.5)}</span>{" "}
              writing entries {Math.round(seed.total * 0.3)}–
              {Math.round(seed.total * 0.65)}
            </p>
            <p>
              <span className="mono">{formatClock(run?.elapsed ?? 0)}</span>{" "}
              {seed.failedItems ?? 0} files deferred — destination locked
            </p>
            <p className="fy-log-error">
              <span className="mono">{formatClock(run?.elapsed ?? 0)}</span>{" "}
              aborted — handed back to Needs you
            </p>
          </div>
        </section>

        <div className="fy-dos-cols fy-dos-cols--one">
          <section className="fy-dos-panel" aria-label="Deferred files">
            <h3>
              Deferred files <span className="mono">{deferred.length}</span>
            </h3>
            <ul className="fy-deferred">
              {deferred.map((asset) => (
                <li key={asset.id}>
                  <Waveform peaks={asset.peaks} bars={24} height={18} dim />
                  <button
                    type="button"
                    onClick={() => api.openRow(asset.id)}
                    className="fy-deferred-name"
                  >
                    {asset.filename}
                  </button>
                  <span className="fy-mono-note mono">locked</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}

export function Dossier({
  api,
  row,
  playback,
  mode = "inbox",
  onOpenAsset,
  snoozeSignal,
  focusRef,
}: {
  api: InboxApi;
  row: InboxRow;
  playback: Playback;
  mode?: "inbox" | "library";
  onOpenAsset: (assetId: string) => void;
  snoozeSignal: number;
  focusRef: RefObject<HTMLDivElement | null>;
}) {
  const [snoozeOpen, setSnoozeOpen] = useState(false);

  useEffect(() => {
    if (snoozeSignal > 0) setSnoozeOpen(true);
  }, [snoozeSignal]);

  const runView =
    row.kind === "run" && row.run
      ? api.runs.find((candidate) => candidate.seed.id === row.run?.id)
      : undefined;

  const asset = row.asset;
  const inLibrary = mode === "library";

  const applyTag = (name?: string) => {
    if (!asset) return;
    if (inLibrary) {
      const tag = name ? name.replace(/^#/, "") : row.suggestions[0];
      if (!tag) return;
      api.patchAsset(asset.id, { addedTags: [{ name: tag, origin: "manual" }] });
      return;
    }
    api.settle(row.key, "tagged", name);
  };

  const fileTo = (collection: string) => {
    if (!asset) return;
    if (inLibrary) {
      api.patchAsset(asset.id, { collection });
      return;
    }
    api.settle(row.key, "filed", collection);
  };

  const isPlaying = Boolean(asset && playback.id === asset.id && playback.playing);
  const position = asset && playback.id === asset.id ? playback.position : 0;
  const progress = asset && asset.durationSec > 0 ? position / asset.durationSec : 0;
  const returned = relativeSentence(api.clock - row.decision.returnedAt);

  return (
    <section
      className="fy-dossier"
      aria-label={asset ? `Dossier: ${asset.filename}` : "Run dossier"}
      tabIndex={-1}
      ref={focusRef}
    >
      {row.kind === "run" && row.run ? (
        <RunDossier row={row} seed={row.run} run={runView} api={api} />
      ) : (
        <>
          <div className="fy-dossier-scroll">
            <header className="fy-dos-head">
              <div className="fy-dos-crumbs">
                <span>{asset?.folder}</span>
                <span className="fy-dos-sep">/</span>
                <span className="fy-dos-root">{asset?.rootId}</span>
                <span className="fy-dos-spacer" />
                {row.decision.state === "needs" ? (
                  <span className="fy-dos-state">Returned {returned}</span>
                ) : row.decision.state === "later" ? (
                  <span className="fy-dos-state">
                    Snoozed · wakes{" "}
                    {untilLabel((row.decision.snoozeUntil ?? api.clock) - api.clock)}
                  </span>
                ) : row.decision.state === "settled" ? (
                  <span className="fy-dos-state">
                    Settled {relativeSentence(api.clock - (row.decision.settledAt ?? 0))}
                  </span>
                ) : (
                  <span className="fy-dos-state fy-dos-state--quiet">
                    Not in the queue
                  </span>
                )}
              </div>
              <h2 className="fy-dos-title">{asset?.filename}</h2>
              <div className="fy-chips">
                {row.decision.reasons.map((reason) => (
                  <ReasonChip
                    key={reason}
                    reason={reason}
                    count={reason === "suggested" ? row.suggestions.length : undefined}
                  />
                ))}
                {asset?.duplicateOf ? (
                  <button
                    type="button"
                    className="fy-chip fy-chip--link"
                    onClick={() => onOpenAsset(asset.duplicateOf!)}
                  >
                    <Copy aria-hidden />
                    Duplicate of {assetById(asset.duplicateOf)?.filename ?? "another file"}
                  </button>
                ) : null}
              </div>
            </header>

            <section
              className="fy-dos-wavecard"
              aria-label="Waveform"
              style={asset ? toneVars(asset) : undefined}
            >
              <div className="fy-dos-wavehead">
                <button
                  type="button"
                  className="fy-dos-play"
                  aria-label={isPlaying ? "Pause audition" : "Audition this sound"}
                  aria-pressed={isPlaying}
                  onClick={playback.toggle}
                >
                  {isPlaying ? <Pause aria-hidden /> : <Play aria-hidden />}
                </button>
                <div>
                  <div className="fy-dos-time mono">
                    {formatClock(position)}
                    <span className="fy-dos-sep"> / </span>
                    {formatClock(asset?.durationSec ?? 0)}
                  </div>
                  <div className="fy-dos-wavelabel">
                    {isPlaying ? "Auditioning" : "Space to audition"}
                  </div>
                </div>
                <span className="fy-dos-spacer" />
                <span className="fy-dos-wavelabel mono">{asset?.format}</span>
              </div>
              <Waveform
                peaks={asset?.peaks ?? []}
                progress={progress}
                duration={asset?.durationSec}
                bars={150}
                height={116}
                onSeek={playback.seek}
                label="Scrub this sound"
              />
              <div className="fy-dos-spec">
                <span>
                  <b>{asset?.format}</b>
                </span>
                <span>{asset?.sampleRate}</span>
                <span>{asset?.bitDepth}</span>
                <span>{asset?.channels}</span>
                <span>{asset?.size}</span>
                <span className="fy-dos-spacer" />
                <span className="fy-dos-wavelabel">{asset?.addedLabel}</span>
              </div>
            </section>

            <div className="fy-dos-cols">
              <section className="fy-dos-panel" aria-label="Tags and provenance">
                <h3>
                  Tags <span className="mono">{row.tags.length}</span>
                </h3>
                {row.tags.length === 0 ? (
                  <p className="fy-dos-copy fy-dos-copy--muted">
                    No tags yet. That is why this sound is here.
                  </p>
                ) : (
                  <ul className="fy-tag-list">
                    {row.tags.map((tag) => (
                      <li key={`${tag.name}-${tag.origin}`}>
                        <span className="fy-tag-name">#{tag.name}</span>
                        <OriginLabel
                          origin={tag.origin}
                          confidence={tag.confidence}
                        />
                      </li>
                    ))}
                  </ul>
                )}

                <h4 className="fy-dos-h4">Suggested</h4>
                {row.suggestions.length === 0 ? (
                  <p className="fy-dos-copy fy-dos-copy--muted">
                    No open suggestions.
                  </p>
                ) : (
                  <div className="fy-suggest-list">
                    {row.suggestions.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        className="fy-suggest"
                        title={
                          inLibrary
                            ? `Attach #${suggestion}`
                            : "Apply this tag and settle as Tagged (undoable)"
                        }
                        onClick={() => applyTag(`#${suggestion}`)}
                      >
                        <Tag aria-hidden />#{suggestion}
                      </button>
                    ))}
                  </div>
                )}

                <h4 className="fy-dos-h4">Filed to</h4>
                <div className="fy-dos-filed">
                  {COLLECTIONS.map((collection) => (
                    <button
                      key={collection.id}
                      type="button"
                      className="fy-mini-btn"
                      data-active={
                        asset?.collections.includes(collection.name) ||
                        api.mods[asset?.id ?? ""]?.collection === collection.name
                          ? "true"
                          : "false"
                      }
                      onClick={() => fileTo(collection.name)}
                    >
                      <Folder aria-hidden />
                      {collection.name}
                    </button>
                  ))}
                </div>
              </section>

              <section className="fy-dos-panel" aria-label="Similar sounds">
                <h3>
                  Sounds like this{" "}
                  <span className="mono">{asset?.neighbors.length ?? 0}</span>
                </h3>
                <ul className="fy-neighbors">
                  {(asset?.neighbors ?? []).map((neighbor) => {
                    const target = assetById(neighbor.assetId);
                    if (!target) return null;
                    return (
                      <li key={neighbor.assetId}>
                        <button
                          type="button"
                          className="fy-neighbor"
                          onClick={() => onOpenAsset(neighbor.assetId)}
                        >
                          <span className="fy-neighbor-wave" aria-hidden>
                            <Artwork asset={target} variant="neighbor" />
                          </span>
                          <span className="fy-neighbor-body">
                            <span className="fy-neighbor-name">
                              {target.filename}
                            </span>
                            <span className="fy-neighbor-note">
                              {neighbor.note}
                            </span>
                          </span>
                          <span className="fy-neighbor-score mono">
                            {neighbor.score.toFixed(2)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </div>
          </div>
          {!inLibrary && row.decision.state === "needs" ? (
            <SnoozeMenu
              open={snoozeOpen}
              align="end"
              className="fy-menu--dock"
              onClose={() => setSnoozeOpen(false)}
              onPick={(seconds, label) =>
                api.snoozePreset(row.key, seconds, label)
              }
            />
          ) : null}
        </>
      )}
    </section>
  );
}
