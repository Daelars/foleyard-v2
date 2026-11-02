// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FileRecord } from "@/app/library/types";
import type { V2ResolvedContribution } from "@yard-core";

const invoke = vi.hoisted(() => vi.fn());

vi.mock("@/lib/extensions-v2/contributions", () => ({
  invokeV2Command: invoke,
}));
vi.mock("@/components/AudioPlayer/use-waveform-peaks", () => ({
  useWaveformPeaks: () => [0.2, 0.6, 0.4],
}));
vi.mock("@/components/ui/waveform", () => ({
  Waveform: () => <div data-testid="waveform" />,
}));

import { V3DossierPane } from "./dossier-pane";

// Area: the dossier pane (V8 v4 variant C). It reads real library fields,
// tags, collection membership and context-menu contributions; destructive
// removal arms the shared inline confirm; analysis slots stay empty until the
// analysis branch supplies content.

const file: FileRecord = {
  id: "f1",
  filename: "rain-hit.wav",
  path: "/library/rain-hit.wav",
  directory: "/library",
  format: ".wav",
  duration: 1.6,
  sampleRate: 48000,
  bitDepth: 24,
  channels: 2,
  fileSize: 240_000,
  isFavorite: false,
  tags: [{ id: "t1", name: "rain", origin: "manual" }],
  collections: [{ id: "c1", name: "Session" }],
};

const allTags = [
  { id: "t1", name: "rain", color: "#888888" },
  { id: "t2", name: "impact", color: "#888888" },
];

function props(overrides: Record<string, unknown> = {}) {
  return {
    file,
    allTags,
    onClose: vi.fn(),
    onToggleFavorite: vi.fn(async () => {}),
    onToggleTag: vi.fn(async () => {}),
    onOpenFile: vi.fn(),
    onRemoveFile: vi.fn(async () => {}),
    ...overrides,
  };
}

beforeEach(() => {
  invoke.mockReset();
});

describe("dossier pane", () => {
  it("renders identity, technical fields and collection placement", () => {
    const { container } = render(<V3DossierPane {...props()} />);

    expect(
      screen.getByRole("heading", { name: "rain-hit.wav" }).textContent,
    ).toBe("rain-hit.wav");
    expect(screen.getByText("/library")).toBeTruthy();
    expect(screen.getByText("0:01")).toBeTruthy();
    expect(container.querySelector(".ds-ext")?.textContent).toBe(".wav");
    expect(screen.getByText("48 kHz")).toBeTruthy();
    expect(screen.getByText("2 ch")).toBeTruthy();
    expect(screen.getByText("234 KB")).toBeTruthy();
    expect(screen.getByText("Session")).toBeTruthy();
    expect(screen.getByTestId("waveform")).toBeTruthy();
  });

  it("removes an attached tag and attaches one picked from the tag list", () => {
    const onToggleTag = vi.fn(async () => {});
    const { container } = render(
      <V3DossierPane {...props({ onToggleTag })} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove tag rain" }));
    expect(onToggleTag).toHaveBeenCalledWith("f1", "t1");

    const input = screen.getByRole("combobox", { name: "Add tag" });
    fireEvent.change(input, { target: { value: "impact" } });
    const form = container.querySelector("form");
    expect(form).toBeTruthy();
    fireEvent.submit(form!);
    expect(onToggleTag).toHaveBeenCalledWith("f1", "t2");
  });

  it("arms the inline confirm before removing the file from the library", () => {
    const onRemoveFile = vi.fn(async () => {});
    render(<V3DossierPane {...props({ onRemoveFile })} />);

    fireEvent.click(screen.getByRole("button", { name: "File actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove from library" }));
    expect(onRemoveFile).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Confirm remove" }));
    expect(onRemoveFile).toHaveBeenCalledWith(file);
  });

  it("lists resolved context-menu contributions and invokes them", () => {
    const onV2Command = vi.fn();
    const item: V2ResolvedContribution = {
      key: "sound-shelf-v2.row-add",
      extensionId: "sound-shelf-v2",
      extensionName: "Sound Shelf",
      commandId: "sound-shelf-v2.add",
      title: "Add to Shelf (v2)",
      contributionId: "sound-shelf-v2.row-add",
      contributionType: "file-context-menu",
      point: "context-menu",
      order: 1,
      availability: { available: true },
    };

    render(
      <V3DossierPane
        {...props({ onV2Command, v2Items: [item] })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "File actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Add to Shelf (v2)" }));
    expect(onV2Command).toHaveBeenCalledWith(item);
  });

  it("renders nothing for analysis slots until content is provided", () => {
    const { container, rerender } = render(<V3DossierPane {...props()} />);
    expect(container.querySelector("[data-dossier-slot]")).toBeNull();

    rerender(
      <V3DossierPane
        {...props()}
        slots={{
          levels: <span>peak -6 dB</span>,
          regions: <span>region 1</span>,
          compare: <span>blind A/B</span>,
        }}
      />,
    );
    expect(screen.getByText("peak -6 dB")).toBeTruthy();
    expect(screen.getByText("region 1")).toBeTruthy();
    expect(screen.getByText("blind A/B")).toBeTruthy();
  });

  it("loads the existing similar-sounds command and opens a match", async () => {
    invoke.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        ok: true,
        outcome: {
          kind: "immediate",
          value: {
            matches: [
              JSON.stringify({
                fileId: "f2",
                filename: "thunder-close.wav",
                score: 0.92,
              }),
            ],
          },
        },
      },
    });
    const onOpenFile = vi.fn();

    render(
      <V3DossierPane
        {...props({ onOpenFile, similarEnabled: true })}
      />,
    );

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith({
        extensionId: "auto-tag-v2",
        commandId: "auto-tag-v2.find-similar",
        fileIds: ["f1"],
      }),
    );
    fireEvent.click(await screen.findByText("thunder-close.wav"));
    expect(onOpenFile).toHaveBeenCalledWith("f2");
    expect(screen.getByText("92%")).toBeTruthy();
  });

  it("hides the similar panel when Auto Tag is not enabled", () => {
    render(<V3DossierPane {...props()} />);
    expect(screen.queryByRole("heading", { name: /Similar/ })).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });
});
