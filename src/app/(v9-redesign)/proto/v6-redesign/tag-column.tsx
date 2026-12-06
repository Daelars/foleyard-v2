"use client";

// PROTOTYPE ONLY — `/p/foleyard/v6-redesign`.
//
// The Auto Tag column: v2's, unchanged in everything the owner reads — the 36px
// one-line rows, the 18px waveform, the detail opening in place with its meters,
// values and ✓/✗ (weakest first), and the shelves pinned to the base. What
// changes is the tail: a row states why it is here, the way T3's sidebar does —
// a 12px icon and a short coloured word, with the age after it — and that tail
// yields to the row's hover actions instead of sitting beside them.
//
// The status is derived, never stored: Duplicate (the asset carries
// `duplicateOf`), then Suggested N (proposals still pending), then Untagged (no
// proposals at all) — v5's order, minus Failed, because the run model has no
// per-file failure to report.

import { useState } from "react";
import type { ReactNode } from "react";
import {
  AlarmClock,
  Check,
  Clock,
  Copy,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  SquarePen,
  Tag,
  X,
} from "lucide-react";

import { toneFor } from "../v3-redesign/components/artwork";
import { Waveform } from "../v3-redesign/components/waveform";
import {
  formatClock,
  relativeTime,
  untilLabel,
  type Asset,
} from "../v3-redesign/fixtures";
import { pendingCount, type TagFile, type TagRunApi } from "../sidebar/auto-tag/tag-model";
import { Shelf } from "../sidebar/auto-tag-v2/column";

/** 18px is the reference's icon slot, not an artwork tile. */
export function Glyph({ asset }: { asset: Asset }) {
  const tone = toneFor(asset);
  return (
    <span
      className="t3-glyph"
      style={{ background: tone.bg, color: tone.ink }}
      aria-hidden
    >
      <Waveform peaks={asset.peaks} bars={5} height={9} dim />
    </span>
  );
}

export function ageOf(clock: number, file: TagFile): string {
  return relativeTime(Math.max(0, clock - file.arrivedAt));
}

export type RowStatus = {
  tone: "suggested" | "needs";
  label: string;
  icon: ReactNode;
};

/** Duplicate first (a fact about the file), then pending work, then no signal. */
export function statusOf(file: TagFile): RowStatus | null {
  if (file.asset.duplicateOf) {
    return {
      tone: "suggested",
      label: "Duplicate",
      icon: <Copy aria-hidden />,
    };
  }

  const pending = pendingCount(file);
  if (pending > 0) {
    return {
      tone: "suggested",
      label: pending > 1 ? `Suggested ${pending}` : "Suggested",
      icon: <Sparkles aria-hidden />,
    };
  }

  if (file.tier === "none") {
    return { tone: "needs", label: "Untagged", icon: <Tag aria-hidden /> };
  }

  // Every proposal decided without closing the file: nothing left to say here.
  return null;
}

