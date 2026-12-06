"use client";

// PROTOTYPE ONLY — `/p/foleyard/v6-redesign/dropdown`.
//
// The three variants share everything except the row that is open: the same
// 36px head line, the same search, the same shelves pinned to the base, the
// same footer. Only `renderRow` differs, so the comparison is about the
// dropdown and not about three different sidebars.

import { Fragment, useState } from "react";
import type { ReactNode } from "react";
import { AlarmClock, Check, Clock, RotateCcw, Search, Settings } from "lucide-react";

import { Glyph } from "../tag-column";
import { formatClock, untilLabel } from "../../v3-redesign/fixtures";
import { type TagFile, type TagRunApi } from "../../sidebar/auto-tag/tag-model";
import { Shelf } from "../../sidebar/auto-tag-v2/column";

export type RowArgs = {
  run: TagRunApi;
  file: TagFile;
  open: boolean;
  onToggle: () => void;
};

export function VariantColumn({
  run,
  renderRow,
}: {
  run: TagRunApi;
  renderRow: (row: RowArgs) => ReactNode;
}) {
  const [query, setQuery] = useState("");
  // Open on load: the thing being compared has to be on screen.
  const [openKey, setOpenKey] = useState<string | null>(
    () => run.review[0]?.key ?? null,
  );

  const needle = query.trim().toLowerCase();
  const visible = needle
    ? run.review.filter(
        (file) =>
          file.asset.filename.toLowerCase().includes(needle) ||
          file.proposals.some((proposal) => proposal.name.includes(needle)),
      )
    : run.review;

  const toggle = (key: string) => {
    run.setFocusKey(key);
    setOpenKey((current) => (current === key ? null : key));
  };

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
      </header>

      <div className="t3-body">
        <div className="t3-rows">
          <ul className="t3-list">
            {visible.map((file) => (
              <Fragment key={file.key}>
                {renderRow({
                  run,
                  file,
                  open: openKey === file.key,
                  onToggle: () => toggle(file.key),
                })}
              </Fragment>
            ))}
          </ul>
          {visible.length === 0 ? (
            <p className="t3-empty">
              {needle ? "No files match." : "Nothing to review. The run is done."}
            </p>
          ) : null}
        </div>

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
                      onClick={() => run.unsnoozeFile(file.key)}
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
                      onClick={() => run.reopenFile(file.key)}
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

      <footer className="t3-foot">
        <span className="t3-undo" data-visible={run.canUndo}>
          <button
            type="button"
            className="t3-undo-btn"
            disabled={!run.canUndo}
            onClick={run.undoLast}
          >
            Undo
          </button>
        </span>
        <span className="t3-foot-gap" aria-hidden />
        <button type="button" className="t3-head-btn" aria-label="Settings">
          <Settings aria-hidden />
        </button>
      </footer>
    </div>
  );
}

/**
 * The tail a row has while it is closed: v6's, unchanged. It is the same in all
 * three columns because the variant is the open state, not the resting row.
 */
export function ClosedActions({ run, file }: { run: TagRunApi; file: TagFile }) {
  return (
    <span className="t3-actions">
      <button
        type="button"
        className="t3-act"
        aria-label={`Accept ${file.asset.filename}`}
        title="Accept every tag"
        onClick={() => run.acceptFile(file.key)}
      >
        <Check aria-hidden />
      </button>
      <button
        type="button"
        className="t3-act"
        aria-label={`Snooze ${file.asset.filename}`}
        title="Snooze 30m"
        onClick={() => run.snoozeFile(file.key)}
      >
        <Clock aria-hidden />
      </button>
    </span>
  );
}

/**
 * The head line's own tail while the row is open. Placed in the 36px line, at
 * the inset the hover actions use, and always visible — that is the whole point
 * of all three variants: the file's yes is where the filename is.
 */
export function HeadActs({
  name,
  acceptTitle,
  onAccept,
  acceptDisabled = false,
  showAccept = true,
  onSnooze,
}: {
  name: string;
  acceptTitle: string;
  onAccept: () => void;
  acceptDisabled?: boolean;
  showAccept?: boolean;
  onSnooze: () => void;
}) {
  return (
    <span className="v6d-acts">
      {showAccept ? (
        <button
          type="button"
          className="t3-act"
          aria-label={`Accept ${name}`}
          title={acceptTitle}
          disabled={acceptDisabled}
          onClick={onAccept}
        >
          <Check aria-hidden />
        </button>
      ) : null}
      <button
        type="button"
        className="t3-act"
        aria-label={`Snooze ${name}`}
        title="Snooze 30m"
        onClick={onSnooze}
      >
        <Clock aria-hidden />
      </button>
    </span>
  );
}

/**
 * "Accept whatever is still pending" — the head line's ✓ in A and C.
 *
 * While nothing has been rejected this is the model's `acceptFile`: one call,
 * one undo step, and the file closes, because a file closes exactly when every
 * proposal is accepted (tag-model.ts, `decideTag`).
 *
 * Once a proposal has been rejected it stops there. `acceptFile` maps *every*
 * proposal to accepted, so it would silently overturn the ✗ the user just
 * pressed; the ✓ therefore accepts only the pending proposals and leaves the
 * rejection standing. The cost is the model's, not the variant's: nothing apart
 * from `acceptFile` moves a file out of review, so a file carrying a rejection
 * stays in review with nothing left to decide. `skipFile` is the clean exit for
 * a file whose tags are all wrong.
 */
export function acceptPending(run: TagRunApi, file: TagFile) {
  const pending = file.proposals.filter(
    (proposal) => proposal.decision === "pending",
  );
  if (pending.length === 0) return;

  if (!file.proposals.some((proposal) => proposal.decision === "rejected")) {
    run.acceptFile(file.key);
    return;
  }

  for (const proposal of pending) run.acceptTag(file.key, proposal.id);
}

/** Proposals weakest first: the ones worth reading are at the top. */
export function weakestFirst(file: TagFile): TagFile["proposals"] {
  return [...file.proposals].sort((a, b) => a.confidence - b.confidence);
}
