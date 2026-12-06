import { type ReactNode } from 'react';
import { type ColorValue } from '../tokens';
export interface SlopeDatum {
    id: string;
    /** The category, e.g. a model or a team. */
    label: string;
    before: number;
    after: number;
}
export interface SlopeChartProps {
    data: readonly SlopeDatum[];
    /** Names of the two columns. Defaults to ['Before', 'After']. */
    labels?: readonly [string, string];
    height?: number;
    format?: (value: number) => string;
    tooltip?: (datum: SlopeDatum) => ReactNode;
    'aria-label'?: string;
}
/**
 * A slopegraph: category identity is the link, both periods share one
 * quantitative scale, and the endpoint values are labelled directly.
 */
export declare function SlopeChart({ data, labels, height, format, tooltip, 'aria-label': ariaLabel, }: SlopeChartProps): import("react").JSX.Element;
export interface MovementDatum {
    id: string;
    label: string;
    /** Start point. */
    x0: number;
    y0: number;
    /** End point. */
    x1: number;
    y1: number;
    color?: ColorValue;
}
export interface MovementChartProps {
    data: readonly MovementDatum[];
    height?: number;
    color?: ColorValue;
    xLabel?: string;
    yLabel?: string;
    formatX?: (value: number) => string;
    formatY?: (value: number) => string;
    /** A legend of entities under the chart. On when the data carries per-entity colours. */
    legend?: boolean;
    tooltip?: (datum: MovementDatum) => ReactNode;
    'aria-label'?: string;
}
/** Two-dimensional movement: each entity is an arrow from its start state to its end state. */
export declare function MovementChart({ data, height, color, xLabel, yLabel, formatX, formatY, legend, tooltip, 'aria-label': ariaLabel, }: MovementChartProps): import("react").JSX.Element;
export interface ThresholdDatum {
    x: number;
    y: number;
}
export interface ThresholdChartProps {
    data: readonly ThresholdDatum[];
    /** The dotted rule (ruleY). */
    threshold: number;
    /** An acceptable range, as [low, high]. */
    band?: readonly [number, number];
    height?: number;
    color?: ColorValue;
    /** Points above the threshold, and the rule itself. */
    thresholdColor?: ColorValue;
    thresholdLabel?: string;
    bandLabel?: string;
    formatX?: (value: number) => string;
    formatY?: (value: number) => string;
    xLabel?: string;
    tooltip?: (datum: ThresholdDatum) => ReactNode;
    'aria-label'?: string;
}
/** A time series with a dotted threshold rule, a shaded target band, and breaches in red. */
export declare function ThresholdChart({ data, threshold, band, height, color, thresholdColor, thresholdLabel, bandLabel, formatX, formatY, xLabel, tooltip, 'aria-label': ariaLabel, }: ThresholdChartProps): import("react").JSX.Element;
export interface CalloutDatum {
    x: number;
    y: number;
}
export interface CalloutChartProps {
    data: readonly CalloutDatum[];
    /** How many peaks to label. Defaults to the top three. */
    count?: number;
    height?: number;
    color?: ColorValue;
    formatX?: (value: number) => string;
    formatY?: (value: number) => string;
    xLabel?: string;
    tooltip?: (datum: CalloutDatum) => ReactNode;
    'aria-label'?: string;
}
/** Label a few selected observations: the peaks are found in data preparation, not in the draw. */
export declare function CalloutChart({ data, count, height, color, formatX, formatY, xLabel, tooltip, 'aria-label': ariaLabel, }: CalloutChartProps): import("react").JSX.Element;
export interface OverlayCardChartProps {
    data: readonly CalloutDatum[];
    /** Index of the datum the card explains. Defaults to the highest value. */
    at?: number;
    title?: string;
    notes?: readonly {
        label: string;
        value: string;
    }[];
    height?: number;
    color?: ColorValue;
    formatX?: (value: number) => string;
    formatY?: (value: number) => string;
    xLabel?: string;
    tooltip?: (datum: CalloutDatum) => ReactNode;
    'aria-label'?: string;
}
/** A line with an application-owned HTML card pinned to one mark, joined by a dotted leader. */
export declare function OverlayCardChart({ data, at, title, notes, height, color, formatX, formatY, xLabel, tooltip, 'aria-label': ariaLabel, }: OverlayCardChartProps): import("react").JSX.Element | null;
