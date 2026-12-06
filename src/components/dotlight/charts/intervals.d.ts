import type { ReactNode } from 'react';
import { type ColorValue } from '../tokens';
export interface RangeBarDatum {
    label: string;
    open: number;
    close: number;
}
export interface RangeBarChartProps {
    data: readonly RangeBarDatum[];
    height?: number;
    /** Price scale. Defaults to the span of the endpoints, padded. */
    min?: number;
    max?: number;
    upColor?: ColorValue;
    downColor?: ColorValue;
    format?: (value: number) => string;
    tooltip?: (d: RangeBarDatum) => ReactNode;
    'aria-label'?: string;
}
/** Floating bars from open to close: TanStack's interval rect (x1/x2). */
export declare function RangeBarChart({ data, height, min, max, upColor, downColor, format, tooltip, 'aria-label': ariaLabel, }: RangeBarChartProps): import("react").JSX.Element;
export interface GanttTask {
    id: string;
    label: string;
    /** Tasks are coloured by group; the groups become the legend. */
    group?: string;
    start: number;
    end: number;
    /** Completed share, 0–1. Defaults to 1. */
    progress?: number;
    /** Ids of tasks that must finish before this one starts. */
    dependsOn?: readonly string[];
}
export interface GanttChartProps {
    tasks: readonly GanttTask[];
    /** Time domain. Defaults to the span of all tasks. */
    domain?: readonly [number, number];
    height?: number;
    /** Group colours, cycled in group order. */
    colors?: readonly ColorValue[];
    /** Tick timestamps. Defaults to five even steps across the domain. */
    ticks?: readonly number[];
    format?: (time: number) => string;
    tooltip?: (task: GanttTask) => ReactNode;
    'aria-label'?: string;
}
/** Task bars over time with dotted finish-to-start arrows: TanStack's Gantt lanes. */
export declare function GanttChart({ tasks, domain, height, colors, ticks, format, tooltip, 'aria-label': ariaLabel, }: GanttChartProps): import("react").JSX.Element;
export interface ErrorBarDatum {
    label: string;
    /** The point estimate. */
    value: number;
    low: number;
    high: number;
}
export interface ErrorBarChartProps {
    data: readonly ErrorBarDatum[];
    height?: number;
    color?: ColorValue;
    format?: (value: number) => string;
    tooltip?: (d: ErrorBarDatum) => ReactNode;
    'aria-label'?: string;
}
/** A point estimate with whiskers and caps: TanStack's dot + link + tickY. */
export declare function ErrorBarChart({ data, height, color, format, tooltip, 'aria-label': ariaLabel, }: ErrorBarChartProps): import("react").JSX.Element;
export interface CandlestickDatum {
    label: string;
    open: number;
    high: number;
    low: number;
    close: number;
}
export interface CandlestickChartProps {
    data: readonly CandlestickDatum[];
    height?: number;
    upColor?: ColorValue;
    downColor?: ColorValue;
    format?: (value: number) => string;
    tooltip?: (d: CandlestickDatum) => ReactNode;
    'aria-label'?: string;
}
/** High-low wicks with open-close bodies: TanStack's OHLC candlestick. */
export declare function CandlestickChart({ data, height, upColor, downColor, format, tooltip, 'aria-label': ariaLabel, }: CandlestickChartProps): import("react").JSX.Element;
export interface IntervalBandDatum {
    label: string;
    low: number;
    median: number;
    high: number;
}
export interface IntervalBandChartProps {
    data: readonly IntervalBandDatum[];
    height?: number;
    /** Band colour. */
    color?: ColorValue;
    medianColor?: ColorValue;
    bandLabel?: string;
    medianLabel?: string;
    format?: (value: number) => string;
    legend?: boolean;
    tooltip?: (d: IntervalBandDatum) => ReactNode;
    'aria-label'?: string;
}
/** A min-max band under a median line: TanStack's rangeAreaY + lineY. */
export declare function IntervalBandChart({ data, height, color, medianColor, bandLabel, medianLabel, format, legend, tooltip, 'aria-label': ariaLabel, }: IntervalBandChartProps): import("react").JSX.Element;
