// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FileRecord } from "@/app/library/types";

const invoke = vi.hoisted(() => vi.fn());

vi.mock("@/lib/extensions-v2/contributions", () => ({
  invokeV2Command: invoke,
}));
vi.mock("@/components/AudioPlayer/use-waveform-peaks", () => ({
  useWaveformPeaks: () => [0.2, 0.6, 0.4],
}));
vi.mock("@/lib/client-waveform", () => ({
  computeAndCachePeaks: vi.fn(async () => []),
}));
vi.mock("@/components/dotlight", () => ({
  DotChart: () => <div className="dl-dotchart" />,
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
    onToggleTag: vi.fn(async () => {}),
    onOpenFile: vi.fn(),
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
    expect(screen.getByText("0:02")).toBeTruthy();
    expect(container.querySelector(".ds-ext")?.textContent).toBe(".wav");
    expect(screen.getByText("48 kHz")).toBeTruthy();
    expect(screen.getByText("Stereo")).toBeTruthy();
    expect(screen.getByText("234 KB")).toBeTruthy();
    expect(screen.getByText("Session")).toBeTruthy();
    expect(container.querySelector(".ds-sleeve .dl-dotchart")).toBeTruthy();
  });

  it("renders the file's age in the spec line now that rows omit it", () => {
    render(
      <V3DossierPane
        {...props({ file: { ...file, mtimeMs: Date.now() - 2 * 3_600_000 } })}
      />,
    );
    expect(screen.getByText("Modified 2h ago")).toBeTruthy();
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
    expect(screen.getByText("0.92")).toBeTruthy();
  });

  it("hides the similar panel when Auto Tag is not enabled", () => {
    render(<V3DossierPane {...props()} />);
    expect(screen.queryByRole("heading", { name: /Similar/ })).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });
});
