import { type ReactNode } from 'react';
import { type ColorValue } from '../tokens';
export interface SmallMultipleGroup {
    id: string;
    label: string;
    /** One value per x label, in order. */
    values: readonly number[];
}
export interface SmallMultiplesChartProps {
    labels: readonly string[];
    groups: readonly SmallMultipleGroup[];
    /** Panels per row. Defaults to 2. */
    columns?: number;
    /** Height of each panel, excluding its caption. Defaults to 112. */
    height?: number;
    /** Shared y scale. Defaults to the largest value across every group. */
    max?: number;
    color?: ColorValue;
    format?: (value: number) => string;
    tooltip?: (hit: {
        group: SmallMultipleGroup;
        label: string;
        value: number;
    }) => ReactNode;
    'aria-label'?: string;
}
/**
 * The same line chart repeated per group, in a grid with one shared y scale.
 * Replaces TanStack's facetX/facetY composition of lineY + areaY panels.
 */
export declare function SmallMultiplesChart({ labels, groups, columns, height, max, color, format, tooltip, 'aria-label': ariaLabel, }: SmallMultiplesChartProps): import("react").JSX.Element;
export interface MarginalScatterDatum {
    x: number;
    y: number;
    label?: string;
}
export interface MarginalScatterChartProps {
    data: readonly MarginalScatterDatum[];
    xLabel?: string;
    yLabel?: string;
    /** Height of the scatter plot. The top histogram adds 52px. */
    height?: number;
    color?: ColorValue;
    /** Bins per histogram. Defaults to 14. */
    bins?: number;
    format?: (value: number) => string;
    'aria-label'?: string;
}
/**
 * A scatterplot with histograms of its x and y marginals along the top and
 * right edges — TanStack's point + binX + binY composed into one figure.
 */
export declare function MarginalScatterChart({ data, xLabel, yLabel, height, color, bins, format, 'aria-label': ariaLabel, }: MarginalScatterChartProps): import("react").JSX.Element;
export interface OverlaySummarySeries {
    id: string;
    label?: string;
    /** One value per x label, in order. */
    values: readonly number[];
}
export interface OverlaySummaryChartProps {
    labels: readonly string[];
    series: readonly OverlaySummarySeries[];
    height?: number;
    /** Colour of the faint individual series. */
    color?: ColorValue;
    /** Colour of the bold mean line. */
    meanColor?: ColorValue;
    format?: (value: number) => string;
    meanLabel?: string;
    'aria-label'?: string;
}
/**
 * Faint individual runs with a bold mean drawn over them: TanStack's many
 * lineY layers plus a derived summary line.
 */
export declare function OverlaySummaryChart({ labels, series, height, color, meanColor, format, meanLabel, 'aria-label': ariaLabel, }: OverlaySummaryChartProps): import("react").JSX.Element;
export interface FocusContextDatum {
    label: string;
    value: number;
}
export interface FocusContextChartProps {
    data: readonly FocusContextDatum[];
    /** Height of the detail chart in pixels. */
    height?: number;
    overviewHeight?: number;
    color?: ColorValue;
    /** Initial window as fractions of the full domain. */
    initialRange?: readonly [number, number];
    format?: (value: number) => string;
    'aria-label'?: string;
}
/**
 * A large detail chart plus a small overview strip. The window on the overview
 * is a DOM overlay: drag it to pan, drag elsewhere to select, and the detail
 * chart's x domain follows.
 */
export declare function FocusContextChart({ data, height, overviewHeight, color, initialRange, format, 'aria-label': ariaLabel, }: FocusContextChartProps): import("react").JSX.Element;
export interface LinkedViewsCategory {
    id: string;
    label: string;
    color: ColorValue;
    /** The bar value in the left view. */
    total: number;
    /** One value per x label in the right view. */
    values: readonly number[];
}
export interface LinkedViewsChartProps {
    categories: readonly LinkedViewsCategory[];
    labels: readonly string[];
    height?: number;
    format?: (value: number) => string;
    'aria-label'?: string;
}
/**
 * Two views of the same categories. Hovering a bar or a line focuses that
 * category in both, via one shared focus state on the frames.
 */
export declare function LinkedViewsChart({ categories, labels, height, format, 'aria-label': ariaLabel, }: LinkedViewsChartProps): import("react").JSX.Element;
