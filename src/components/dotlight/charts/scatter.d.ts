import { type ReactNode } from 'react';
import { type ColorValue } from '../tokens';
export interface ScatterPoint {
    x: number;
    y: number;
    /** Optional name for the observation, shown in the tooltip. */
    label?: string;
}
export interface ScatterSeries {
    id: string;
    label: string;
    color: ColorValue;
    points: readonly ScatterPoint[];
}
export interface ScatterChartProps {
    series: readonly ScatterSeries[];
    xLabel?: string;
    yLabel?: string;
    /** Overrides the padded data domain. */
    xDomain?: readonly [number, number];
    yDomain?: readonly [number, number];
    height?: number;
    /** Point cluster across, in dots. Defaults to 2. */
    size?: 1 | 2 | 3;
    formatX?: (value: number) => string;
    formatY?: (value: number) => string;
    tooltip?: (point: ScatterPoint, series: ScatterSeries) => ReactNode;
    'aria-label'?: string;
}
export interface RegressionChartProps {
    data: readonly ScatterPoint[];
    /** Colour of the observations. Defaults to blue. */
    color?: ColorValue;
    /** Colour of the fitted line. Defaults to orange. */
    lineColor?: ColorValue;
    xLabel?: string;
    yLabel?: string;
    height?: number;
    formatX?: (value: number) => string;
    formatY?: (value: number) => string;
    tooltip?: (point: ScatterPoint) => ReactNode;
    'aria-label'?: string;
}
export interface ConnectedPoint extends ScatterPoint {
    /** Step name, e.g. a month. */
    label: string;
}
export interface ConnectedScatterChartProps {
    points: readonly ConnectedPoint[];
    color?: ColorValue;
    height?: number;
    xLabel?: string;
    yLabel?: string;
    /** Defaults to the first point's label. */
    startLabel?: string;
    /** Defaults to the last point's label. */
    endLabel?: string;
    formatX?: (value: number) => string;
    formatY?: (value: number) => string;
    tooltip?: (point: ConnectedPoint, index: number) => ReactNode;
    'aria-label'?: string;
}
export interface LagPair {
    previous: number;
    current: number;
    /** Shown in the tooltip, e.g. the time step. */
    label?: string;
}
export interface ArrowScatterChartProps {
    points: readonly LagPair[];
    color?: ColorValue;
    height?: number;
    xLabel?: string;
    yLabel?: string;
    /** Draw the y = x identity rule. On by default. */
    identity?: boolean;
    format?: (value: number) => string;
    tooltip?: (point: LagPair, index: number) => ReactNode;
    'aria-label'?: string;
}
export interface NearestPointChartProps {
    points: readonly ScatterPoint[];
    color?: ColorValue;
    /** Ring colour for the focused point. Defaults to yellow. */
    focusColor?: ColorValue;
    /** Hit radius in CSS pixels; generous, so the nearest point wins. Defaults to 22. */
    radius?: number;
    height?: number;
    xLabel?: string;
    yLabel?: string;
    formatX?: (value: number) => string;
    formatY?: (value: number) => string;
    tooltip?: (point: ScatterPoint) => ReactNode;
    'aria-label'?: string;
}
/** Dots on two quantitative axes: TanStack's dot · scaleLinear. */
export declare function ScatterChart({ series, xLabel, yLabel, xDomain, yDomain, height, size, formatX, formatY, tooltip, 'aria-label': ariaLabel, }: ScatterChartProps): import("react").JSX.Element;
/**
 * Observations with their least-squares line (TanStack's linearRegressionY).
 * The fit is computed here from the raw points; every observation keeps its own hover target.
 */
export declare function RegressionChart({ data, color, lineColor, xLabel, yLabel, height, formatX, formatY, tooltip, 'aria-label': ariaLabel, }: RegressionChartProps): import("react").JSX.Element;
/** A path through measure space where the order matters: points are joined in order, start and end labelled. */
export declare function ConnectedScatterChart({ points, color, height, xLabel, yLabel, startLabel, endLabel, formatX, formatY, tooltip, 'aria-label': ariaLabel, }: ConnectedScatterChartProps): import("react").JSX.Element;
/**
 * A lag plot: every observation against its predecessor. Dotted arrows run through
 * time order and the identity rule marks where a value repeats.
 */
export declare function ArrowScatterChart({ points, color, height, xLabel, yLabel, identity, format, tooltip, 'aria-label': ariaLabel, }: ArrowScatterChartProps): import("react").JSX.Element;
/**
 * A dense point cloud where the pointer picks the nearest observation within a
 * generous radius and rings it (TanStack's spatial focus strategy).
 */
export declare function NearestPointChart({ points, color, focusColor, radius, height, xLabel, yLabel, formatX, formatY, tooltip, 'aria-label': ariaLabel, }: NearestPointChartProps): import("react").JSX.Element;
