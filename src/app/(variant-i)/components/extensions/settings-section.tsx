"use client";

import { useState } from "react";

import { ConfirmInline } from "@/components/variant-i";
import { useV2ExtensionEntries } from "@/components/extensions-v2/use-v2-extension-entries";
import type { V2SettingRow } from "@/components/extensions-v2/settings";

import { SettingsButton, SettingsInput, SettingsSwitch } from "../settings/parts";
import { useV2SettingDraft } from "./tools-cards";

/**
 * Live v2 settings section for the Settings dialog, V8 treatment (styled
 * by settings/settings.css). Wires the generic v2 entries renderer to the
 * real routes: enable/disable (PATCH), validated setting writes (PUT) and
 * resets (POST reset), and explicit permission approval (POST approvals),
 * which asks for an inline confirm first.
 */
export function V3ExtensionsSection({
  onEnabledToggle,
}: {
  /** Fired after an enable/disable write settles so the route catalog refreshes. */
  onEnabledToggle?: (extensionId: string, enabled: boolean) => void;
}) {
  const { entries, loading, error, toggle, updateSetting, reset, approve } =
    useV2ExtensionEntries();
  const [approving, setApproving] = useState<string | null>(null);

  // Keep the current rows visible while a write-triggered refresh is in
  // flight (stale-while-revalidate); only the first load shows the loader.
  if (loading && entries.length === 0) {
    return <p className="v8s-empty">Loading v2 extensions…</p>;
  }
  if (error) {
    return (
      <p role="alert" className="v8s-validation">
        {error}
      </p>
    );
  }
  if (entries.length === 0) {
    return <p className="v8s-empty">No v2 extensions registered.</p>;
  }
  return (
    <div className="v8s-exts">
      {entries.map((entry) => {
        const denied = entry.declaredPermissions.filter(
          (permission) => !entry.effectivePermissions.includes(permission),
        );
        return (
          <section key={entry.id} aria-label={`${entry.name} settings`} className="v8s-ext">
            <div className="v8s-ext-row">
              <span aria-hidden className="v8s-monogram mono">
                {entry.name.slice(0, 2).toUpperCase()}
              </span>
              <span className="v8s-ext-text">
                <span className="v8s-ext-name">
                  {entry.name}
                  <span className="mono">v{entry.version}</span>
                  {entry.rows.length > 0 ? (
                    <span className="mono">
                      {entry.rows.length} {entry.rows.length === 1 ? "setting" : "settings"}
                    </span>
                  ) : null}
                </span>
                <span className="v8s-ext-desc">{entry.description}</span>
              </span>
              <SettingsSwitch
                label={`Toggle ${entry.name}`}
                checked={entry.enabled}
                onCheckedChange={(enabled) => {
                  void toggle(entry.id, enabled).then((ok) => {
                    if (ok) onEnabledToggle?.(entry.id, enabled);
                  });
                }}
              />
            </div>

            <div className="v8s-ext-sub">
              <div className="v8s-ext-subhead">
                <span>Permissions</span>
                {denied.length > 0 && approve ? (
                  approving === entry.id ? (
                    <ConfirmInline
                      verb={`Approve ${denied.length}`}
                      destructive={false}
                      onCancel={() => setApproving(null)}
                      onConfirm={() => {
                        setApproving(null);
                        approve(entry.id, entry.declaredPermissions);
                      }}
                    />
                  ) : (
                    <SettingsButton onClick={() => setApproving(entry.id)}>Approve all</SettingsButton>
                  )
                ) : null}
              </div>
              {entry.declaredPermissions.length === 0 ? (
                <p className="v8s-note">No permissions declared.</p>
              ) : (
                <div className="v8s-perms" aria-label="Permissions">
                  {entry.declaredPermissions.map((permission) => {
                    const granted = entry.effectivePermissions.includes(permission);
                    return (
                      <span
                        key={permission}
                        className="v8s-perm mono"
                        data-granted={granted}
                        title={
                          granted
                            ? `Permission "${permission}" is granted; the host authorizes each operation.`
                            : `Permission "${permission}" is declared but not granted; commands needing it stay disabled with a reason.`
                        }
                      >
                        {permission}
                      </span>
                    );
                  })}
                </div>
              )}
              {denied.length > 0 ? (
                <p className="v8s-note">
                  {denied.length} declared permission(s) not granted — affected
                  commands show why they are unavailable instead of failing.
                </p>
              ) : null}
            </div>

            <div className="v8s-ext-sub" aria-disabled={!entry.enabled}>
              <div className="v8s-ext-subhead">
                <span>Settings</span>
                <SettingsButton
                  tone="ghost"
                  onClick={() => void reset(entry.id)}
                  title="Reset all settings to declared defaults"
                >
                  Reset
                </SettingsButton>
              </div>
              {entry.rows.length === 0 ? (
                <p className="v8s-note">No settings declared.</p>
              ) : (
                <div className="v8s-rows">
                  {entry.rows.map((row) => (
                    <SettingControlRow
                      key={row.declaration.id}
                      extensionId={entry.id}
                      row={row}
                      disabled={!entry.enabled}
                      onUpdate={(settingId, value) =>
                        void updateSetting(entry.id, settingId, value)
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** One declared setting as a hairline row: label left, control right. */
function SettingControlRow({
  extensionId,
  row,
  disabled,
  onUpdate,
}: {
  extensionId: string;
  row: V2SettingRow;
  disabled: boolean;
  onUpdate: (settingId: string, value: unknown) => void;
}) {
  const { declaration } = row;
  const inputId = `v3-${extensionId}-${declaration.id}`;
  const { draft, setDraft, error, commit, choose, toggle } = useV2SettingDraft(row, onUpdate);
  const isNumber = declaration.type === "number";

  return (
    <div className="v8s-row">
      <span className="v8s-row-text">
        <span className="v8s-row-label">{declaration.label}</span>
        {declaration.description ? (
          <span className="v8s-row-desc">{declaration.description}</span>
        ) : null}
        {error ? (
          <span role="alert" className="v8s-row-error">
            {error}
          </span>
        ) : null}
      </span>
      {declaration.type === "boolean" ? (
        <SettingsSwitch label={declaration.label} checked={row.value === true} onCheckedChange={toggle} />
      ) : declaration.type === "enum" ? (
        <select
          id={inputId}
          aria-label={declaration.label}
          className="v8s-select"
          disabled={disabled}
          value={String(row.value ?? declaration.defaultValue ?? "")}
          onChange={(event) => choose(event.target.value)}
        >
          {(declaration.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : isNumber ? (
        <span className="v8s-number">
          <SettingsInput
            id={inputId}
            aria-label={declaration.label}
            className="mono"
            disabled={disabled}
            type="number"
            min={0}
            value={draft}
            aria-invalid={error !== null}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={(event) => commit(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                commit((event.target as HTMLInputElement).value);
              }
            }}
          />
        </span>
      ) : (
        <SettingsInput
          id={inputId}
          aria-label={declaration.label}
          className="mono"
          disabled={disabled}
          type="text"
          value={draft}
          aria-invalid={error !== null}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => commit(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              commit((event.target as HTMLInputElement).value);
            }
          }}
        />
      )}
    </div>
  );
}
