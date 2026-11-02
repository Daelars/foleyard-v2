"use client";

// app-v3 adapter for SettingsDialog: same props, tabs and callbacks. Drawn in
// the V8 visual language (settings.css): head with version and status, top
// tab bar, then the active tab.
import { useState } from "react";
import type { ReactNode } from "react";
import { Database, FolderOpen, Info, Layers, ListMusic, Monitor, SlidersHorizontal } from "lucide-react";

import { Dialog, TabPanel } from "@/components/variant-i";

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

  return (
    <Dialog
      open={open}
      onClose={() => onOpenChange(false)}
      labelledBy="v3-settings-title"
      describedBy="v3-settings-desc"
      maxWidth="max-w-3xl"
      className="rounded-[14px] border-[color:var(--fy-line-strong)] bg-[color:var(--fy-shell)] p-0 shadow-[0_24px_64px_rgba(0,0,0,0.5)]"
    >
      {open ? <V3SettingsDialogBody key={resetKey} {...props} /> : null}
    </Dialog>
  );
}

function V3SettingsDialogBody({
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
  shortcutBindings,
  onRebindShortcut,
  onResetShortcuts,
  removeDefault,
  onRemoveDefaultChange,
}: SettingsDialogBodyProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);

  return (
    <div className="v8s">
      <header className="v8s-head">
        <div className="v8s-title">
          <h2 id="v3-settings-title">
            <Database aria-hidden />
            Settings
          </h2>
          <p id="v3-settings-desc">v{APP_VERSION} · Foleyard Core</p>
        </div>
        <div className="v8s-status">
          <i aria-hidden data-live={scanStatus.running} />
          <span>{scanStatus.running ? scanStatus.phase : "Service Online"}</span>
        </div>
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
            <V3SettingsAppearanceTab zoom={zoom} onUpdateZoom={onUpdateZoom} />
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