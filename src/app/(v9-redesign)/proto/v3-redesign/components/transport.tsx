"use client";

// PROTOTYPE ONLY — the persistent transport bar. One row at the bottom of the
// shell across every mode: the sound you are auditioning does not belong to a
// screen. Play is the single place the accent is allowed to fill.

import { useState } from "react";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";

import { formatClock, type Asset } from "../fixtures";
import type { Playback } from "./dossier";
import { Waveform } from "./waveform";

export function Transport({
  asset,
  playback,
  onOpen,
}: {
  asset: Asset | null;
  playback: Playback;
  onOpen: (assetId: string) => void;
}) {
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(78);

  const isThis = Boolean(asset && playback.id === asset.id);
  const playing = isThis && playback.playing;
  const position = isThis ? playback.position : 0;
  const duration = asset?.durationSec ?? 0;
  const progress = duration > 0 ? position / duration : 0;

  return (
    <div className="fy-transport" role="group" aria-label="Transport">
      <button
        type="button"
        className="fy-play"
        aria-label={
          asset
            ? playing
              ? `Pause ${asset.filename}`
              : `Audition ${asset.filename}`
            : "Nothing selected to audition"
        }
        aria-pressed={playing}
        disabled={!asset}
        onClick={playback.toggle}
      >
        {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
      </button>

      <div className="fy-transport-id">
        {asset ? (
          <>
            <button
              type="button"
              className="fy-transport-name"
              title={`Open ${asset.filename}`}
              onClick={() => onOpen(asset.id)}
            >
              {asset.filename}
            </button>
            <span className="fy-transport-sub mono">
              {asset.format} · {asset.sampleRate} · {asset.channels}
            </span>
          </>
        ) : (
          <span className="fy-transport-empty">
            Select a sound to audition — <kbd className="fy-kbd">Space</kbd>
          </span>
        )}
      </div>

      <div className="fy-transport-wave">
        <Waveform
          peaks={asset?.peaks ?? []}
          progress={progress}
          bars={150}
          height={52}
          duration={asset?.durationSec}
          onSeek={asset ? playback.seek : undefined}
          label="Scrub the transport"
        />
      </div>

      <span className="fy-transport-time mono">
        {formatClock(position)}
        <span className="fy-transport-sep">/</span>
        {formatClock(duration)}
      </span>

      <div className="fy-volume">
        <button
          type="button"
          className="fy-icon-btn fy-icon-btn--sm"
          aria-label={muted ? "Unmute" : "Mute"}
          aria-pressed={muted}
          onClick={() => setMuted((value) => !value)}
        >
          {muted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
        </button>
        <input
          type="range"
          className="fy-volume-range"
          min={0}
          max={100}
          step={1}
          value={muted ? 0 : volume}
          aria-label="Output volume"
          onChange={(event) => {
            const next = Number(event.target.value);
            setVolume(next);
            setMuted(next === 0);
          }}
        />
      </div>
    </div>
  );
}
