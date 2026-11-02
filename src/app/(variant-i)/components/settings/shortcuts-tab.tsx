"use client";

import { useEffect, useState } from "react";
import { Keyboard, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { DEFAULT_SHORTCUTS, SHORTCUT_LABELS, findBindingConflicts, type ShortcutAction } from "@/components/Shortcuts/shortcuts";

import type { ShortcutsTabProps } from "@/components/settings/types";

import { Block, SettingsButton, TabHead } from "./parts";

export function V3SettingsShortcutsTab({ shortcutBindings, onRebindShortcut, onResetShortcuts, removeDefault, onRemoveDefaultChange }: ShortcutsTabProps) {
  const [rebindingAction, setRebindingAction] =
    useState<ShortcutAction | null>(null);
  useEffect(() => {
    if (!rebindingAction || !onRebindShortcut) {
      return;
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      if (event.key === "Escape") {
        setRebindingAction(null);
        return;
      }

      if (
        ["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(
          event.key,
        )
      ) {
        return;
      }

      const key =
        event.key === " "
          ? "Space"
          : event.key.length === 1
            ? event.key.toLowerCase()
            : event.key;
      const conflicts = findBindingConflicts({
        ...(shortcutBindings ?? DEFAULT_SHORTCUTS),
        [rebindingAction]: key,
      });

      if (conflicts.length > 0) {
        const other = conflicts[0].actions.find(
          (action) => action !== rebindingAction,
        );
        toast.error(
          other
            ? `Already assigned to ${SHORTCUT_LABELS[other]}`
            : "That key is already assigned",
        );
        return;
      }

      onRebindShortcut(rebindingAction, key);
      setRebindingAction(null);
    };

    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [rebindingAction, shortcutBindings, onRebindShortcut]);

  const bindings = shortcutBindings ?? DEFAULT_SHORTCUTS;
  const selectedRemove = removeDefault ?? "library";
  const removeOptions = [
    {
      value: "library",
      title: "Remove from library",
      body: "Sounds no longer appear in Foleyard. Your files on disk are untouched.",
    },
    {
      value: "disk",
      title: "Delete from disk",
      body: "Permanently delete sounds from disk. This cannot be undone.",
    },
  ] as const;

  return (
    <div className="v8s-tab">
      <TabHead title="Customisation">
        Keyboard shortcuts and destructive-action defaults. Changes apply immediately.
      </TabHead>

      <Block
        icon={Keyboard}
        title="Keyboard shortcuts"
        meta={
          onResetShortcuts ? (
            <SettingsButton
              tone="ghost"
              onClick={() => {
                onResetShortcuts();
                setRebindingAction(null);
              }}
            >
              Reset to defaults
            </SettingsButton>
          ) : null
        }
      >
        <p className="v8s-note">
          Select a shortcut, then press a new key. Shortcuts apply immediately and are kept on this device.
        </p>

        <div className="v8s-rows">
          {(Object.keys(DEFAULT_SHORTCUTS) as ShortcutAction[]).map((action) => {
            const key = bindings[action];
            const rebinding = rebindingAction === action;
            return (
              <div key={action} className="v8s-row">
                <span className="v8s-row-text">
                  <span className="v8s-row-label">{SHORTCUT_LABELS[action]}</span>
                </span>
                <span className="v8s-row-control">
                  <kbd className="v8s-key" data-capturing={rebinding}>
                    {rebinding ? "Press a key…" : key === "Space" ? "Space" : key.toUpperCase()}
                  </kbd>
                  <SettingsButton
                    tone="ghost"
                    onClick={() =>
                      rebinding
                        ? setRebindingAction(null)
                        : onRebindShortcut
                          ? setRebindingAction(action)
                          : undefined
                    }
                  >
                    {rebinding ? "Cancel" : "Change"}
                  </SettingsButton>
                </span>
              </div>
            );
          })}
        </div>
      </Block>

      <Block icon={Trash2} title="Remove default">
        <p className="v8s-note">
          Choose which remove behavior the bulk bar confirms with. You can still pick the other option in
          the confirm dialog.
        </p>

        <div role="radiogroup" aria-label="Default remove behavior" className="v8s-cards">
          {removeOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selectedRemove === option.value}
              data-tone={option.value === "disk" ? "danger" : undefined}
              onClick={() => onRemoveDefaultChange?.(option.value)}
              disabled={!onRemoveDefaultChange}
            >
              <b>{option.title}</b>
              <span>{option.body}</span>
            </button>
          ))}
        </div>
      </Block>
    </div>
  );
}