export function TagColumn({
  run,
  footer,
  onNotice,
}: {
  run: TagRunApi;
  /** Replaces the default footer when the column lives inside an app shell. */
  footer?: ReactNode;
  /** Reports the undo notice so a shell can show it somewhere else. */
  onNotice?: (text: string | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [openKey, setOpenKey] = useState<string | null>(null);
  // No timer: the run clock is the clock. A notice is visible for five seconds
  // of run time, the same window the reference gives Undo.
  const [notice, setNotice] = useState<{ text: string; at: number } | null>(null);

  const needle = query.trim().toLowerCase();
  const visible = needle
    ? run.review.filter(
        (file) =>
          file.asset.filename.toLowerCase().includes(needle) ||
          file.proposals.some((proposal) => proposal.name.includes(needle)),
      )
    : run.review;

  const act = (text: string, action: () => void) => {
    action();
    setNotice({ text, at: run.clock });
    onNotice?.(text);
  };

  const noticeLive = notice !== null && run.clock - notice.at < 5;

  return (
    <div className="t3-col">
      <header className="t3-head">
        <label className="t3-search">
          <Search aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search"
            aria-label="Search files and tags"
          />
        </label>
        <button type="button" className="t3-head-btn" aria-label="Run Auto Tag">
          <SquarePen aria-hidden />
        </button>
      </header>

      <div className="t3-body">
        <div className="t3-rows">
          <ul className="t3-list">
            {visible.map((file) => (
              <Row
                key={file.key}
                run={run}
                file={file}
                open={openKey === file.key}
                onToggle={() =>
                  setOpenKey((current) => (current === file.key ? null : file.key))
                }
                onAct={act}
              />
            ))}
          </ul>
          {visible.length === 0 ? (
            <p className="t3-empty">
              {needle ? "No files match." : "Nothing to review. The run is done."}
            </p>
          ) : null}
        </div>

        {/* The shelves are pinned to the base. The reference puts them at the
            end of the same scroll, which only works while the list is short;
            at eighteen files they would never be seen. */}
        <div className="t3-shelves">
          <Shelf label="Tagging" total={run.counts.tagging}>
            {run.tagging.map((file) => (
              <li className="t3-row" key={file.key}>
                <div className="t3-row-main t3-row-main--static">
                  <Glyph asset={file.asset} />
                  <span className="t3-name">{file.asset.filename}</span>
                  <span className="t3-live" aria-hidden />
                  <span className="t3-time mono">
                    {formatClock(Math.min(run.clock, 18))}
                  </span>
                </div>
              </li>
            ))}
          </Shelf>

          <Shelf label="Snoozed" total={run.counts.snoozed}>
            {run.snoozed.map((file) => (
              <li className="t3-row" key={file.key} data-slim="true">
                <div className="t3-row-main">
                  <span className="t3-glyph t3-glyph--dim" aria-hidden />
                  <span className="t3-name t3-name--dim">{file.asset.filename}</span>
                  <span className="t3-time t3-time--info mono">
                    {untilLabel((file.snoozeUntil ?? run.clock) - run.clock)}
                  </span>
                  <span className="t3-actions">
                    <button
                      type="button"
                      className="t3-act"
                      aria-label={`Wake ${file.asset.filename}`}
                      onClick={() =>
                        act(`Woke ${file.asset.filename}`, () =>
                          run.unsnoozeFile(file.key),
                        )
                      }
                    >
                      <AlarmClock aria-hidden />
                    </button>
                  </span>
                </div>
              </li>
            ))}
          </Shelf>

          <Shelf label="Settled" total={run.counts.accepted + run.counts.skipped}>
            {[...run.accepted, ...run.skipped].map((file) => (
              <li className="t3-row" key={file.key} data-slim="true">
                <div className="t3-row-main">
                  <span className="t3-glyph t3-glyph--dim" aria-hidden />
                  <span className="t3-name t3-name--dim">{file.asset.filename}</span>
                  <span className="t3-time mono">
                    {file.state === "skipped" ? "skipped" : "accepted"}
                  </span>
                  <span className="t3-actions">
                    <button
                      type="button"
                      className="t3-act"
                      aria-label={`Reopen ${file.asset.filename}`}
                      onClick={() =>
                        act(`Reopened ${file.asset.filename}`, () =>
                          run.reopenFile(file.key),
                        )
                      }
                    >
                      <RotateCcw aria-hidden />
                    </button>
                  </span>
                </div>
              </li>
            ))}
          </Shelf>
        </div>
      </div>

      {footer ? (
        <footer className="t3-foot">{footer}</footer>
      ) : (
        <footer className="t3-foot">
          <span className="t3-undo" data-visible={noticeLive} role="status">
            {notice ? (
              <>
                <span>{notice.text}</span>
                <button
                  type="button"
                  className="t3-undo-btn"
                  onClick={() => {
                    run.undoLast();
                    setNotice(null);
                    onNotice?.(null);
                  }}
                >
                  Undo
                </button>
              </>
            ) : null}
          </span>
          <span className="t3-foot-gap" aria-hidden />
          <button type="button" className="t3-head-btn" aria-label="Settings">
            <Settings aria-hidden />
          </button>
        </footer>
      )}
    </div>
  );
}

/**
 * The file's ✓: accept whatever is still pending. A ✗ already pressed stands,
 * so `acceptFile` (which accepts every proposal) is used only when there is
 * none; otherwise the pending tags are accepted one by one and the model closes
 * the file on the last.
 */
function acceptPending(run: TagRunApi, file: TagFile) {
  if (!file.proposals.some((proposal) => proposal.decision === "rejected")) {
    run.acceptFile(file.key);
    return;
  }
  for (const proposal of file.proposals) {
    if (proposal.decision === "pending") run.acceptTag(file.key, proposal.id);
  }
}

function Row({
  run,
  file,
  open,
  onToggle,
  onAct,
}: {
  run: TagRunApi;
  file: TagFile;
  open: boolean;
  onToggle: () => void;
  onAct: (text: string, action: () => void) => void;
}) {
  const active = run.focusKey === file.key;
  const status = statusOf(file);
  const pending = pendingCount(file);
  const proposals = [...file.proposals].sort(
    (a, b) => a.confidence - b.confidence,
  );

  return (
    <li className="t3-row v6-row" data-active={active} data-open={open}>
      <button
        type="button"
        className="t3-row-main v6-head"
        aria-current={active ? "true" : undefined}
        aria-expanded={open}
        onClick={() => {
          run.setFocusKey(file.key);
          onToggle();
        }}
      >
        <Glyph asset={file.asset} />
        <span className="t3-name">{file.asset.filename}</span>
        {open ? null : (
          <span className="v6-meta">
            {status ? (
              <span className="v6-state" data-tone={status.tone}>
                {status.icon}
                {status.label}
              </span>
            ) : null}
            <span className="t3-time mono">{ageOf(run.clock, file)}</span>
          </span>
        )}
      </button>

      {/* Open, the file's yes sits beside its name instead of behind a hover. */}
      <span className={open ? "v6-acts" : "t3-actions"}>
        {!open || pending > 0 ? (
          <button
            type="button"
            className="t3-act"
            aria-label={`Accept ${file.asset.filename}`}
            title={open ? "Accept every tag still pending" : "Accept every tag"}
            onClick={() =>
              onAct(`Accepted ${file.asset.filename}`, () =>
                acceptPending(run, file),
              )
            }
          >
            <Check aria-hidden />
          </button>
        ) : null}
        <button
          type="button"
          className="t3-act"
          aria-label={`Snooze ${file.asset.filename}`}
          title="Snooze 30m"
          onClick={() => onAct("Snoozed for 30m", () => run.snoozeFile(file.key))}
        >
          <Clock aria-hidden />
        </button>
      </span>

      {open ? <Detail run={run} file={file} proposals={proposals} /> : null}
    </li>
  );
}

/**
 * The row opened. Proposals are meters, weakest first — the ones worth reading
 * are at the top — and each carries its own accept and reject, so the detail is
 * where the work happens rather than a card you can only look at.
 */
export function Detail({
  run,
  file,
  proposals,
}: {
  run: TagRunApi;
  file: TagFile;
  proposals: TagFile["proposals"];
}) {
  return (
    <div className="t3-detail">
      <ul className="t3-props">
        {proposals.map((proposal) => (
          <li key={proposal.id} className="t3-prop" data-decision={proposal.decision}>
            <span className="t3-prop-name">{proposal.name}</span>
            <span className="t3-meter" aria-hidden>
              <i
                data-band={
                  proposal.confidence >= 0.85
                    ? "high"
                    : proposal.confidence >= 0.6
                      ? "mid"
                      : "low"
                }
                style={{ width: `${Math.max(6, proposal.confidence * 100)}%` }}
              />
            </span>
            <span className="t3-prop-conf mono">
              {proposal.confidence.toFixed(2)}
            </span>
            <span className="t3-prop-actions">
              <button
                type="button"
                aria-label={`Accept ${proposal.name}`}
                onClick={() => run.acceptTag(file.key, proposal.id)}
              >
                <Check aria-hidden />
              </button>
              <button
                type="button"
                aria-label={`Reject ${proposal.name}`}
                onClick={() => run.rejectTag(file.key, proposal.id)}
              >
                <X aria-hidden />
              </button>
            </span>
          </li>
        ))}
        {proposals.length === 0 ? (
          <li className="t3-prop t3-prop--none">No proposals for this file.</li>
        ) : null}
      </ul>
    </div>
  );
}
