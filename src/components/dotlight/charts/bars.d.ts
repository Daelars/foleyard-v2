import { type ReactNode } from 'react';
import { type ColorValue } from '../tokens';
export interface BarDatum {
    label: string;
    value: number;
    /** Overrides the chart colour for this bar. */
    color?: ColorValue;
}
export interface BarChartProps {
    data: readonly BarDatum[];
    /** 'vertical' bars rise from the x axis (barY); 'horizontal' bars run from the y axis (barX). */
    orientation?: 'vertical' | 'horizontal';
    color?: ColorValue;
    /** Full scale. Defaults to the largest value. */
    max?: number;
    height?: number;
    format?: (value: number) => string;
    /** 'solid' bars, or a living 'texture' of dots. */
    fill?: 'solid' | 'texture';
    tooltip?: (d: BarDatum) => ReactNode;
    'aria-label'?: string;
}
/** Bars from a baseline: TanStack's barY / barX. Each bar is a block of dots with a white cap. */
export declare function BarChart({ data, orientation, color, max, height, format, fill, tooltip, 'aria-label': ariaLabel, }: BarChartProps): import("react").JSX.Element;
export interface GroupedBarSeries {
    id: string;
    label: string;
    color: ColorValue;
    /** One value per category, in the same order as `categories`. */
    values: readonly number[];
}
export interface GroupedBarDatum {
    category: string;
    seriesId: string;
    series: string;
    value: number;
}
export interface GroupedBarChartProps {
    categories: readonly string[];
    series: readonly GroupedBarSeries[];
    height?: number;
    /** Full scale. Defaults to the tallest value. */
    max?: number;
    format?: (value: number) => string;
    fill?: 'solid' | 'texture';
    tooltip?: (d: GroupedBarDatum) => ReactNode;
    'aria-label'?: string;
}
/** Several series side by side in each category: TanStack's grouped barY. */
export declare function GroupedBarChart({ categories, series, height, max, format, fill, tooltip, 'aria-label': ariaLabel, }: GroupedBarChartProps): import("react").JSX.Element;
export interface LollipopDatum {
    label: string;
    value: number;
    /** Overrides the chart colour for this lollipop. */
    color?: ColorValue;
}
export interface LollipopChartProps {
    data: readonly LollipopDatum[];
    /** 'vertical' stems rise from the x axis; 'horizontal' stems run from the y axis. */
    orientation?: 'vertical' | 'horizontal';
    color?: ColorValue;
    /** Full scale. Defaults to the largest value. */
    max?: number;
    height?: number;
    format?: (value: number) => string;
    tooltip?: (d: LollipopDatum) => ReactNode;
    'aria-label'?: string;
}
/** A thin stem with a dot head: TanStack's link + dot composition. */
export declare function LollipopChart({ data, orientation, color, max, height, format, tooltip, 'aria-label': ariaLabel, }: LollipopChartProps): import("react").JSX.Element;
export interface DumbbellDatum {
    label: string;
    /** The earlier (or left) endpoint. */
    from: number;
    /** The later (or right) endpoint. */
    to: number;
}
export interface DumbbellChartProps {
    data: readonly DumbbellDatum[];
    fromLabel?: string;
    toLabel?: string;
    fromColor?: ColorValue;
    toColor?: ColorValue;
    /** Endpoint scale. Defaults to the span of the endpoints, padded. */
    min?: number;
    max?: number;
    height?: number;
    format?: (value: number) => string;
    legend?: boolean;
    tooltip?: (d: DumbbellDatum) => ReactNode;
    'aria-label'?: string;
}
/** Two endpoints per category joined by a link: TanStack's dumbbell. */
export declare function DumbbellChart({ data, fromLabel, toLabel, fromColor, toColor, min, max, height, format, legend, tooltip, 'aria-label': ariaLabel, }: DumbbellChartProps): import("react").JSX.Element;
export interface WaterfallDatum {
    label: string;
    value: number;
    /** A total is drawn from zero; a delta stacks on the previous bar (the default). */
    type?: 'delta' | 'total';
    color?: ColorValue;
}
/** One prepared waterfall bar: its own span and the running level it ends at. */
export interface WaterfallStep {
    label: string;
    value: number;
    from: number;
    to: number;
    total: boolean;
    color?: ColorValue;
}
export interface WaterfallChartProps {
    data: readonly WaterfallDatum[];
    height?: number;
    format?: (value: number) => string;
    upColor?: ColorValue;
    downColor?: ColorValue;
    totalColor?: ColorValue;
    tooltip?: (step: WaterfallStep) => ReactNode;
    'aria-label'?: string;
}
/** A bridge from a start to a total: rises, falls, and totals in their own colours. */
export declare function WaterfallChart({ data, height, format, upColor, downColor, totalColor, tooltip, 'aria-label': ariaLabel, }: WaterfallChartProps): import("react").JSX.Element;
