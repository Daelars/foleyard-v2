"use client";

// First run, inline in the empty main area (V8). Same path validation and
// settings calls as the retired onboarding dialog; the scan phases come
// from the real `GET /api/scan` status, not a timer.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { FolderPlus } from "lucide-react";

import { getDesktopBridge } from "@/lib/desktop";
import type { ScanStatusResponse } from "@/lib/scanner/types";

import type { ValidationResult } from "@/components/settings/types";

import "./flows.css";

/** V8 copy for yard-core's scan phases. */
const PHASE_LABELS: Record<string, string> = {
  validating: "Checking folder",
  discovering: "Discovering",
  indexing: "Indexing",
  metadata: "Reading metadata",
  cleaning: "Cleaning up",
  complete: "Library ready",
  error: "Scan failed",
};

/** Real scan counts in the first-run bar: no invented total or timer. */
export function firstRunScanProgress(status: ScanStatusResponse): {
  label: string;
  detail: string;
  percent: number | null;
} {
  const label = PHASE_LABELS[status.phase] ?? "Scanning";

  if (status.phase === "metadata" || status.phase === "indexing") {
    return {
      label,
      detail:
        status.total > 0
          ? `${status.metadataProcessed} / ${status.total}`
          : `${status.metadataProcessed}`,
      percent:
        status.total > 0
          ? Math.min(100, (status.metadataProcessed / status.total) * 100)
          : null,
    };
  }

  if (status.phase === "discovering" || status.phase === "validating") {
    return {
      label,
      detail: `${status.discovered} found`,
      percent: null,
    };
  }

  if (status.phase === "complete") {
    return { label, detail: `${status.added} added`, percent: 100 };
  }

  return { label, detail: "", percent: null };
}

export function V3FirstRun({
  scanStatus,
  onSaveRoot,
  onStartScan,
  onComplete,
  onDone,
}: {
  scanStatus: ScanStatusResponse;
  onSaveRoot: (path: string) => Promise<boolean>;
  onStartScan: () => Promise<boolean>;
  onComplete: () => Promise<boolean>;
  onDone: () => void;
}) {
  const [phase, setPhase] = useState<"folder" | "scan">("folder");
  const [rootDraft, setRootDraft] = useState("");
  const [validationResult, setValidationResult] = useState<ValidationResult | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const desktop = getDesktopBridge() !== null;
  const sawRunning = useRef(false);

  useEffect(() => {
    if (phase !== "scan") return;
    if (scanStatus.running) {
      sawRunning.current = true;
      return;
    }
    if (scanStatus.error) return;
    if (sawRunning.current || scanStatus.phase === "complete") {
      onDone();
    }
  }, [onDone, phase, scanStatus.error, scanStatus.phase, scanStatus.running]);

  const validatePathWith = async (path: string) => {
    if (!path) {
      const result: ValidationResult = {
        valid: false,
        normalizedPath: null,
        readable: false,
        audioFileCount: 0,
        samples: [],
        error: "Choose a folder first.",
      };
      setValidationResult(result);
      return result;
    }

    setIsValidating(true);

    try {
      const response = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "validate", path }),
      });
      const result = (await response.json()) as ValidationResult;

      setValidationResult(result);
      return result;
    } catch (error) {
      const result: ValidationResult = {
        valid: false,
        normalizedPath: null,
        readable: false,
        audioFileCount: 0,
        samples: [],
        error: error instanceof Error ? error.message : "Validation failed.",
      };
      setValidationResult(result);
      return result;
    } finally {
      setIsValidating(false);
    }
  };

  const handleBrowse = async () => {
    const bridge = getDesktopBridge();
    if (!bridge) return;

    const result = await bridge.pickFolder();
    if (!result.ok || !result.path) return;

    setRootDraft(result.path);
    setValidationResult(null);

    const validation = await validatePathWith(result.path);
    if (validation.valid && validation.normalizedPath) {
      setRootDraft(validation.normalizedPath);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSaving || isValidating) return;

    setIsSaving(true);

    try {
      const validation = await validatePathWith(rootDraft.trim());
      if (!validation.valid || !validation.normalizedPath) {
        return;
      }

      const saved = await onSaveRoot(validation.normalizedPath);
      if (!saved) return;

      const completed = await onComplete();
      if (!completed) return;

      sawRunning.current = false;
      setPhase("scan");
      const started = await onStartScan();
      if (!started) {
        setPhase("folder");
      }
    } finally {
      setIsSaving(false);
    }
  };

  const retryScan = async () => {
    sawRunning.current = false;
    await onStartScan();
  };

  const busy = isSaving || isValidating;
  const progress = firstRunScanProgress(scanStatus);
  const showScan = phase === "scan";

  return (
    <section className="v8f-first" aria-label="Add a library folder">
      <span className="v8f-first-icon" aria-hidden>
        <FolderPlus />
      </span>
      <h1>Add your first audio folder</h1>

      {showScan ? (
        <>
          <div className="v8f-scan" role="status">
            <div
              className="v8f-bar"
              data-indeterminate={progress.percent === null && !scanStatus.error ? "true" : undefined}
            >
              <i
                style={
                  progress.percent === null
                    ? undefined
                    : { width: `${progress.percent}%` }
                }
              />
            </div>
            <div className="v8f-meta">
              <span>{progress.label}</span>
              {progress.detail ? <span className="mono">{progress.detail}</span> : null}
            </div>
          </div>
          {scanStatus.error ? (
            <>
              <p className="v8f-first-error" role="alert">
                {scanStatus.error}
              </p>
              <button type="button" className="v8f-btn" data-tone="primary" onClick={() => void retryScan()}>
                Scan again
              </button>
            </>
          ) : null}
        </>
      ) : (
        <form className="v8f-first-form" onSubmit={(event) => void handleSubmit(event)}>
          <div className="v8f-first-row">
            <input
              className="v8f-input mono"
              value={rootDraft}
              placeholder="Folder path"
              aria-label="Folder"
              aria-invalid={validationResult?.valid === false}
              onChange={(event) => {
                setRootDraft(event.target.value);
                setValidationResult(null);
              }}
            />
            {desktop ? (
              <button
                type="button"
                className="v8f-btn"
                disabled={busy}
                onClick={() => void handleBrowse()}
              >
                Browse
              </button>
            ) : null}
          </div>

          {validationResult?.valid ? (
            <p className="v8f-first-note">
              {validationResult.audioFileCount} audio{" "}
              {validationResult.audioFileCount === 1 ? "file" : "files"} found
            </p>
          ) : null}
          {validationResult && !validationResult.valid ? (
            <p className="v8f-first-error" role="alert">
              {validationResult.error ?? "This folder could not be used."}
            </p>
          ) : null}

          <button
            type="submit"
            className="v8f-btn"
            data-tone="primary"
            disabled={busy || !rootDraft.trim()}
          >
            Scan
          </button>
        </form>
      )}
    </section>
  );
}
