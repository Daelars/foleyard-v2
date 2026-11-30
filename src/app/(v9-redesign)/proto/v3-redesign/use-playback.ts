"use client";

// PROTOTYPE ONLY — simulated audition. There is no audio element in this
// route, so "playing" is a 10 Hz position tick against the fixture duration.
// The point is the transport's state machine (id, position, playing), not the
// sound: selection changes reset it, seeking clamps it, the end stops it.

import { useCallback, useEffect, useRef, useState } from "react";

type PlaybackState = {
  id: string | null;
  position: number;
  playing: boolean;
};

const TICK_MS = 100;

export function usePlayback() {
  const [state, setState] = useState<PlaybackState>({
    id: null,
    position: 0,
    playing: false,
  });
  const durationRef = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;

  /** Point the transport at another asset; always stops the previous one. */
  const load = useCallback((id: string | null, durationSec: number) => {
    durationRef.current = Math.max(0, durationSec);
    setState((prev) => {
      if (prev.id === id) return prev;
      return { id, position: 0, playing: false };
    });
  }, []);

  const toggle = useCallback(() => {
    setState((prev) => {
      if (!prev.id) return prev;
      if (prev.playing) return { ...prev, playing: false };
      const atEnd = prev.position >= durationRef.current - 0.05;
      return { id: prev.id, position: atEnd ? 0 : prev.position, playing: true };
    });
  }, []);

  const seek = useCallback((fraction: number) => {
    const clamped = Math.max(0, Math.min(1, fraction));
    setState((prev) =>
      prev.id
        ? { ...prev, position: clamped * durationRef.current }
        : prev,
    );
  }, []);

  const stop = useCallback(() => {
    setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
  }, []);

  useEffect(() => {
    if (!state.playing) return;
    const timer = window.setInterval(() => {
      setState((prev) => {
        if (!prev.playing) return prev;
        const next = prev.position + TICK_MS / 1000;
        if (next >= durationRef.current) {
          return { ...prev, position: durationRef.current, playing: false };
        }
        return { ...prev, position: next };
      });
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [state.playing]);

  const reset = useCallback(() => {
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
    current: stateRef.current,
  };
}

export type PlaybackApi = ReturnType<typeof usePlayback>;
