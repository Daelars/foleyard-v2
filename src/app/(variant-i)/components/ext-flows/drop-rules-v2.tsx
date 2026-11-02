"use client";

// Drop Rules v2 preview, drawn in V8 (flows.css). The command is the
// existing `drop-rules-v2.preview`: it plans each output name under the
// current rename pattern and reports missing files without writing
// anything. Copying asks for a destination grant from the desktop folder
// picker, then runs `drop-rules-v2.apply`.
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { v2PlanApplyRoute, v2PlanRoute, type V2PlanReview } from "@yard-core";
import {
  DEFAULT_RENAME_PATTERN,
  DROP_RULES_V2_APPLY,
  DROP_RULES_V2_ID,
  DROP_RULES_V2_PREVIEW,
  type DropRulesV2ApplyResult,
} from "@foleyard/drop-rules-v2";

import { Dialog } from "@/components/variant-i";
import { getDesktopBridge, isDesktopApp } from "@/lib/desktop";
import { invokeV2Command } from "@/lib/extensions-v2/contributions";

import "../flows.css";

type PreviewValue = {
  fileIds: string[];
  outputNames: string[];
  warnings: string[];
  missing: string[];
};

type DropSettings = {
  copyOnDrop: boolean;
  renameOnDrop: boolean;
  renamePattern: string;
  dragOutFolder: string;
};

const DEFAULT_SETTINGS: DropSettings = {
  copyOnDrop: true,
  renameOnDrop: true,
  renamePattern: DEFAULT_RENAME_PATTERN,
  dragOutFolder: "",
};

type SettingsBody = {
  ok?: boolean;
  settings?: Array<{ declaration: { id: string }; value: unknown }>;
};

