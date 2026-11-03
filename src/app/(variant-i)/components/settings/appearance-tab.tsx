"use client";

import { Monitor } from "lucide-react";

import type { AppearanceTabProps } from "@/components/settings/types";

import { Block, Chip, SettingsButton, TabHead } from "./parts";

export function V3SettingsAppearanceTab({ zoom = 100, onUpdateZoom }: AppearanceTabProps) {
  const handleSliderChange = (value: number) => {
    onUpdateZoom?.(value);
  };

  const handleResetZoom = () => {
    onUpdateZoom?.(100);
  };

  return (
    <div className="v8s-tab">
      <TabHead title="Appearance">Customize how Foleyard looks on your display.</TabHead>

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
