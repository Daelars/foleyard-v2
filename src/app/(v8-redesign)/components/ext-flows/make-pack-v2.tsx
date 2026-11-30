"use client";

// app-v3 adapter for Make Pack v2, drawn in V8 (flows.css): the prototype's
// 520px modal, source picker with live counts, name, destination grant,
// format and manifest, then the real preview → background job → result flow.
// Props, commands and the desktop folder picker are unchanged; palette
// entries hand the dialog its source through `flow-requests`.
import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { isDesktopApp } from "@/lib/desktop";

import {
  useMakePackV2,
  type MakePackV2Format,
  type MakePackV2Source,
} from "@/components/extensions/make-pack-v2/use-make-pack-v2";

import "../flows.css";
import { subscribeMakePack, type MakePackRequest } from "@/lib/make-pack-request";
import { readPackSourceCounts, type PackSourceCounts } from "./source-counts";
import { V8FlowModal } from "./v8-modal";

interface MakePackV2DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialSource?: MakePackV2Source;
  initialFileIds?: string[];
}

const TITLE_ID = "v3-make-pack-v2-title";

function Radio({
  name,
  value,
  current,
  label,
  meta,
  disabled,
  onChange,
}: {
  name: string;
  value: string;
  current: string;
  label: string;
  meta?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label className="v8f-radio" data-disabled={disabled ? "true" : undefined}>
      <input
        type="radio"
        name={name}
        value={value}
        checked={current === value}
        disabled={disabled}
        onChange={() => onChange(value)}
      />
      <span>{label}</span>
      {meta ? <span className="v8f-radio-meta mono">{meta}</span> : null}
    </label>
  );
}

