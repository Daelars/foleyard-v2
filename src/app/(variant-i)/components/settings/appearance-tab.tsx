"use client";

import { Monitor, Type } from "lucide-react";

import type { AppearanceTabProps } from "@/components/settings/types";
import { TYPEFACES } from "@/components/settings/typefaces";

import { Block, Chip, SettingsButton, TabHead } from "./parts";

export function V3SettingsAppearanceTab({
  zoom = 100,
  onUpdateZoom,
  typeface = "tessera",
  onTypefaceChange,
}: AppearanceTabProps) {
  const handleSliderChange = (value: number) => {
    onUpdateZoom?.(value);
  };

  const handleResetZoom = () => {
    onUpdateZoom?.(100);
  };

  const typefaceIndex = Math.max(
    0,
    TYPEFACES.findIndex((face) => face.id === typeface),
  );
  const typefaceLabel = TYPEFACES[typefaceIndex]?.label ?? "Tessera";

  return (
    <div className="v8s-tab">
      <TabHead title="Appearance">Customize how Foleyard looks on your display.</TabHead>

      <Block icon={Type} title="Typeface" meta={<Chip>{typefaceLabel}</Chip>}>
        <p className="v8s-note">The face for the whole interface.</p>
        <input
          type="range"
          className="v8s-slider"
          aria-label="Typeface"
          aria-valuetext={typefaceLabel}
          min={0}
          max={TYPEFACES.length - 1}
          step={1}
          value={typefaceIndex}
          onChange={(event) =>
            onTypefaceChange?.(TYPEFACES[Number(event.target.value)].id)
          }
        />
        <div aria-hidden className="v8s-marks mono">
          {TYPEFACES.map((face) => (
            <span key={face.id}>{face.label}</span>
          ))}
        </div>
      </Block>

      <Block icon={Monitor} title="Interface zoom" meta={<Chip>{zoom}%</Chip>}>
        <p className="v8s-note">Scale the entire UI. Useful for high-DPI screens.</p>
        <input
          type="range"
          className="v8s-slider"
          aria-label="Interface zoom"
          aria-valuetext={`${zoom}%`}
          min={50}
          max={200}
          step={5}
          value={zoom}
          onChange={(event) => handleSliderChange(Number(event.target.value))}
        />
        <div aria-hidden className="v8s-marks mono">
          <span>50%</span>
          <span>100%</span>
          <span>200%</span>
        </div>
        <div>
          <SettingsButton onClick={handleResetZoom} disabled={zoom === 100}>
            Reset to Default
          </SettingsButton>
        </div>
      </Block>
    </div>
  );
}
