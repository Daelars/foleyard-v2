// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { V3DropRulesV2PreviewDialog } from "./drop-rules-v2";

// Area: V8 flow dialogs. The Drop Rules preview runs the real
// `drop-rules-v2.preview` command: output names come from the plan, not a
// local rename copy, and missing files are reported per row.

function jsonResponse(body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("drop rules preview", () => {
  it("shows planned names, missing files and the staging warning", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/settings/")) {
        return jsonResponse({
          ok: true,
          settings: [
            { declaration: { id: "drop-rules-v2.copy-on-drop" }, value: true },
            { declaration: { id: "drop-rules-v2.rename-on-drop" }, value: true },
            { declaration: { id: "drop-rules-v2.rename-pattern" }, value: "{index}-{name}{ext}" },
            { declaration: { id: "drop-rules-v2.drag-out-folder" }, value: "" },
          ],
        });
      }
      return jsonResponse({
        ok: true,
        outcome: {
          kind: "immediate",
          value: {
            fileIds: ["a"],
            outputNames: ["001-kick.wav"],
            warnings: ['Sound "b" is no longer in the Library and is skipped.'],
            missing: ["b"],
          },
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <V3DropRulesV2PreviewDialog
        open
        onOpenChange={() => {}}
        fileIds={["a", "b"]}
        filenames={{ a: "kick.wav", b: "snare.wav" }}
      />,
    );

    expect(await screen.findByText("001-kick.wav")).toBeTruthy();
    expect(screen.getByText("kick.wav")).toBeTruthy();
    expect(screen.getByText("snare.wav")).toBeTruthy();
    expect(screen.getByText("Missing")).toBeTruthy();
    expect(
      screen.getByText(
        "Prepared drag folder has no name; copies use the default staging grant.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText("1 file is missing on disk and will be skipped."),
    ).toBeTruthy();
    expect(screen.getByText("{index}-{name}{ext}")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy 1" })).toBeTruthy();
  });
});
