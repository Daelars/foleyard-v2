// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { V3SettingsLibraryTab } from "./library-tab";
import { V3SettingsMetadataTab } from "./metadata-tab";
import { V3SettingsDialog } from "./settings-dialog";
import type { SettingsDialogProps } from "@/components/settings/types";

// Area: settings dialog (V8 restyle). Destructive rows arm the inline
// confirm in place of the old "Sure?" button: the trash icon asks, the
// check performs the callback, and the cross or Escape steps back.

const scanStatus = {
  running: false,
  phase: "Idle",
  discovered: 0,
  indexed: 0,
  metadataProcessed: 0,
  added: 0,
  removed: 0,
} as Parameters<typeof V3SettingsLibraryTab>[0]["scanStatus"];

describe("settings inline confirms", () => {  it("removes a library folder only after the check", () => {
    const onRemoveRoot = vi.fn(async () => {});
    render(
      <V3SettingsLibraryTab
        settings={{ libraryRoot: "C:/Sounds", libraryRoots: ["C:/Sounds"] } as never}
        onSaveRoot={vi.fn(async () => {})}
        onRemoveRoot={onRemoveRoot}
        scanStatus={scanStatus}
        onStartScan={vi.fn(async () => {})}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove library folder C:/Sounds" }));
    expect(onRemoveRoot).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm remove" }));
    expect(onRemoveRoot).toHaveBeenCalledWith("C:/Sounds");
  });

  it("deletes a tag after the check and steps back on cancel", () => {
    const onDeleteTag = vi.fn(async () => {});
    render(
      <V3SettingsMetadataTab
        collections={[]}
        tags={[{ id: "t1", name: "whoosh", color: "#888888" }] as never}
        onCreateCollection={vi.fn(async () => {})}
        onDeleteCollection={vi.fn(async () => {})}
        onCreateTag={vi.fn(async () => {})}
        onDeleteTag={onDeleteTag}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete tag whoosh" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onDeleteTag).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Confirm delete" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Delete tag whoosh" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
    expect(onDeleteTag).toHaveBeenCalledWith("t1");
  });
});

// The V8 sidebar's "Manage extensions" opens Settings on the Extensions tab;
// every other entry point keeps the default Library tab.
function renderDialog(initialTab?: SettingsDialogProps["initialTab"]) {
  return render(
    <V3SettingsDialog
      open
      onOpenChange={() => {}}
      {...(initialTab ? { initialTab } : {})}
      settings={{
        libraryRoot: null,
        libraryRoots: [],
        stats: { activeFiles: 0, removedFiles: 0 },
      }}
      onSaveRoot={vi.fn(async () => {})}
      onRemoveRoot={vi.fn(async () => {})}
      scanStatus={scanStatus}
      onStartScan={vi.fn(async () => {})}
      collections={[]}
      tags={[]}
      onCreateCollection={vi.fn(async () => {})}
      onDeleteCollection={vi.fn(async () => {})}
      onCreateTag={vi.fn(async () => {})}
      onDeleteTag={vi.fn(async () => {})}
      v2Settings={<p>Extension controls</p>}
    />,
  );
}

describe("settings initial tab", () => {
  it("opens on Library by default", () => {
    renderDialog();
    expect(
      screen.getByRole("tab", { name: /Library/ }).getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("opens on the requested tab", () => {
    renderDialog("extensions");
    expect(
      screen.getByRole("tab", { name: /Extensions/ }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.getByText("Extension controls")).toBeTruthy();
  });
});

// The head carries the prototype's close button beside the status pill, and
// Escape closes the dialog the same way the scrim press does.
function renderClosable(onOpenChange: (open: boolean) => void) {
  return render(
    <V3SettingsDialog
      open
      onOpenChange={onOpenChange}
      settings={{
        libraryRoot: null,
        libraryRoots: [],
        stats: { activeFiles: 0, removedFiles: 0 },
      }}
      onSaveRoot={vi.fn(async () => {})}
      onRemoveRoot={vi.fn(async () => {})}
      scanStatus={scanStatus}
      onStartScan={vi.fn(async () => {})}
      collections={[]}
      tags={[]}
      onCreateCollection={vi.fn(async () => {})}
      onDeleteCollection={vi.fn(async () => {})}
      onCreateTag={vi.fn(async () => {})}
      onDeleteTag={vi.fn(async () => {})}
    />,
  );
}

describe("settings close", () => {
  it("closes from the head's close button", () => {
    const onOpenChange = vi.fn();
    renderClosable(onOpenChange);

    fireEvent.click(screen.getByRole("button", { name: "Close settings" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("closes on Escape", () => {
    const onOpenChange = vi.fn();
    renderClosable(onOpenChange);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
