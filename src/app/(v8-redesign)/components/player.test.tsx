// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/client-waveform", () => ({
  computeAndCachePeaks: vi.fn(async () => [0.2, 0.6, 0.9, 0.4, 0.7, 0.3]),
}));
vi.mock("@/components/dotlight", () => ({
  DotChart: () => null,
}));

import { V3AudioPlayer, type AudioPlayerProps } from "./player";

/** The player record plus the technical columns `/api/files` also returns. */
type TestFile = NonNullable<AudioPlayerProps["selectedFile"]> & {
  sampleRate?: number | null;
  channels?: number | null;
};

// Area: app-v3 player adapter, V8 pill-to-deck. The deck keeps only the
// verbs heard between sounds (loop, collection, tag, favourite, play) and
// folds volume, autoplay and speed into one More layer. Loop and speed are
// real HTMLAudioElement state; tags and collections go through the app's
// tag/collection callbacks.

class FakeAudio extends EventTarget {
  static instances: FakeAudio[] = [];

  src = "";
  preload = "";
  volume = 1;
  currentTime = 0;
  duration = 0;
  paused = true;
  loop = false;
  playbackRate = 1;

  constructor(src?: string) {
    super();
    this.src = src ?? "";
    FakeAudio.instances.push(this);
  }

  play() {
    this.paused = false;
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  }

  load() {}

  removeAttribute() {}
}

class FakeResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const FILE: TestFile = {
  id: "f1",
  filename: "rain.wav",
  path: "C:/sounds/rain.wav",
  format: "wav",
  duration: 32,
  fileSize: 1024,
  mtimeMs: 1,
  isFavorite: false,
  tags: [{ id: "t1", name: "rain" }],
  collections: [{ id: "c1", name: "Field recordings" }],
};

/** The same sound with the technical columns `/api/files` returns. */
const FILE_WITH_META: TestFile = {
  ...FILE,
  sampleRate: 48000,
  channels: 2,
};

function baseProps() {
  return {
    selectedFile: FILE,
    onClose: vi.fn(),
    onToggleFavorite: vi.fn(async () => {}),
    onNext: vi.fn(),
    onPrev: vi.fn(),
    autoplay: false,
    onToggleAutoplay: vi.fn(),
    nextTitle: null,
    collections: [
      { id: "c1", name: "Field recordings", fileCount: 2 },
      { id: "c2", name: "Storm picks", fileCount: 3 },
      { id: "c3", name: "Rain only", isSmart: true },
    ],
    onAddToCollection: vi.fn(async () => {}),
    onCreateCollection: vi.fn(),
    tags: [
      { id: "t1", name: "rain" },
      { id: "t2", name: "storm" },
    ],
    onToggleTag: vi.fn(async () => {}),
  };
}

beforeEach(() => {
  FakeAudio.instances = [];
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
});

/** Render, then let the waveform fetch settle so React updates stay inside act. */
async function renderPlayer(
  props: React.ComponentProps<typeof V3AudioPlayer> = baseProps(),
) {
  const result = render(<V3AudioPlayer {...props} />);
  await act(async () => {});
  return result;
}

