import { type CSSProperties, type ReactNode } from 'react';
import { type ColorValue } from '../tokens';
interface BaseProps {
    className?: string;
    style?: CSSProperties;
    /** Describes the visual for screen readers. */
    'aria-label'?: string;
}
export interface DotBarSegment {
    id: string;
    value: number;
    color: ColorValue;
}
export interface DotBarProps extends BaseProps {
    segments: readonly DotBarSegment[];
    /** Full scale. Defaults to the sum of the segments. */
    max?: number;
    /** Height in pixels. Defaults to 84. */
    height?: number;
    /** Ride a white front along the end of the fill, for while values are still arriving. */
    scanning?: boolean;
    /** Shrinking segments shed particles from their trailing edge. On by default. */
    dissolve?: boolean;
    /** Seconds to ease toward new values. Defaults to 0.6; use 0 when you animate values yourself. */
    transition?: number;
    /** Spotlighted segment. Leave undefined to follow the surrounding <Spotlight>. */
    focus?: string | null;
    onFocusChange?: (id: string | null) => void;
    /** Corner radius. Defaults to 10. */
    radius?: number;
    /** Dot size and gap in pixels. */
    dot?: number;
    gap?: number;
    /** Bloom strength, 0–2. */
    glow?: number;
    /** Draw dim dots on the empty track. On by default. */
    track?: boolean;
    /** Overlaid content, e.g. a slider thumb. */
    children?: ReactNode;
}
/** The segmented, glowing dot-matrix bar. */
export declare function DotBar({ segments, max, height, scanning, dissolve, transition, focus, onFocusChange, radius, dot, gap, glow, track, className, style, children, 'aria-label': ariaLabel, }: DotBarProps): import("react").JSX.Element;
export interface DotProgressProps extends BaseProps {
    /** 0–1. Ignored while indeterminate. */
    value?: number;
    /** Sweep a comet along the track for work of unknown length. */
    indeterminate?: boolean;
    color?: ColorValue;
    /** Defaults to 14. */
    height?: number;
    /** Glow front at the end of the fill. */
    scanning?: boolean;
    /** Shed particles when the value drops. Off by default. */
    dissolve?: boolean;
    glow?: number;
}
export declare function DotProgress({ value, indeterminate, color, height, scanning, dissolve, glow, className, style, 'aria-label': ariaLabel, }: DotProgressProps): import("react").JSX.Element;
export interface DotSliderProps extends BaseProps {
    value: number;
    onChange: (value: number) => void;
    min?: number;
    max?: number;
    step?: number;
    color?: ColorValue;
    /** Defaults to 26. */
    height?: number;
    disabled?: boolean;
    /** Shed particles when dragged down. */
    dissolve?: boolean;
}
/** A range input drawn as a dot bar. The native input stays on top for keyboard and screen readers. */
export declare function DotSlider({ value, onChange, min, max, step, color, height, disabled, dissolve, className, style, 'aria-label': ariaLabel, }: DotSliderProps): import("react").JSX.Element;
export interface DotChartProps extends BaseProps {
    data: readonly number[];
    /** Full scale. Defaults to the largest value. */
    max?: number;
    color?: ColorValue;
    /** Defaults to 120. */
    height?: number;
    dot?: number;
    gap?: number;
    glow?: number;
    /** Controlled hovered index. */
    focus?: number | null;
    onFocusChange?: (index: number | null) => void;
    /** Content for the hover tooltip. */
    tooltip?: (index: number, value: number) => ReactNode;
}
/** A bar chart whose columns fill with dots from the bottom. */
export declare function DotChart({ data, max, color, height, dot, gap, glow, focus, onFocusChange, tooltip, className, style, 'aria-label': ariaLabel, }: DotChartProps): import("react").JSX.Element;
export interface DotRingProps extends BaseProps {
    /** 0–1. */
    value: number;
    color?: ColorValue;
    /** Diameter in pixels. Defaults to 120. */
    size?: number;
    /** Concentric rings of dots. Defaults to 3. */
    rings?: number;
    /** Degrees of sweep. 360 for a full ring; e.g. 270 for a gauge open at the bottom. */
    arc?: number;
    dot?: number;
    gap?: number;
    glow?: number;
    /** Centred content, e.g. a percentage. */
    children?: ReactNode;
}
export declare function DotRing({ value, color, size, rings, arc, dot, gap, glow, children, className, style, 'aria-label': ariaLabel, }: DotRingProps): import("react").JSX.Element;
export interface DotHeatmapProps extends BaseProps {
    /** Columns of rows, each 0–1 (e.g. weeks of days). */
    data: readonly (readonly number[])[];
    color?: ColorValue;
    /** Cell size in pixels. Defaults to 10. */
    cell?: number;
    gap?: number;
    glow?: number;
    onFocusChange?: (cell: readonly [number, number] | null) => void;
    /** Content for the hover tooltip. */
    tooltip?: (column: number, row: number, value: number) => ReactNode;
}
export declare function DotHeatmap({ data, color, cell, gap, glow, onFocusChange, tooltip, className, style, 'aria-label': ariaLabel, }: DotHeatmapProps): import("react").JSX.Element;
export interface DotSpinnerProps {
    /** Pixel size. Defaults to 14. */
    size?: number;
    color?: ColorValue;
    className?: string;
    label?: string;
}
/** A 3×3 grid of dots that light in a chase. Pure CSS. */
export declare function DotSpinner({ size, color, className, label }: DotSpinnerProps): import("react").JSX.Element;
export {};
