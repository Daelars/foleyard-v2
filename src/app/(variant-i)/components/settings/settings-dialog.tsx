"use client";

// app-v3 adapter for SettingsDialog: same props, tabs and callbacks. Drawn in
// the V8 visual language (settings.css): the prototype's scrim, 768px panel,
// head with version, status pill and close button, top tab bar, then the
// active tab.
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Database,
  FolderOpen,
  Info,
  Layers,
  ListMusic,
  Monitor,
  SlidersHorizontal,
  X,
} from "lucide-react";

import { TabPanel } from "@/components/variant-i";

import { cn } from "@/lib/utils";

import "./settings.css";

import type {
  SettingsDialogBodyProps,
  SettingsDialogProps,
  SettingsTab,
} from "@/components/settings/types";

import { V3SettingsLibraryTab } from "./library-tab";
import { V3SettingsMetadataTab } from "./metadata-tab";
import { V3SettingsExtensionsTab } from "./extensions-tab";
import { V3SettingsAppearanceTab } from "./appearance-tab";
import { V3SettingsShortcutsTab } from "./shortcuts-tab";
import { V3SettingsAboutTab, APP_VERSION } from "./about-tab";

export type { SettingsDialogProps } from "@/components/settings/types";

const SETTINGS_TABS = [
  { value: "library", label: "Library & Storage", icon: <FolderOpen aria-hidden /> },
  { value: "metadata", label: "Collections & Tags", icon: <ListMusic aria-hidden /> },
  { value: "extensions", label: "Extensions", icon: <Layers aria-hidden /> },
  { value: "appearance", label: "Appearance", icon: <Monitor aria-hidden /> },
  { value: "customisation", label: "Customisation", icon: <SlidersHorizontal aria-hidden /> },
  { value: "about", label: "About", icon: <Info aria-hidden /> },
] as const satisfies ReadonlyArray<{ value: SettingsTab; label: string; icon: ReactNode }>;

export function V3SettingsDialog({ open, onOpenChange, ...props }: SettingsDialogProps) {
  const resetKey = `${open ? "open" : "closed"}:${props.initialTab ?? "library"}:${props.settings.libraryRoot ?? ""}`;

  if (!open) return null;

  return (
    <div
      className="v8s-scrim"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onOpenChange(false);
      }}
    >
      <V3SettingsDialogBody key={resetKey} onClose={() => onOpenChange(false)} {...props} />
    </div>
  );
}

function V3SettingsDialogBody({
  onClose,
  initialTab = "library",
  settings,
  onSaveRoot,
  onRemoveRoot,
  scanStatus,
  onStartScan,
  collections,
  tags,
  onCreateCollection,
  onDeleteCollection,
  onRenameCollection,
  onConvertToRegularCollection,
  onCreateTag,
  onDeleteTag,
  v2Settings,
  zoom = 100,
  onUpdateZoom,
  typeface = "tessera",
  onTypefaceChange,
  shortcutBindings,
  onRebindShortcut,
  onResetShortcuts,
  removeDefault,
  onRemoveDefaultChange,
}: SettingsDialogBodyProps & { onClose: () => void }) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="v8s" role="dialog" aria-modal="true" aria-labelledby="v3-settings-title" aria-describedby="v3-settings-desc">
      <header className="v8s-head">
        <div className="v8s-title">
          <h2 id="v3-settings-title">
            <Database aria-hidden />
            Settings
          </h2>
          <p id="v3-settings-desc" className="mono">
            v{APP_VERSION} · Foleyard Core
          </p>
        </div>
        <span className="v8s-status" role="status">
          <i aria-hidden data-live={scanStatus.running} />
          {scanStatus.running ? scanStatus.phase : "Service Online"}
        </span>
        <button ref={closeRef} type="button" className="v8s-close" aria-label="Close settings" onClick={onClose}>
          <X aria-hidden />
        </button>
      </header>

      <div role="tablist" aria-label="Settings sections" className="v8s-tabs">
        {SETTINGS_TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.value}
            onClick={() => setActiveTab(tab.value)}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      <div className="vi-scroll v8s-body">
        <div className={cn(activeTab !== "library" && "hidden")}>
          <TabPanel tabKey="library">
            <V3SettingsLibraryTab
              settings={settings}
              onSaveRoot={onSaveRoot}
              onRemoveRoot={onRemoveRoot}
              scanStatus={scanStatus}
              onStartScan={onStartScan}
            />
          </TabPanel>
        </div>

        <div className={cn(activeTab !== "metadata" && "hidden")}>
          <TabPanel tabKey="metadata">
            <V3SettingsMetadataTab
              collections={collections}
              tags={tags}
              onCreateCollection={onCreateCollection}
              onDeleteCollection={onDeleteCollection}
              onRenameCollection={onRenameCollection}
              onConvertToRegularCollection={onConvertToRegularCollection}
              onCreateTag={onCreateTag}
              onDeleteTag={onDeleteTag}
            />
          </TabPanel>
        </div>

        <div className={cn(activeTab !== "extensions" && "hidden")}>
          <TabPanel tabKey="extensions">
            <V3SettingsExtensionsTab v2Settings={v2Settings} />
          </TabPanel>
        </div>

        <div className={cn(activeTab !== "appearance" && "hidden")}>
          <TabPanel tabKey="appearance">
            <V3SettingsAppearanceTab
              zoom={zoom}
              onUpdateZoom={onUpdateZoom}
              typeface={typeface}
              onTypefaceChange={onTypefaceChange}
            />
          </TabPanel>
        </div>

        <div className={cn(activeTab !== "customisation" && "hidden")}>
          <TabPanel tabKey="customisation">
            <V3SettingsShortcutsTab
              shortcutBindings={shortcutBindings}
              onRebindShortcut={onRebindShortcut}
              onResetShortcuts={onResetShortcuts}
              removeDefault={removeDefault}
              onRemoveDefaultChange={onRemoveDefaultChange}
            />
          </TabPanel>
        </div>

        <div className={cn(activeTab !== "about" && "hidden")}>
          <TabPanel tabKey="about">
            <V3SettingsAboutTab />
          </TabPanel>
        </div>
      </div>
    </div>
  );
}