describe("V3AudioPlayer (V8 deck)", () => {
  it("keeps the deck's verbs and hides the settings behind More", async () => {
    await renderPlayer();

    expect(screen.getByRole("button", { name: "Loop" })).toBeTruthy();
    // The collection chip names the sound's collection, like the prototype.
    expect(screen.getByRole("button", { name: "Field recordings" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add to" })).toBeNull();
    expect(screen.getByRole("button", { name: "#rain" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Favourite" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pause audio" })).toBeTruthy();
    // No send targets exist in the app, so the deck has no Send chip.
    expect(screen.queryByRole("button", { name: /Send/ })).toBeNull();
    // Settings stay folded away.
    expect(screen.queryByRole("slider", { name: "Volume" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Autoplay/ })).toBeNull();
  });

  it("plays and pauses the real element, and favourites through the callback", async () => {
    const props = baseProps();
    await renderPlayer(props);

    expect(FakeAudio.instances[0]?.paused).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Pause audio" }));
    expect(FakeAudio.instances[0]?.paused).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Favourite" }));
    expect(props.onToggleFavorite).toHaveBeenCalledWith("f1");
  });

  it("loops the audio element from the Loop layer", async () => {
    await renderPlayer();

    fireEvent.click(screen.getByRole("button", { name: "Loop" }));
    fireEvent.click(screen.getByRole("button", { name: /Loop file/ }));

    expect(FakeAudio.instances[0]?.loop).toBe(true);
    expect(screen.getByRole("button", { name: "Looping" })).toBeTruthy();
  });

  it("sets native playbackRate from the More speed submenu", async () => {
    await renderPlayer();

    fireEvent.click(screen.getByRole("button", { name: "More controls" }));
    fireEvent.click(screen.getByRole("button", { name: /Speed/ }));
    fireEvent.click(screen.getByRole("button", { name: "1.50×" }));

    expect(FakeAudio.instances[0]?.playbackRate).toBe(1.5);
  });

  it("toggles autoplay from More", async () => {
    const props = baseProps();
    await renderPlayer(props);

    fireEvent.click(screen.getByRole("button", { name: "More controls" }));
    fireEvent.click(screen.getByRole("button", { name: /Autoplay/ }));

    expect(props.onToggleAutoplay).toHaveBeenCalledWith(true);
  });

  it("shows the filed collection and files the sound into another", async () => {
    const props = baseProps();
    await renderPlayer(props);

    fireEvent.click(screen.getByRole("button", { name: "Field recordings" }));
    const layer = screen.getByRole("dialog", { name: "Add to collection" });
    // The picker marks the collection the sound already belongs to.
    expect(
      within(layer)
        .getByRole("button", { name: /Field recordings/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.click(within(layer).getByRole("button", { name: /Storm picks/ }));

    expect(props.onAddToCollection).toHaveBeenCalledWith("c2");
    // The chip now names the collection just filed into.
    expect(screen.getByRole("button", { name: "Storm picks" })).toBeTruthy();
  });

  it("falls back to Add to when the sound is in no collection", async () => {
    const props = baseProps();
    props.selectedFile = { ...FILE, collections: [] };
    await renderPlayer(props);

    expect(screen.getByRole("button", { name: "Add to" })).toBeTruthy();
  });

  it("toggles a tag through the player's tag layer", async () => {
    const props = baseProps();
    await renderPlayer(props);

    fireEvent.click(screen.getByRole("button", { name: "#rain" }));
    const layer = screen.getByRole("dialog", { name: "Tags" });
    // The chip's checklist marks the tag the sound already carries.
    expect(
      within(layer).getByRole("button", { name: "#rain" }).getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.click(within(layer).getByRole("button", { name: "#storm" }));

    expect(props.onToggleTag).toHaveBeenCalledWith("f1", "t2");
  });

  it("collapses to the pill and back without losing the transport", async () => {
    await renderPlayer();
    expect(screen.getByRole("slider", { name: /Seek through rain.wav/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Collapse player" }));
    expect(screen.queryByRole("slider", { name: /Seek through rain.wav/ })).toBeNull();
    expect(screen.getByRole("button", { name: "More controls" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Expand player" }));
    expect(screen.getByRole("slider", { name: /Seek through rain.wav/ })).toBeTruthy();
  });

  it("reads the deck's meta from the real technical columns", async () => {
    const props = baseProps();
    props.selectedFile = FILE_WITH_META;
    const { container } = await renderPlayer(props);

    expect(screen.getByText("WAV · 48 kHz · Stereo")).toBeTruthy();
    // The clock is the prototype's zero-padded mm:ss either side of the slash.
    expect(container.querySelector(".v8p-clock")?.textContent).toBe("00:00/00:32");
  });

  it("omits the technical columns the scan has not read", async () => {
    await renderPlayer();

    expect(screen.getByText("WAV")).toBeTruthy();
    expect(screen.queryByText(/kHz/)).toBeNull();
  });

  it("states the mono/stereo count from the real channels", async () => {
    const props = baseProps();
    props.selectedFile = { ...FILE, sampleRate: 48000, channels: 1 };
    await renderPlayer(props);

    expect(screen.getByText(/Mono$/)).toBeTruthy();
  });

  it("keeps the pill's clock in the prototype's format", async () => {
    const props = baseProps();
    props.selectedFile = FILE_WITH_META;
    await renderPlayer(props);

    fireEvent.click(screen.getByRole("button", { name: "Collapse player" }));

    expect(screen.getByText("WAV · 00:00 / 00:32")).toBeTruthy();
  });

  it("marks a favourite as a filled star", async () => {
    const props = baseProps();
    props.selectedFile = { ...FILE, isFavorite: true };
    const { container } = await renderPlayer(props);

    const button = screen.getByRole("button", { name: "Unfavourite" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector(".v8p-star-on")).toBeTruthy();
  });

  it("closes the player from More", async () => {
    const props = baseProps();
    await renderPlayer(props);

    fireEvent.click(screen.getByRole("button", { name: "More controls" }));
    fireEvent.click(screen.getByRole("button", { name: "Close player" }));

    expect(props.onClose).toHaveBeenCalled();
  });
});

describe("V3AudioPlayer (nothing loaded)", () => {
  // The prototype always renders the transport outside first run; with no
  // sound it reads "No sound selected" over a dash, a zero clock and the
  // chips that need a file disabled rather than faking one.
  function emptyProps() {
    return { ...baseProps(), selectedFile: null };
  }

  it("renders the deck's empty state instead of nothing", async () => {
    const { container } = await renderPlayer(emptyProps());

    expect(screen.getByText("No sound selected")).toBeTruthy();
    expect(container.querySelector(".v8p-sub")?.textContent).toBe("—");
    expect(container.querySelector(".v8p-clock")?.textContent).toBe(
      "00:00/00:00",
    );
    // No sound means no audio element and no peak bars.
    expect(FakeAudio.instances).toHaveLength(0);
    expect(container.querySelectorAll(".v8p-wave-bars i")).toHaveLength(0);
  });

  it("disables the verbs that need a loaded sound", async () => {
    await renderPlayer(emptyProps());

    expect(
      screen.getByRole("button", { name: "Add to" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "Tag" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "Favourite" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "Play audio" }).hasAttribute("disabled"),
    ).toBe(true);
    // Loop is a setting, not a file verb, so it stays live.
    expect(
      screen.getByRole("button", { name: "Loop" }).hasAttribute("disabled"),
    ).toBe(false);
  });

  it("collapses the empty deck to the pill and back", async () => {
    await renderPlayer(emptyProps());

    fireEvent.click(screen.getByRole("button", { name: "Collapse player" }));
    expect(screen.getByText("No sound selected")).toBeTruthy();
    expect(screen.queryByRole("slider", { name: "Scrub the deck" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Expand player" }));
    expect(screen.getByRole("slider", { name: "Scrub the deck" })).toBeTruthy();
  });
});
