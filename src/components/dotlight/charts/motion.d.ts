import { type ColorValue } from '../tokens';
import type { Sweep } from '../engine/painter';
export interface ThemeSeriesDatum {
    id: string;
    label: string;
    color: ColorValue;
    values: readonly number[];
    /** Optional dash pattern, so a monochrome theme can still separate its series. */
    dash?: number;
}
export interface ThemedChartProps {
    labels: readonly string[];
    series: readonly ThemeSeriesDatum[];
    height?: number;
    /** Fixed top of the shared y scale. Defaults to the data maximum with a little headroom. */
    yMax?: number;
    format?: (value: number) => string;
    /** A legend under the chart. On by default. */
    legend?: boolean;
    'aria-label'?: string;
}
/** One chart structure; the palette arrives entirely through props. */
export declare function ThemedChart({ labels, series, height, yMax, format, legend, 'aria-label': ariaLabel }: ThemedChartProps): import("react").JSX.Element;
export interface AnimatedUpdateChartProps {
    labels: readonly string[];
    /** Seed for the re-rolled values. Defaults to 7. */
    seed?: number;
    /** How often new values arrive, in milliseconds. Defaults to 2000. */
    interval?: number;
    height?: number;
    color?: ColorValue;
    format?: (value: number) => string;
    'aria-label'?: string;
}
/** Bars that re-randomise every couple of seconds and ease from the old values to the new. */
export declare function AnimatedUpdateChart({ labels, seed, interval, height, color, format, 'aria-label': ariaLabel, }: AnimatedUpdateChartProps): import("react").JSX.Element;
export interface RevealChartProps {
    sweep: Sweep;
    values: readonly number[];
    labels?: readonly string[];
    /** Change this number to remount the chart and replay its reveal. */
    replay?: number;
    height?: number;
    color?: ColorValue;
    'aria-label'?: string;
}
/** A small bar chart whose only moving part is its mount sweep. */
export declare function RevealChart({ sweep, values, labels, replay, height, color, 'aria-label': ariaLabel }: RevealChartProps): import("react").JSX.Element;
