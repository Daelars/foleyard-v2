"use client";

import { useState } from "react";
import { Activity, FolderOpen, RefreshCw, Save } from "lucide-react";
import { toast } from "sonner";

import { getDesktopBridge } from "@/lib/desktop";

import type { LibraryTabProps, ValidationResult } from "@/components/settings/types";

import { Block, RemoveAction, SettingsButton, SettingsInput, TabHead } from "./parts";

export function V3SettingsLibraryTab({ settings, onSaveRoot, onRemoveRoot, scanStatus, onStartScan }: LibraryTabProps) {
  const [rootDraft, setRootDraft] = useState("");
  const [validationResult, setValidationResult] = useState<ValidationResult | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isStartingScan, setIsStartingScan] = useState(false);
  const [confirmRemoveRoot, setConfirmRemoveRoot] = useState<string | null>(null);
  const desktop = getDesktopBridge() !== null;
  const handleBrowse = async () => {
    const bridge = getDesktopBridge();
    if (bridge) {
      const result = await bridge.pickFolder();
      if (!result.ok || !result.path) return;

      setRootDraft(result.path);
      setValidationResult(null);

      const validation = await validatePathWith(result.path);
      if (validation?.valid && validation.normalizedPath) {
        setRootDraft(validation.normalizedPath);
      }
    }
  };

  const validatePathWith = async (path: string) => {
    if (!path) {
      setValidationResult({
        valid: false,
        normalizedPath: null,
        readable: false,
        audioFileCount: 0,
        samples: [],
        error: "Enter a folder path first.",
      });
      return null;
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

      if (!response.ok || !result.valid) {
        return result;
      }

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

  const handleSave = async () => {
    setIsSaving(true);

    try {
      const validation = await validatePathWith(rootDraft.trim());
      if (!validation?.valid || !validation.normalizedPath) {
        toast.error(validation?.error ?? "Choose a valid library folder");
        return;
      }

      await onSaveRoot(validation.normalizedPath);
      setRootDraft("");
      setValidationResult(validation);
      toast.success("Library folder added");
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemoveRoot = async (path: string) => {
    await onRemoveRoot(path);
  };

  const handleConfirmRemoveRoot = async () => {
    const path = confirmRemoveRoot;
    setConfirmRemoveRoot(null);
    if (path) {
      await handleRemoveRoot(path);
    }
  };

  const handleStartScan = async () => {
    setIsStartingScan(true);

    try {
      await onStartScan();
    } finally {
      setIsStartingScan(false);
    }
  };

  const stats: Array<[string, string | number]> = [
    ["Phase", scanStatus.phase],
    ["Discovered", scanStatus.discovered],
    ["Indexed", scanStatus.indexed],
    ["Metadata", scanStatus.metadataProcessed],
    ["Added", scanStatus.added],
    ["Removed", scanStatus.removed],
  ];

  return (
    <div className="v8s-tab">
      <TabHead title="Library location">The primary folder where your audio samples are stored.</TabHead>

      <Block
        icon={FolderOpen}
        title="Library folders"
        meta={
          settings.libraryRoots.length > 0 ? (
            <span className="v8s-word" data-tone="success">Configured</span>
          ) : (
            <span className="v8s-word" data-tone="danger">Required</span>
          )
        }
      >
        <div className="v8s-create">
          <SettingsInput
            value={rootDraft}
            onChange={(event) => {
              setRootDraft(event.target.value);
              setValidationResult(null);
            }}
            placeholder="e.g. C:\Samples or /Volumes/Audio"
            aria-invalid={validationResult ? !validationResult.valid : undefined}
            className="mono"
          />
          {desktop ? (
            <SettingsButton onClick={handleBrowse} disabled={isValidating} loading={isValidating}>
              {isValidating ? null : <FolderOpen aria-hidden />}
              Browse
            </SettingsButton>
          ) : null}
        </div>

        {!desktop ? (
          <p className="v8s-note">Enter an absolute folder path that the Foleyard server can read.</p>
        ) : null}

        <div className="v8s-rows">
          {settings.libraryRoots.length === 0 ? (
            <p className="v8s-empty">No library folders added.</p>
          ) : (
            settings.libraryRoots.map((root) => (
              <div key={root} className="v8s-item">
                <FolderOpen aria-hidden className="v8s-item-icon" />
                <span className="v8s-item-name mono">
                  <span>{root}</span>
                </span>
                <RemoveAction
                  label={`Remove library folder ${root}`}
                  verb="Remove"
                  asking={confirmRemoveRoot === root}
                  onAsk={() => setConfirmRemoveRoot(root)}
                  onCancel={() => setConfirmRemoveRoot(null)}
                  onConfirm={() => void handleConfirmRemoveRoot()}
                />
              </div>
            ))
          )}
        </div>

        {validationResult ? <ValidationMessage result={validationResult} /> : null}

        <div className="v8s-foot">
          <p className="v8s-note">Add every folder you want included in scans.</p>
          <SettingsButton
            tone="primary"
            onClick={handleSave}
            loading={isSaving}
            disabled={
              isSaving ||
              isValidating ||
              !rootDraft.trim() ||
              settings.libraryRoots.includes(rootDraft.trim())
            }
          >
            {isSaving ? null : <Save aria-hidden />}
            Add Folder
          </SettingsButton>
        </div>
      </Block>

      <div aria-hidden className="v8s-divider" />

      <TabHead title="Scan & index">Synchronize your database with the local filesystem.</TabHead>

      <Block
        icon={RefreshCw}
        spin={scanStatus.running}
        title="Library sync"
        meta={
          <SettingsButton
            onClick={handleStartScan}
            loading={scanStatus.running || isStartingScan}
            disabled={scanStatus.running || isStartingScan || settings.libraryRoots.length === 0}
            tone={scanStatus.running ? "default" : "primary"}
          >
            <Activity aria-hidden />
            {scanStatus.running ? "Scanning..." : "Start Full Scan"}
          </SettingsButton>
        }
      >
        <p className="v8s-note">Refreshes metadata and discovers new files.</p>
        <dl className="v8s-sync-grid">
          {stats.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className="mono">{value}</dd>
            </div>
          ))}
        </dl>
      </Block>
    </div>
  );
}

function ValidationMessage({ result }: { result: ValidationResult }) {
  return (
    <p role={result.valid ? "status" : "alert"} className="v8s-validation" data-ok={result.valid}>
      {result.valid
        ? `Path verified · Found ${result.audioFileCount} supported audio files.`
        : `Invalid folder · ${result.error}`}
      {result.valid && result.normalizedPath ? (
        <span className="mono">{result.normalizedPath}</span>
      ) : null}
    </p>
  );
}
