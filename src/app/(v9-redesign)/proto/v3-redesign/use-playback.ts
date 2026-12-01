"use client";

// Real audition: the V9.1 transport drives the app's own audio stream instead
// of a 10 Hz fiction. The surface's contract is unchanged — id, position,
// playing, load, toggle, seek, stop, reset — so every call site keeps its
// shape and the sound is the library's actual file.
//
// The chips are real too: rate is `playbackRate`, gain is a Web Audio gain
// node, output is `setSinkId`, and a region loop seeks back to the in point.

import { useCallback, useEffect, useRef, useState } from "react";

type PlaybackState = {
  id: string | null;
  position: number;
  playing: boolean;
};

type Region = { fileId: string; start: number; end: number };

type SinkAudio = HTMLAudioElement & {
  setSinkId?: (deviceId: string) => Promise<void>;
};

export function usePlayback() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const idRef = useRef<string | null>(null);
  const durationRef = useRef(0);
  const rateRef = useRef(1);
  const loopRef = useRef(false);
  const loopModeRef = useRef("off");
  const regionRef = useRef<Region | null>(null);
  const gainDbRef = useRef(0);
  const contextRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const [state, setState] = useState<PlaybackState>({
    id: null,
    position: 0,
    playing: false,
  });
  const stateRef = useRef(state);
  stateRef.current = state;

  const audio = useCallback(() => {
    if (audioRef.current) return audioRef.current;
    const element = new Audio();
    element.preload = "metadata";
    element.addEventListener("timeupdate", () => {
      if (!idRef.current) return;
      const region = regionRef.current;
      if (
        loopModeRef.current === "region" &&
        region &&
        region.fileId === idRef.current &&
        region.end > region.start &&
        element.currentTime >= region.end - 0.03
      ) {
        element.currentTime = region.start;
      }
      setState((prev) =>
        prev.id === idRef.current ? { ...prev, position: element.currentTime } : prev,
      );
    });
    element.addEventListener("play", () => {
      setState((prev) => (prev.id ? { ...prev, playing: true } : prev));
    });
    element.addEventListener("pause", () => {
      setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
    });
    element.addEventListener("ended", () => {
      setState((prev) =>
        prev.id
          ? { ...prev, playing: false, position: durationRef.current }
          : prev,
      );
    });
    element.addEventListener("error", () => {
      setState((prev) => ({ ...prev, playing: false }));
    });
    audioRef.current = element;
    return element;
  }, []);

  /** The element must be routed through Web Audio once, on a user gesture. */
  const ensureGain = useCallback(() => {
    if (gainRef.current) return;
    const element = audio();
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return;
    try {
      const context = new Ctor();
      const source = context.createMediaElementSource(element);
      const gain = context.createGain();
      source.connect(gain);
      gain.connect(context.destination);
      gain.gain.value = 10 ** (gainDbRef.current / 20);
      contextRef.current = context;
      gainRef.current = gain;
    } catch {
      // A second source for the same element throws; the first graph stands.
    }
  }, [audio]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      audioRef.current = null;
      void contextRef.current?.close().catch(() => {});
      contextRef.current = null;
      gainRef.current = null;
    };
  }, []);

  /** Point the transport at another asset; always stops the previous one. */
  const load = useCallback(
    (id: string | null, durationSec: number) => {
      const element = audio();
      durationRef.current = Math.max(0, durationSec);
      if (idRef.current === id) return;
      element.pause();
      idRef.current = id;
      element.src = id ? `/api/audio?id=${encodeURIComponent(id)}` : "";
      element.currentTime = 0;
      element.playbackRate = rateRef.current;
      element.loop = loopRef.current;
      setState({ id, position: 0, playing: false });
    },
    [audio],
  );

  const setRate = useCallback(
    (rate: number) => {
      rateRef.current = rate;
      const element = audio();
      element.playbackRate = rate;
    },
    [audio],
  );

  /** `off` and `region` leave the element alone; `file` repeats the sound. */
  const setLoop = useCallback(
    (mode: string) => {
      loopModeRef.current = mode;
      loopRef.current = mode === "file";
      const element = audio();
      element.loop = loopRef.current;
    },
    [audio],
  );

  /** The pane's in/out points, applied while the region loop is selected. */
  const setRegion = useCallback((fileId: string, start: number, end: number) => {
    regionRef.current = { fileId, start, end };
  }, []);

  const setGain = useCallback(
    (db: number) => {
      gainDbRef.current = db;
      ensureGain();
      if (gainRef.current) {
        gainRef.current.gain.value = 10 ** (db / 20);
      }
    },
    [ensureGain],
  );

  const setSink = useCallback(
    (deviceId: string) => {
      const element = audio() as SinkAudio;
      if (typeof element.setSinkId !== "function") return;
      void element.setSinkId(deviceId).catch(() => {});
    },
    [audio],
  );

  const toggle = useCallback(() => {
    const element = audio();
    if (!idRef.current) return;
    ensureGain();
    void contextRef.current?.resume().catch(() => {});
    if (element.paused) {
      void element.play().catch(() => {});
    } else {
      element.pause();
    }
  }, [audio, ensureGain]);

  const seek = useCallback(
    (fraction: number) => {
      const element = audio();
      if (!idRef.current) return;
      const clamped = Math.max(0, Math.min(1, fraction));
      const at = clamped * durationRef.current;
      element.currentTime = at;
      setState((prev) => ({ ...prev, position: at }));
    },
    [audio],
  );

  const stop = useCallback(() => {
    audioRef.current?.pause();
    setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
  }, []);

  const reset = useCallback(() => {
    const element = audioRef.current;
    if (element) {
      element.pause();
      element.removeAttribute("src");
    }
    idRef.current = null;
    durationRef.current = 0;
    setState({ id: null, position: 0, playing: false });
  }, []);

  return {
    id: state.id,
    position: state.position,
    playing: state.playing,
    load,
    toggle,
    seek,
    stop,
    reset,
    setRate,
    setLoop,
    setRegion,
    setGain,
    setSink,
    current: stateRef.current,
  };
}

export type PlaybackApi = ReturnType<typeof usePlayback>;
