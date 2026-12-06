import { type ReactNode } from 'react';
import type { ColorValue } from '../tokens';
export interface StackSeries {
    id: string;
    label: string;
    color: ColorValue;
    values: readonly number[];
}
export interface StackedAreaDatum {
    label: string;
    total: number;
    parts: readonly {
        id: string;
        label: string;
        color: ColorValue;
        value: number;
        share: number;
    }[];
}
export interface StackedAreaChartProps {
    labels: readonly string[];
    series: readonly StackSeries[];
    height?: number;
    format?: (value: number) => string;
    fill?: 'solid' | 'texture';
    tooltip?: (d: StackedAreaDatum) => ReactNode;
    'aria-label'?: string;
}
/** Layers stacked on a shared baseline; the top boundary carries the total. */
export declare function StackedAreaChart({ labels, series, height, format, fill, tooltip, 'aria-label': ariaLabel, }: StackedAreaChartProps): import("react").JSX.Element;
export interface DivergingCategory {
    id: string;
    label: string;
    color: ColorValue;
}
export interface DivergingDatum {
    label: string;
    /** Counts, in the same order as `categories`. */
    values: readonly number[];
}
export interface DivergingSegmentDatum {
    question: string;
    category: string;
    color: ColorValue;
    value: number;
    share: number;
}
export interface DivergingBarChartProps {
    data: readonly DivergingDatum[];
    /** Ordered response categories, most negative first, with the neutral one in the middle. */
    categories?: readonly DivergingCategory[];
    height?: number;
    format?: (value: number) => string;
    tooltip?: (d: DivergingSegmentDatum) => ReactNode;
    'aria-label'?: string;
}
/** An ordered response scale centred on its neutral category, one row per question. */
export declare function DivergingBarChart({ data, categories, height, format, tooltip, 'aria-label': ariaLabel, }: DivergingBarChartProps): import("react").JSX.Element;
export interface NormalizedSeries {
    id: string;
    label: string;
    color: ColorValue;
    values: readonly number[];
}
export interface NormalizedSegmentDatum {
    label: string;
    series: string;
    color: ColorValue;
    value: number;
    /** Value of the whole column, so the raw volume stays available. */
    total: number;
    share: number;
}
export interface NormalizedBarChartProps {
    labels: readonly string[];
    series: readonly NormalizedSeries[];
    height?: number;
    format?: (value: number) => string;
    tooltip?: (d: NormalizedSegmentDatum) => ReactNode;
    'aria-label'?: string;
}
/** Every column sums to 100%, so only the proportional mix is compared. */
export declare function NormalizedBarChart({ labels, series, height, format, tooltip, 'aria-label': ariaLabel, }: NormalizedBarChartProps): import("react").JSX.Element;
export interface StreamSeries {
    id: string;
    label: string;
    color: ColorValue;
    values: readonly number[];
}
export interface StreamDatum {
    label: string;
    parts: readonly {
        id: string;
        label: string;
        color: ColorValue;
        value: number;
        share: number;
    }[];
}
export interface StreamChartProps {
    labels: readonly string[];
    series: readonly StreamSeries[];
    height?: number;
    format?: (value: number) => string;
    fill?: 'solid' | 'texture';
    tooltip?: (d: StreamDatum) => ReactNode;
    'aria-label'?: string;
}
/** Layers offset around a wiggle baseline: shape over time, not exact values. */
export declare function StreamChart({ labels, series, height, format, fill, tooltip, 'aria-label': ariaLabel, }: StreamChartProps): import("react").JSX.Element;
export interface FunnelStage {
    label: string;
    value: number;
    color?: ColorValue;
}
export interface FunnelChartProps {
    data: readonly FunnelStage[];
    color?: ColorValue;
    height?: number;
    format?: (value: number) => string;
    tooltip?: (d: FunnelStage, previous: FunnelStage | null) => ReactNode;
    'aria-label'?: string;
}
/** Ordered conversion stages, each a centred trapezoid narrowing to the next. */
export declare function FunnelChart({ data, color, height, format, tooltip, 'aria-label': ariaLabel, }: FunnelChartProps): import("react").JSX.Element;
export interface WaffleDatum {
    label: string;
    value: number;
    color?: ColorValue;
}
export interface WaffleCellDatum {
    label: string;
    color: ColorValue;
    value: number;
    units: number;
    share: number;
    unit: number;
}
export interface WaffleChartProps {
    data: readonly WaffleDatum[];
    /** Units across; the grid is square. Defaults to 10, for 100 units. */
    columns?: number;
    height?: number;
    format?: (value: number) => string;
    tooltip?: (d: WaffleCellDatum) => ReactNode;
    'aria-label'?: string;
}
/** Shares as countable units on a fixed grid, one dot cluster per unit. */
export declare function WaffleChart({ data, columns, height, format, tooltip, 'aria-label': ariaLabel, }: WaffleChartProps): import("react").JSX.Element;
export interface MosaicPart {
    label: string;
    value: number;
    color?: ColorValue;
}
export interface MosaicColumn {
    label: string;
    parts: readonly MosaicPart[];
}
export interface MosaicCellDatum {
    column: string;
    part: string;
    color: ColorValue;
    value: number;
    columnShare: number;
    partShare: number;
}
export interface MosaicChartProps {
    data: readonly MosaicColumn[];
    /** Colours for the part categories, in order of first appearance. */
    colors?: readonly ColorValue[];
    height?: number;
    format?: (value: number) => string;
    tooltip?: (d: MosaicCellDatum) => ReactNode;
    'aria-label'?: string;
}
/** Marimekko mosaic: column width is one part-to-whole, internal height the other. */
export declare function MosaicChart({ data, colors, height, format, tooltip, 'aria-label': ariaLabel, }: MosaicChartProps): import("react").JSX.Element;
