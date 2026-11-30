"use client";

// PROTOTYPE ONLY — deterministic artwork for a fixture asset.
//
// A sample library lives or dies on its rows, and a grey barcode does not read
// as a sound. Every asset gets one of eight muted tones derived from its folder,
// with the waveform drawn in that tone's ink. The colour is content, not chrome:
// it never leaks into buttons, navigation or status.

import type { CSSProperties } from "react";

import type { Asset } from "../fixtures";
import { Waveform } from "./waveform";

const TONES = [
  { bg: "#1e3a38", ink: "#8fd6c9" },
  { bg: "#3a2a22", ink: "#e2a882" },
  { bg: "#282b42", ink: "#a9b0ef" },
  { bg: "#3a3220", ink: "#dcc07a" },
  { bg: "#2a3325", ink: "#a9c795" },
  { bg: "#332639", ink: "#cba6d6" },
  { bg: "#22303a", ink: "#9fc3d6" },
  { bg: "#3a2428", ink: "#e2a1a9" },
] as const;

function hash(value: string): number {
  let out = 0;
  for (let index = 0; index < value.length; index += 1) {
    out = (out * 31 + value.charCodeAt(index)) >>> 0;
  }
  return out;
}

export function toneFor(asset: Asset): { bg: string; ink: string } {
  return TONES[hash(`${asset.rootId}/${asset.folder}`) % TONES.length];
}

export function toneVars(asset: Asset): CSSProperties {
  const tone = toneFor(asset);
  return {
    "--tone-bg": tone.bg,
    "--tone-ink": tone.ink,
  } as CSSProperties;
}

export function Artwork({
  asset,
  variant = "card",
}: {
  asset: Asset;
  variant?: "card" | "table" | "neighbor";
}) {
  const tone = toneFor(asset);
  const bars = variant === "card" ? 16 : 13;
  const height = variant === "card" ? 34 : 26;

  return (
    <span
      className={`fy-art fy-art--${variant}`}
      style={{ background: tone.bg, color: tone.ink }}
      aria-hidden
    >
      <Waveform peaks={asset.peaks} bars={bars} height={height} dim />
    </span>
  );
}