export function V3MakePackV2Dialog({
  open,
  onOpenChange,
  initialSource = "selection",
  initialFileIds = [],
}: MakePackV2DialogProps) {
  const [requested, setRequested] = useState<MakePackRequest | null>(null);
  const [counts, setCounts] = useState<{ key: string; value: PackSourceCounts } | null>(null);

  const requestedOpen = open || requested !== null;
  const source = requested?.source ?? initialSource;
  const fileIds = requested?.fileIds ?? initialFileIds;
  const selectionKey = fileIds.join("\0");
  const pack = useMakePackV2({ open: requestedOpen, initialSource: source, initialFileIds: fileIds });
  const desktop = isDesktopApp();

  // The palette asks for a source while the page keeps `open` false.
  useEffect(
    () =>
      subscribeMakePack((request) => {
        setRequested(request);
      }),
    [],
  );

  useEffect(() => {
    if (!requestedOpen) return;
    let cancelled = false;
    void readPackSourceCounts(selectionKey ? selectionKey.split("\0").length : 0).then((next) => {
      if (!cancelled) setCounts({ key: selectionKey, value: next });
    });
    return () => {
      cancelled = true;
    };
  }, [requestedOpen, selectionKey]);

  const currentCounts = requestedOpen && counts?.key === selectionKey ? counts.value : null;
  const selectionCount = fileIds.length;

  const canCreate =
    !pack.busy &&
    pack.phase !== "working" &&
    (pack.source !== "selection" || selectionCount > 0) &&
    pack.packName.trim().length > 0 &&
    Boolean(pack.grantId);

  const setSourceValue = (value: string) => pack.setSource(value as MakePackV2Source);
  const setFormatValue = (value: string) =>
    pack.setOutputFormat(value as MakePackV2Format);

  const close = useCallback(() => {
    setRequested(null);
    onOpenChange(false);
  }, [onOpenChange]);
  const showForm = pack.phase === "form" || pack.phase === "preview";

  return requestedOpen ? (
    <V8FlowModal
      title="Make Pack"
      titleId={TITLE_ID}
      onClose={close}
      footer={
        pack.phase === "done" ? (
          <>
            <button type="button" className="v8f-btn" data-tone="ghost" onClick={close}>
              Close
            </button>
            <button
              type="button"
              className="v8f-btn"
              data-tone="primary"
              disabled={!desktop || !pack.result?.outputPath}
              title={
                desktop
                  ? "Reveal the pack (capability desktop:reveal)"
                  : "Reveal requires the desktop app (capability desktop:reveal unavailable)"
              }
              onClick={() => void pack.handleReveal()}
            >
              Open destination
            </button>
          </>
        ) : pack.phase === "working" ? (
          <button
            type="button"
            className="v8f-btn"
            onClick={() => void pack.handleCancelJob()}
          >
            Cancel pack
          </button>
        ) : (
          <>
            <button type="button" className="v8f-btn" data-tone="ghost" onClick={close}>
              Cancel
            </button>
            {pack.phase === "preview" ? (
              <button
                type="button"
                className="v8f-btn"
                data-tone="primary"
                disabled={pack.busy || !pack.grantId}
                title={
                  pack.grantId
                    ? "Start the pack as a background job"
                    : "Choose a destination first"
                }
                onClick={() => void pack.handleStartJob()}
              >
                {pack.busy ? <Loader2 aria-hidden className="animate-spin" /> : null}
                Pack{pack.preview ? ` (${pack.preview.targets.fileIds.length})` : ""}
              </button>
            ) : (
              <button
                type="button"
                className="v8f-btn"
                data-tone="primary"
                disabled={!canCreate}
                title={
                  pack.grantId
                    ? "Review the pack plan, then start it"
                    : "Choose a destination first"
                }
                onClick={() => void pack.handlePreview()}
              >
                {pack.busy ? <Loader2 aria-hidden className="animate-spin" /> : null}
                Create pack
              </button>
            )}
          </>
        )
      }
    >
      {showForm ? (
        <>
          <fieldset className="v8f-group">
            <legend>Source</legend>
            <Radio
              name="pack-v2-source"
              value="selection"
              current={pack.source}
              label="Current selection"
              meta={selectionCount > 0 ? String(selectionCount) : undefined}
              disabled={selectionCount === 0}
              onChange={setSourceValue}
            />
            <Radio
              name="pack-v2-source"
              value="shelf"
              current={pack.source}
              label="Sound Shelf"
              meta={currentCounts?.shelf === undefined ? undefined : String(currentCounts.shelf)}
              onChange={setSourceValue}
            />
            <Radio
              name="pack-v2-source"
              value="recent"
              current={pack.source}
              label="Recently previewed"
              meta={currentCounts?.recent === undefined ? undefined : String(currentCounts.recent)}
              onChange={setSourceValue}
            />
          </fieldset>

          <label className="v8f-form-row">
            <span>Pack name</span>
            <input
              className="v8f-input"
              value={pack.packName}
              placeholder="My Sound Pack"
              onChange={(event) => pack.setPackName(event.target.value)}
            />
          </label>

          <div className="v8f-form-row">
            <span>Destination</span>
            <div className="v8f-dest">
              <input
                className="v8f-input mono"
                readOnly
                value={pack.destPath}
                placeholder={desktop ? "/path/to/output/folder" : "Desktop app required"}
                aria-label="Destination"
              />
              <button
                type="button"
                className="v8f-btn"
                disabled={!desktop || pack.busy}
                title={
                  desktop
                    ? "Choose the destination folder (writes travel through a grant)"
                    : "Choosing a destination requires the desktop app"
                }
                onClick={() => void pack.handlePickDest()}
              >
                Choose…
              </button>
            </div>
          </div>

          <fieldset className="v8f-group v8f-group--row">
            <legend>Format</legend>
            <Radio
              name="pack-v2-format"
              value="folder"
              current={pack.outputFormat}
              label="Folder"
              onChange={setFormatValue}
            />
            <Radio
              name="pack-v2-format"
              value="zip"
              current={pack.outputFormat}
              label="Zip archive"
              onChange={setFormatValue}
            />
          </fieldset>

          <label className="v8f-check">
            <input
              type="checkbox"
              checked={pack.includeManifest}
              onChange={(event) => pack.setIncludeManifest(event.target.checked)}
            />
            Include manifest.json
          </label>
        </>
      ) : null}

      {pack.error ? (
        <p role="alert" className="v8f-validation" data-tone="error">
          {pack.error}
        </p>
      ) : null}

      {pack.preview && pack.phase !== "form" ? (
        <section className="v8f-sec" aria-label="Pack preview">
          <p>{pack.preview.summary}</p>
          {pack.preview.tables.map((table) => (
            <div key={table.id} className="vi-scroll overflow-x-auto">
              <table className="v8f-table">
                <thead>
                  <tr>
                    {table.columns.map((column) => (
                      <th key={column}>{column}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row, index) => (
                    <tr key={index}>
                      {row.map((cell, cellIndex) => (
                        <td key={cellIndex}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          {pack.preview.notices.map((notice, index) => (
            <p
              key={index}
              role={notice.tone === "error" ? "alert" : undefined}
              className="v8f-validation"
              data-tone={notice.tone === "error" ? "error" : undefined}
            >
              {notice.message}
            </p>
          ))}
        </section>
      ) : null}

      {pack.phase === "working" ? (
        <section className="v8f-progress" role="status">
          <div className="v8f-bar">
            <i
              style={{
                width: `${
                  pack.progress.total > 0
                    ? Math.min(100, (pack.progress.completed / pack.progress.total) * 100)
                    : 0
                }%`,
              }}
            />
          </div>
          <div className="v8f-meta">
            <span>Packing</span>
            <span className="mono">
              {pack.progress.total > 0
                ? `${pack.progress.completed} / ${pack.progress.total}`
                : "Starting…"}
            </span>
          </div>
        </section>
      ) : null}

      {pack.phase === "done" && pack.result ? (
        <section className="v8f-sec" aria-label="Pack result">
          <p>
            Packed {pack.result.copied} sound
            {pack.result.copied === 1 ? "" : "s"}
            {pack.result.outputPath ? ` to ${pack.result.outputPath}` : ""}. No
            originals were changed.
          </p>
          {pack.result.skipped.length > 0 ? (
            <p className="v8f-validation">
              Skipped (missing on disk): {pack.result.skipped.join(", ")}
            </p>
          ) : null}
          {pack.result.missing.length > 0 ? (
            <p className="v8f-validation">
              Missing from the Library: {pack.result.missing.join(", ")}
            </p>
          ) : null}
          {pack.result.failedFiles.map((file, index) => (
            <p key={file} role="alert" className="v8f-validation" data-tone="error">
              {file}: {pack.result?.failedReasons[index] ?? "failed"}
            </p>
          ))}
          {pack.result.manifestIncluded ? (
            <p className="v8f-note">manifest.json included.</p>
          ) : null}
        </section>
      ) : null}
    </V8FlowModal>
  ) : null;
}