async function readDropSettings(): Promise<DropSettings> {
  try {
    const response = await fetch(
      `/api/extensions-v2/settings/${encodeURIComponent(DROP_RULES_V2_ID)}`,
    );
    if (!response.ok) return DEFAULT_SETTINGS;
    const body = (await response.json().catch(() => null)) as SettingsBody | null;
    const values = new Map(
      (body?.settings ?? []).map((entry) => [entry.declaration.id, entry.value]),
    );
    return {
      copyOnDrop: values.get("drop-rules-v2.copy-on-drop") !== false,
      renameOnDrop: values.get("drop-rules-v2.rename-on-drop") !== false,
      renamePattern:
        typeof values.get("drop-rules-v2.rename-pattern") === "string" &&
        String(values.get("drop-rules-v2.rename-pattern")).length > 0
          ? String(values.get("drop-rules-v2.rename-pattern"))
          : DEFAULT_RENAME_PATTERN,
      dragOutFolder:
        typeof values.get("drop-rules-v2.drag-out-folder") === "string"
          ? String(values.get("drop-rules-v2.drag-out-folder"))
          : "",
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const TITLE_ID = "v3-drop-rules-v2-title";

export function V3DropRulesV2PreviewDialog({
  open,
  onOpenChange,
  fileIds,
  filenames,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fileIds: string[];
  filenames: Record<string, string>;
}) {
  const idsKey = fileIds.join("\0");
  return (
    <Dialog
      open={open}
      onClose={() => onOpenChange(false)}
      labelledBy={TITLE_ID}
      maxWidth="max-w-[520px]"
      className="rounded-[14px] border-[color:var(--fy-line-strong)] bg-[color:var(--fy-shell)] p-0 shadow-[0_24px_64px_rgba(0,0,0,0.5)]"
    >
      {open ? (
        <DropRulesPreviewBody
          key={idsKey}
          idsKey={idsKey}
          filenames={filenames}
          onOpenChange={onOpenChange}
        />
      ) : null}
    </Dialog>
  );
}

function DropRulesPreviewBody({
  idsKey,
  filenames,
  onOpenChange,
}: {
  idsKey: string;
  filenames: Record<string, string>;
  onOpenChange: (open: boolean) => void;
}) {
  const ids = useMemo(() => idsKey.split("\0").filter(Boolean), [idsKey]);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">(
    ids.length > 0 ? "loading" : "error",
  );
  const [result, setResult] = useState<PreviewValue | null>(null);
  const [settings, setSettings] = useState<DropSettings>(DEFAULT_SETTINGS);
  const [error, setError] = useState<string | null>(
    ids.length > 0 ? null : "Select sounds to preview Drop Rules.",
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (ids.length === 0) return;
    let cancelled = false;
    void (async () => {
      const [nextSettings, invoked] = await Promise.all([
        readDropSettings(),
        invokeV2Command({
          extensionId: DROP_RULES_V2_ID,
          commandId: DROP_RULES_V2_PREVIEW,
          fileIds: ids,
          dropFileCount: ids.length,
          commandInput: { fileIds: ids },
        }),
      ]);
      if (cancelled) return;
      setSettings(nextSettings);
      if (!invoked.ok) {
        setError(invoked.message);
        setPhase("error");
        return;
      }
      const body = invoked.body as {
        ok?: boolean;
        error?: { message?: string };
        outcome?: { kind?: string; value?: unknown };
      } | null;
      if (!body?.ok) {
        setError(body?.error?.message ?? "Drop Rules preview failed.");
        setPhase("error");
        return;
      }
      if (body.outcome?.kind !== "immediate") {
        setError("Drop Rules preview did not return a plan.");
        setPhase("error");
        return;
      }
      setResult(body.outcome.value as PreviewValue);
      setPhase("ready");
    })();
    return () => {
      cancelled = true;
    };
  }, [ids]);

  const rows = useMemo(() => {
    const missing = new Set(result?.missing ?? []);
    const outputByFile = new Map(
      (result?.fileIds ?? []).map((id, index) => [id, result?.outputNames[index] ?? ""]),
    );
    return ids.map((id) => ({
      id,
      filename: filenames[id] ?? id,
      missing: missing.has(id),
      output: outputByFile.get(id) ?? "",
    }));
  }, [filenames, ids, result]);

  const ok = rows.filter((row) => !row.missing && row.output).length;
  const missingCount = rows.filter((row) => row.missing).length;

  const warnings = useMemo(() => {
    const lines: string[] = [];
    if (settings.copyOnDrop && !settings.dragOutFolder) {
      lines.push(
        "Prepared drag folder has no name; copies use the default staging grant.",
      );
    }
    if (missingCount > 0) {
      lines.push(
        `${missingCount} file${missingCount === 1 ? " is" : "s are"} missing on disk and will be skipped.`,
      );
    }
    for (const warning of result?.warnings ?? []) {
      if (!warning.includes("no longer in the Library and is skipped")) {
        lines.push(warning);
      }
    }
    return lines;
  }, [settings.copyOnDrop, settings.dragOutFolder, missingCount, result]);

  const handleCopy = useCallback(async () => {
    if (!isDesktopApp()) {
      toast.error("Copying requires the desktop app");
      return;
    }
    const picked = await getDesktopBridge()?.pickFolder();
    if (!picked?.ok || !picked.path) {
      if (picked && !picked.ok) toast.error(picked.error ?? "Folder picker failed");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const grantResponse = await fetch("/api/extensions-v2/grants", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ extensionId: DROP_RULES_V2_ID, directoryPath: picked.path }),
      });
      const grant = (await grantResponse.json().catch(() => null)) as {
        ok?: boolean;
        grantId?: string;
        error?: { message?: string };
      } | null;
      if (!grantResponse.ok || !grant?.ok || !grant.grantId) {
        setError(grant?.error?.message ?? "Destination grant failed");
        return;
      }
      const invoked = await invokeV2Command({
        extensionId: DROP_RULES_V2_ID,
        commandId: DROP_RULES_V2_APPLY,
        fileIds: ids,
        dropFileCount: ids.length,
        commandInput: { fileIds: ids, destGrantId: grant.grantId },
      });
      if (!invoked.ok) {
        setError(invoked.message);
        return;
      }
      const body = invoked.body as {
        ok?: boolean;
        error?: { message?: string };
        outcome?: { kind?: string; planId?: string; value?: unknown };
      } | null;
      if (!body?.ok) {
        setError(body?.error?.message ?? "Drop Rules apply failed.");
        return;
      }

      let applied: DropRulesV2ApplyResult | null = null;
      if (body.outcome?.kind === "immediate") {
        applied = body.outcome.value as DropRulesV2ApplyResult;
      } else if (body.outcome?.kind === "review-required" && body.outcome.planId) {
        const planId = body.outcome.planId;
        const reviewResponse = await fetch(v2PlanRoute(planId));
        const reviewBody = (await reviewResponse.json().catch(() => null)) as {
          ok?: boolean;
          review?: V2PlanReview;
          error?: { message?: string };
        } | null;
        if (!reviewResponse.ok || !reviewBody?.ok || !reviewBody.review) {
          setError(reviewBody?.error?.message ?? "Could not load the drop plan.");
          return;
        }
        const applyResponse = await fetch(v2PlanApplyRoute(planId), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            targets: reviewBody.review.targets,
            options: reviewBody.review.options,
          }),
        });
        const applyBody = (await applyResponse.json().catch(() => null)) as {
          ok?: boolean;
          error?: { message?: string };
          outcome?: { kind?: string; value?: unknown };
        } | null;
        if (
          !applyResponse.ok ||
          !applyBody?.ok ||
          applyBody.outcome?.kind !== "immediate"
        ) {
          setError(applyBody?.error?.message ?? "Could not apply the drop plan.");
          return;
        }
        applied = applyBody.outcome.value as DropRulesV2ApplyResult;
      }

      if (!applied) {
        setError("Drop Rules did not report a copy result.");
        return;
      }
      if (applied.failedFiles.length > 0) {
        toast.warning(
          `Copied ${applied.copied}; ${applied.failedFiles.length} failed.`,
        );
      } else {
        toast.success(
          `Copied ${applied.copied} sound${applied.copied === 1 ? "" : "s"}`,
        );
      }
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  }, [ids, onOpenChange]);

  return (
    <div className="v8f">
      <header className="v8f-head">
        <h2 id={TITLE_ID}>Drop Rules</h2>
      </header>

      <div className="vi-scroll v8f-body">
        <p className="v8f-note mono">
          {phase === "ready" && !settings.renameOnDrop
            ? "Names unchanged"
            : settings.renamePattern}
        </p>

        {phase === "loading" ? (
          <p className="v8f-note" role="status">
            Planning output names…
          </p>
        ) : null}

        {phase === "ready" ? (
          <ul className="v8f-preview" aria-label="Drop preview">
            {rows.map((row) => (
              <li key={row.id} data-missing={row.missing ? "true" : undefined}>
                <span className="v8f-preview-src">{row.filename}</span>
                <span className="v8f-preview-out mono">
                  {row.missing ? "Missing" : row.output}
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        {warnings.map((warning) => (
          <p key={warning} className="v8f-validation">
            {warning}
          </p>
        ))}

        {error ? (
          <p role="alert" className="v8f-validation" data-tone="error">
            {error}
          </p>
        ) : null}
      </div>

      <footer className="v8f-foot">
        <button
          type="button"
          className="v8f-btn"
          data-tone="ghost"
          onClick={() => onOpenChange(false)}
        >
          Close
        </button>
        <button
          type="button"
          className="v8f-btn"
          data-tone="primary"
          disabled={busy || phase !== "ready" || ok === 0 || !isDesktopApp()}
          title={
            isDesktopApp()
              ? undefined
              : "Copying requires the desktop app (destination grant unavailable)"
          }
          onClick={() => void handleCopy()}
        >
          {settings.copyOnDrop ? `Copy ${ok}` : `Apply to ${ok}`}
        </button>
      </footer>
    </div>
  );
}
