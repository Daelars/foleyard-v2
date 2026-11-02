// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { V3ExtensionDetailsDialog } from "./tools-cards";
import type { V2ExtensionSettingsEntry } from "@/components/extensions-v2/settings";

// Area: V8 approval surfaces outside settings. The Tools details dialog
// asks for the permission grant with the inline confirm (declared set is
// what gets approved), never on the first press.

const entry: V2ExtensionSettingsEntry = {
  id: "make-pack-v2",
  name: "Make Pack v2",
  version: "1.0.0",
  description: "Turn sounds into a clean folder or zip.",
  enabled: true,
  declaredPermissions: ["library:read", "files:write"],
  effectivePermissions: ["library:read"],
  rows: [],
};

describe("extension details approval", () => {
  it("approves the declared permissions only after the check", () => {
    const onApprove = vi.fn();
    render(
      <V3ExtensionDetailsDialog
        entry={entry}
        onOpenChange={() => {}}
        onUpdateSetting={() => {}}
        onReset={() => {}}
        onApprove={onApprove}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Approve all" }));
    expect(onApprove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onApprove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Approve all" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm approve 1" }));
    expect(onApprove).toHaveBeenCalledWith(["library:read", "files:write"]);
  });
});
