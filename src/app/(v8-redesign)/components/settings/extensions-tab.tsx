"use client";

import type { ReactNode } from "react";

import { TabHead } from "./parts";

/**
 * Settings Extensions tab: the v2 extension management section owns
 * enablement, permissions and per-setting controls. The v1 catalog list
 * is retired; v1 execution no longer exists.
 */
export function V3SettingsExtensionsTab({ v2Settings }: { v2Settings?: ReactNode }) {
  return (
    <div className="v8s-tab">
      <TabHead title="Extension management">
        Enable or disable workflow tools, review permissions, and change extension settings.
      </TabHead>
      {v2Settings}
    </div>
  );
}
