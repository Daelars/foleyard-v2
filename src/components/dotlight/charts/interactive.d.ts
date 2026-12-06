import { type ReactNode } from 'react';
import { type ColorValue } from '../tokens';
export interface FocusVariantDatum {
    label: string;
    value: number;
}
export interface FocusVariantsChartProps {
    data: readonly FocusVariantDatum[];
    /** Height of each small chart. Defaults to 150. */
    height?: number;
    color?: ColorValue;
    /** The band or ring colour used by the emphasis variants. */
    compareColor?: ColorValue;
    'aria-label'?: string;
}
/**
 * Three chart-owned focus treatments side by side: a ring on the point, a
 * highlighted column, and dimming every other point.
 */
export declare function FocusVariantsChart({ data, height, color, compareColor, 'aria-label': ariaLabel, }: FocusVariantsChartProps): import("react").JSX.Element;
export interface CrosshairDatum {
    x: number;
    y: number;
}
export interface CrosshairChartProps {
    data: readonly CrosshairDatum[];
    height?: number;
    color?: ColorValue;
    crosshairColor?: ColorValue;
    formatX?: (value: number) => string;
    formatY?: (value: number) => string;
    xLabel?: string;
    tooltip?: (datum: CrosshairDatum) => ReactNode;
    'aria-label'?: string;
}
/**
 * A vertical and horizontal dotted rule that follow the pointer, with the
 * nearest observation read out in the corner. The pointer position is chart
 * state; the rules are painted from it every frame.
 */
export declare function CrosshairChart({ data, height, color, crosshairColor, formatX, formatY, xLabel, tooltip, 'aria-label': ariaLabel, }: CrosshairChartProps): import("react").JSX.Element;
export interface PinDetailDatum {
    label: string;
    value: number;
}
export interface PinDetailChartProps {
    data: readonly PinDetailDatum[];
    height?: number;
    color?: ColorValue;
    format?: (value: number) => string;
    /** Extra rows for the pinned panel. */
    details?: (datum: PinDetailDatum) => ReactNode;
    tooltip?: (datum: PinDetailDatum) => ReactNode;
    'aria-label'?: string;
}
/** Click a bar to pin a persistent detail panel below the chart; click it again (or close) to unpin. */
export declare function PinDetailChart({ data, height, color, format, details, tooltip, 'aria-label': ariaLabel, }: PinDetailChartProps): import("react").JSX.Element;
export interface ScheduleTaskDatum {
    id: string;
    label: string;
    /** Start and end on the numeric time axis, in hours. */
    start: number;
    end: number;
    color?: ColorValue;
}
export interface ScheduleLaneDatum {
    id: string;
    label: string;
    tasks: readonly ScheduleTaskDatum[];
}
export interface ScheduleChartProps {
    lanes: readonly ScheduleLaneDatum[];
    /** Min and max of the time axis. Defaults to 0–24. */
    min?: number;
    max?: number;
    ticks?: readonly number[];
    /** Height of the chart, axes included. */
    height?: number;
    /** Minimum pixel width of the timeline; the container scrolls when it is wider than the card. */
    width?: number;
    formatTime?: (value: number) => string;
    tooltip?: (task: ScheduleTaskDatum, lane: ScheduleLaneDatum) => ReactNode;
    'aria-label'?: string;
}
/** A wide resource-lane timeline inside a native horizontally scrolling region. */
export declare function ScheduleChart({ lanes, min, max, ticks, height, width, formatTime, tooltip, 'aria-label': ariaLabel, }: ScheduleChartProps): import("react").JSX.Element;
export interface ZoomPanDatum {
    x: number;
    y: number;
}
export interface ZoomPanChartProps {
    data: readonly ZoomPanDatum[];
    /** The full x extent. Defaults to the data extent. */
    domain?: readonly [number, number];
    /** The initial visible window. Defaults to the full domain. */
    initialWindow?: readonly [number, number];
    height?: number;
    color?: ColorValue;
    formatX?: (value: number) => string;
    formatY?: (value: number) => string;
    xLabel?: string;
    tooltip?: (datum: ZoomPanDatum) => ReactNode;
    'aria-label'?: string;
}
/** Wheel to zoom, drag to pan. The visible window is application state and drives the x axis. */
export declare function ZoomPanChart({ data, domain: fullDomain, initialWindow, height, color, formatX, formatY, xLabel, tooltip, 'aria-label': ariaLabel, }: ZoomPanChartProps): import("react").JSX.Element;
export interface IntervalEditDatum {
    x: number;
    y: number;
}
export interface IntervalEditChartProps {
    data: readonly IntervalEditDatum[];
    /** Initial [start, end] of the editable range. */
    initial?: readonly [number, number];
    height?: number;
    color?: ColorValue;
    formatX?: (value: number) => string;
    formatY?: (value: number) => string;
    spanLabel?: (span: number) => string;
    onChange?: (start: number, end: number) => void;
    tooltip?: (datum: IntervalEditDatum) => ReactNode;
    'aria-label'?: string;
}
/** Drag either end of a shaded interval; the committed values are shown under the chart. */
export declare function IntervalEditChart({ data, initial, height, color, formatX, formatY, spanLabel, onChange, tooltip, 'aria-label': ariaLabel, }: IntervalEditChartProps): import("react").JSX.Element;
