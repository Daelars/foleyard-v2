"use client";

// Real audition: the V9.1 transport drives the app's own audio stream instead
// of a 10 Hz fiction. The surface's contract is unchanged — id, position,
// playing, load, toggle, seek, stop, reset — so every call site keeps its
// shape and the sound is the library's actual file.

import { useCallback, useEffect, useRef, useState } from "react";

type PlaybackState = {
  id: string | null;
  position: number;
  playing: boolean;
};

export function usePlayback() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const idRef = useRef<string | null>(null);
  const durationRef = useRef(0);
  const rateRef = useRef(1);
  const loopRef = useRef(false);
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
    element.preload = "auto";
    element.addEventListener("timeupdate", () => {
      if (!idRef.current) return;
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

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      audioRef.current = null;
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
      loopRef.current = mode === "file";
      const element = audio();
      element.loop = loopRef.current;
    },
    [audio],
  );

  const toggle = useCallback(() => {
    const element = audio();
    if (!idRef.current) return;
    if (element.paused) {
      void element.play().catch(() => {});
    } else {
      element.pause();
    }
  }, [audio]);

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
    current: stateRef.current,
  };
}

export type PlaybackApi = ReturnType<typeof usePlayback>;
