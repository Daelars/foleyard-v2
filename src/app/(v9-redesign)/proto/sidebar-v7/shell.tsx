"use client";

// PROTOTYPE ONLY — `/p/foleyard/sidebar-v7`, the frame all three bets share.
//
// Every variant puts its column on the left of the same row: v3's library
// surface in `.fy-shell`, the transport floating over it, and a column the
// reader owns between 208 and 380px. The variant brings the column and the
// main pane; this file brings the width, the handle and the transport, so the
// three bets are judged on one frame and not on three different pages.

import {
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { Transport } from "../v3-redesign/components/transport";
import type { Asset } from "../v3-redesign/fixtures";
import type { PlaybackApi } from "../v3-redesign/use-playback";

const MIN_WIDTH = 208;
const MAX_WIDTH = 380;
const DEFAULT_WIDTH = 256;
/** One arrow press is one row of the column's own rhythm, not one pixel. */
const STEP = 16;

/** The reference icon slot: 18px, the size the row grammar is drawn against. */
export const SV7_GLYPH = 18;

/** Badges stop at three digits, so a count never widens a row. */
export function cap(n: number): string {
  return n > 999 ? "999+" : String(n);
}

function clampWidth(value: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value));
}

export function Sv7Shell({
  sidebar,
  main,
  transportAsset,
  playback,
  onOpenAsset,
  label,
}: {
  sidebar: ReactNode;
  main: ReactNode;
  transportAsset: Asset | null;
  playback: PlaybackApi;
  onOpenAsset: (id: string) => void;
  label: string;
}) {
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [dragging, setDragging] = useState(false);
  const grab = useRef<{ x: number; width: number } | null>(null);

  // The handle captures the pointer, so the drag survives leaving the 6px
  // strip — the reference behaves the same way.
  const startDrag = (event: PointerEvent<HTMLSpanElement>) => {
    event.preventDefault();
    grab.current = { x: event.clientX, width };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveDrag = (event: PointerEvent<HTMLSpanElement>) => {
    const origin = grab.current;
    if (!origin) return;
    setWidth(clampWidth(origin.width + (event.clientX - origin.x)));
  };

  const endDrag = (event: PointerEvent<HTMLSpanElement>) => {
    if (!grab.current) return;
    grab.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const delta = event.key === "ArrowLeft" ? -STEP : STEP;
    setWidth((current) => clampWidth(current + delta));
  };

  return (
    <div className="sv7-row">
      <aside className="sv7-aside v4-sidebar" style={{ width }}>
        {sidebar}

        <span
          className="sv7-resize"
          data-dragging={dragging}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={MAX_WIDTH}
          aria-valuenow={width}
          tabIndex={0}
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onKeyDown}
        />
      </aside>

      {/* `v4-shell` keeps the 200px scroll reserve under the floating card. */}
      <div className="fy-shell v4-shell">
        <main className="fy-main" aria-label={label}>
          {main}
        </main>

        <div className="fy-composer v4-composer">
          <Transport
            asset={transportAsset}
            playback={playback}
            onOpen={onOpenAsset}
          />
        </div>
      </div>
    </div>
  );
}
