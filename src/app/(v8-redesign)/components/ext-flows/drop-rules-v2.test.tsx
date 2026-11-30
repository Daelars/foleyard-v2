// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { V3DropRulesV2PreviewDialog } from "./drop-rules-v2";

const { pickFolder } = vi.hoisted(() => ({
  pickFolder: vi.fn(async () => ({ ok: true, path: "D:/Packs" })),
}));

vi.mock("@/lib/desktop", () => ({
  isDesktopApp: () => true,
  getDesktopBridge: () => ({ pickFolder }),
}));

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

  it("copies through a destination grant and the reviewed plan", async () => {
    const review = {
      targets: { fileIds: ["a"] },
      options: { fileIds: ["a"], destGrantId: "grant_1" },
    };
    const calls: Array<{ url: string; body: unknown }> = [];
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({
        url,
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      });
      if (url.includes("/settings/")) {
        return jsonResponse({
          ok: true,
          settings: [
            { declaration: { id: "drop-rules-v2.copy-on-drop" }, value: true },
            { declaration: { id: "drop-rules-v2.rename-on-drop" }, value: true },
            { declaration: { id: "drop-rules-v2.rename-pattern" }, value: "{index}-{name}{ext}" },
            { declaration: { id: "drop-rules-v2.drag-out-folder" }, value: "Packs" },
          ],
        });
      }
      if (url.includes("/grants")) {
        return jsonResponse({ ok: true, grantId: "grant_1", path: "D:/Packs" });
      }
      if (url.endsWith("/plans/plan_1/apply")) {
        return jsonResponse({
          ok: true,
          outcome: {
            kind: "immediate",
            value: {
              copied: 1,
              skipped: [],
              missing: [],
              failedFiles: [],
              failedReasons: [],
              usedReportWritten: true,
              warnings: [],
            },
          },
        });
      }
      if (url.endsWith("/plans/plan_1")) {
        return jsonResponse({ ok: true, review });
      }
      if (calls.filter((call) => call.url.includes("/execute")).length === 1) {
        return jsonResponse({
          ok: true,
          outcome: {
            kind: "immediate",
            value: {
              fileIds: ["a"],
              outputNames: ["001-kick.wav"],
              warnings: [],
              missing: [],
            },
          },
        });
      }
      return jsonResponse({
        ok: true,
        outcome: { kind: "review-required", planId: "plan_1" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const onOpenChange = vi.fn();
    render(
      <V3DropRulesV2PreviewDialog
        open
        onOpenChange={onOpenChange}
        fileIds={["a"]}
        filenames={{ a: "kick.wav" }}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Copy 1" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    expect(pickFolder).toHaveBeenCalled();
    const grant = calls.find((call) => call.url.includes("/grants"));
    expect(grant?.body).toEqual({
      extensionId: "drop-rules-v2",
      directoryPath: "D:/Packs",
    });
    const apply = calls.find((call) => call.url.endsWith("/plans/plan_1/apply"));
    expect(apply?.body).toEqual(review);
  });
});
