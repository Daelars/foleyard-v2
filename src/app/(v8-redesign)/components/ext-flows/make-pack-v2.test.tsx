// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { requestMakePack } from "@/lib/make-pack-request";

import { V3MakePackV2Dialog } from "./make-pack-v2";

const { pickFolder } = vi.hoisted(() => ({
  pickFolder: vi.fn(async () => ({ ok: true, path: "D:/Packs" })),
}));

vi.mock("@/lib/desktop", () => ({
  isDesktopApp: () => true,
  getDesktopBridge: () => ({ pickFolder }),
}));

// Area: V8 flow dialogs. The Make Pack dialog reads the real make-pack-v2
// source records for its counts, keeps the destination grant from the
// desktop folder picker, and the palette's make-pack entries open it.

function jsonResponse(body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
}

function stubFetch() {
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/sources/shelf")) {
      return jsonResponse({ ok: true, source: "shelf", fileIds: ["a", "b", "c"] });
    }
    if (url.endsWith("/sources/recent")) {
      return jsonResponse({ ok: true, source: "recent", fileIds: ["r1"] });
    }
    if (url.includes("/grants")) {
      return jsonResponse({ ok: true, grantId: "grant_1", path: "D:/Packs" });
    }
    return jsonResponse({ ok: false, error: { message: "unexpected" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("make pack dialog", () => {
  it("shows the real source counts and needs a destination before creating", async () => {
    stubFetch();
    render(
      <V3MakePackV2Dialog
        open
        onOpenChange={() => {}}
        initialSource="selection"
        initialFileIds={["x", "y"]}
      />,
    );

    expect(screen.getByRole("heading", { name: "Make Pack" })).toBeTruthy();
    const shelf = screen.getByText("Sound Shelf").closest("label");
    const recent = screen.getByText("Recently previewed").closest("label");
    await waitFor(() => expect(shelf?.textContent).toContain("3"));
    expect(recent?.textContent).toContain("1");
    expect(screen.getByText("Current selection").closest("label")?.textContent).toContain("2");

    const create = screen.getByRole("button", { name: "Create pack" }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Choose…" }));
    await waitFor(() => expect(create.disabled).toBe(false));
    expect(pickFolder).toHaveBeenCalled();
  });

  it("opens from a palette request for a specific source", async () => {
    stubFetch();
    render(
      <V3MakePackV2Dialog
        open={false}
        onOpenChange={() => {}}
        initialSource="selection"
        initialFileIds={[]}
      />,
    );

    expect(screen.queryByRole("heading", { name: "Make Pack" })).toBeNull();
    act(() => {
      requestMakePack({ source: "shelf", fileIds: [] });
    });

    expect(screen.getByRole("heading", { name: "Make Pack" })).toBeTruthy();
    const shelfRadio = screen.getByRole("radio", { name: /Sound Shelf/ }) as HTMLInputElement;
    expect(shelfRadio.checked).toBe(true);
  });
});
