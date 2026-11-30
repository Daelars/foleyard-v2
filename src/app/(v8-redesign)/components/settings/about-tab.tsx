"use client";

import { useEffect, useRef, useState } from "react";
import {
  Database,
  Download,
  ExternalLink,
  FileJson,
  Monitor,
} from "lucide-react";
import { toast } from "sonner";

import { getDesktopBridge } from "@/lib/desktop";

import { Chip, SettingsButton, TabHead } from "./parts";

import packageJson from "../../../../../package.json";
export const APP_VERSION = packageJson.version;

export function V3SettingsAboutTab() {
  const [isCheckingForUpdates, setIsCheckingForUpdates] = useState(false);
  const manualUpdateToastRef = useRef<string | number | null>(null);

  useEffect(() => {
    const bridge = getDesktopBridge();

    if (!bridge) {
      return;
    }

    const finishManualCheck = () => {
      setIsCheckingForUpdates(false);
      manualUpdateToastRef.current = null;
    };

    const unsubAvailable = bridge.onUpdateAvailable((info) => {
      const id = manualUpdateToastRef.current;
      if (id != null) {
        toast.loading(`Update v${info.version} available. Downloading...`, { id });
        finishManualCheck();
      }
    });

    const unsubReady = bridge.onUpdateReady((info) => {
      const id = manualUpdateToastRef.current;
      if (id != null) {
        toast.success(`Update v${info.version} is ready`, { id });
        finishManualCheck();
      }
    });

    const unsubNotAvailable = bridge.onUpdateNotAvailable(() => {
      const id = manualUpdateToastRef.current;
      if (id != null) {
        toast.success("Foleyard is up to date", { id });
        finishManualCheck();
      }
    });

    const unsubError = bridge.onUpdateError((info) => {
      const id = manualUpdateToastRef.current;
      if (id != null) {
        toast.error(`Update check failed: ${info.message}`, { id });
        finishManualCheck();
      }
    });

    return () => {
      unsubAvailable();
      unsubReady();
      unsubNotAvailable();
      unsubError();
    };
  }, []);
  const handleCheckForUpdates = async () => {
    const bridge = getDesktopBridge();

    if (!bridge) {
      toast.error("Update checks are only available in the desktop app");
      return;
    }

    setIsCheckingForUpdates(true);
    manualUpdateToastRef.current = toast.loading("Checking for updates...");

    try {
      const result = await bridge.checkForUpdates();

      if (!result.ok) {
        toast.error("Update check failed", { id: manualUpdateToastRef.current ?? undefined });
        setIsCheckingForUpdates(false);
        manualUpdateToastRef.current = null;
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Update check failed",
        { id: manualUpdateToastRef.current ?? undefined },
      );
      setIsCheckingForUpdates(false);
      manualUpdateToastRef.current = null;
    }
  };

  const handleExportRuntimeInfo = async () => {
    try {
      const res = await fetch("/api/runtime");
      const snapshot = await res.json();
      let desktop = null;
      try {
        desktop = await getDesktopBridge()?.getRuntimeInfo?.() ?? null;
      } catch {
        desktop = { error: "desktop info unavailable" };
      }
      const payload = { exportedAt: new Date().toISOString(), snapshot, desktop };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "foleyard-runtime-info.json";
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Runtime info exported. See docs/runtime.md for docs IDs.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Export failed");
    }
  };

  return (
    <div className="v8s-tab">
      <TabHead title="About">Version info, updates, and help.</TabHead>

      <div className="v8s-identity">
        <span aria-hidden className="v8s-identity-tile">
          <Database />
        </span>
        <span className="v8s-identity-text">
          <b>Foleyard</b>
          <span>Local-first sound library</span>
        </span>
        <Chip>v{APP_VERSION}</Chip>
        <Chip>Desktop Core</Chip>
      </div>

      <p className="v8s-body-text">
        Foleyard is an open-source sound library. It indexes local audio so you can search and organize it.
      </p>

      <div className="v8s-actions">
        <SettingsButton
          onClick={handleCheckForUpdates}
          loading={isCheckingForUpdates}
          disabled={isCheckingForUpdates}
        >
          {isCheckingForUpdates ? null : <Download aria-hidden />}
          Check for Updates
        </SettingsButton>
        <SettingsButton
          onClick={() => window.open("https://github.com/Daelars/foleyard-v2#readme", "_blank", "noopener,noreferrer")}
        >
          <ExternalLink aria-hidden /> Documentation
        </SettingsButton>
        <SettingsButton onClick={handleExportRuntimeInfo}>
          <FileJson aria-hidden /> Export runtime info
        </SettingsButton>
        <SettingsButton
          onClick={() => window.open("https://github.com/Daelars/foleyard-v2", "_blank", "noopener,noreferrer")}
        >
          <Monitor aria-hidden /> GitHub
        </SettingsButton>
      </div>

      <footer className="v8s-foot-text">
        <p>© 2026 Foleyard Contributors</p>
        <p>MIT Licensed · Built with Next.js, Electron & SQLite</p>
      </footer>
    </div>
  );
}
