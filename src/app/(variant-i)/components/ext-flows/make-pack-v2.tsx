"use client";

// app-v3 adapter for Make Pack v2, drawn in V8 (flows.css). The command
// flow is unchanged: form → review plan → background job → result; the
// destination grant still comes from the desktop folder picker.
import { useCallback } from "react";
import { Loader2 } from "lucide-react";

import { Dialog } from "@/components/variant-i";
import { isDesktopApp } from "@/lib/desktop";

import {
  useMakePackV2,
  type MakePackV2Format,
  type MakePackV2Source,
} from "@/components/extensions/make-pack-v2/use-make-pack-v2";

import "../flows.css";

interface MakePackV2DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialSource?: MakePackV2Source;
  initialFileIds?: string[];
}

const TITLE_ID = "v3-make-pack-v2-title";

export function V3MakePackV2Dialog({
  open,
  onOpenChange,
  initialSource = "selection",
  initialFileIds = [],
}: MakePackV2DialogProps) {
  const pack = useMakePackV2({ open, initialSource, initialFileIds });
  const selectionCount = pack.fileIds.length;
  const desktop = isDesktopApp();

  const canPreview =
    !pack.busy &&
    pack.phase !== "working" &&
    (pack.source !== "selection" || selectionCount > 0) &&
    pack.packName.trim().length > 0;

  const setSourceValue = (value: string) => pack.setSource(value as MakePackV2Source);
  const setFormatValue = (value: string) =>
    pack.setOutputFormat(value as MakePackV2Format);

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  const showForm = pack.phase === "form" || pack.phase === "preview";

  return (
    <Dialog
      open={open}
      onClose={close}
      labelledBy={TITLE_ID}
      maxWidth="max-w-[520px]"
      className="rounded-[14px] border-[color:var(--fy-line-strong)] bg-[color:var(--fy-shell)] p-0 shadow-[0_24px_64px_rgba(0,0,0,0.5)]"
    >
      <div className="v8f">
        <header className="v8f-head">
          <h2 id={TITLE_ID}>Make Pack</h2>
        </header>

        <div className="vi-scroll v8f-body">
          {showForm ? (
            <>
              <fieldset className="v8f-group">
                <legend>Source</legend>
                <label
                  className="v8f-radio"
                  data-disabled={selectionCount === 0 ? "true" : undefined}
                >
                  <input
                    type="radio"
                    name="pack-v2-source"
                    value="selection"
                    checked={pack.source === "selection"}
                    disabled={selectionCount === 0}
                    onChange={() => setSourceValue("selection")}
                  />
                  <span>Current selection</span>
                </label>
                <label className="v8f-radio">
                  <input
                    type="radio"
                    name="pack-v2-source"
                    value="shelf"
                    checked={pack.source === "shelf"}
                    onChange={() => setSourceValue("shelf")}
                  />
                  <span>Sound Shelf</span>
                </label>
                <label className="v8f-radio">
                  <input
                    type="radio"
                    name="pack-v2-source"
                    value="recent"
                    checked={pack.source === "recent"}
                    onChange={() => setSourceValue("recent")}
                  />
                  <span>Recently previewed</span>
                </label>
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
                  {desktop ? (
                    <button
                      type="button"
                      className="v8f-btn"
                      disabled={pack.busy}
                      onClick={() => void pack.handlePickDest()}
                    >
                      Choose…
                    </button>
                  ) : null}
                </div>
                {desktop ? null : (
                  <p className="v8f-note">Destination picker requires the desktop app.</p>
                )}
              </div>

              <fieldset className="v8f-group v8f-group--row">
                <legend>Format</legend>
                <label className="v8f-radio">
                  <input
                    type="radio"
                    name="pack-v2-format"
                    value="folder"
                    checked={pack.outputFormat === "folder"}
                    onChange={() => setFormatValue("folder")}
                  />
                  <span>Folder</span>
                </label>
                <label className="v8f-radio">
                  <input
                    type="radio"
                    name="pack-v2-format"
                    value="zip"
                    checked={pack.outputFormat === "zip"}
                    onChange={() => setFormatValue("zip")}
                  />
                  <span>Zip archive</span>
                </label>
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
                        ? Math.min(
                            100,
                            (pack.progress.completed / pack.progress.total) * 100,
                          )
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
              <button
                type="button"
                className="v8f-btn"
                disabled={!desktop || !pack.result.outputPath}
                title={
                  desktop
                    ? "Reveal the pack (capability desktop:reveal)"
                    : "Reveal requires the desktop app (capability desktop:reveal unavailable)"
                }
                onClick={() => void pack.handleReveal()}
              >
                Open destination
              </button>
            </section>
          ) : null}
        </div>

        {pack.phase === "done" ? null : (
          <footer className="v8f-foot">
            {pack.phase === "working" ? (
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
                  Close
                </button>
                {pack.phase === "preview" ? (
                  <button
                    type="button"
                    className="v8f-btn"
                    data-tone="primary"
                    disabled={pack.busy || !pack.grantId}
                    title={pack.grantId ? "Start the pack as a background job" : "Choose a destination first"}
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
                    disabled={!canPreview}
                    onClick={() => void pack.handlePreview()}
                  >
                    {pack.busy ? <Loader2 aria-hidden className="animate-spin" /> : null}
                    Preview pack
                  </button>
                )}
              </>
            )}
          </footer>
        )}
      </div>
    </Dialog>
  );
}
