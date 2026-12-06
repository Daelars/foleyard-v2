import { type ReactNode } from 'react';
import { type ColorValue } from '../tokens';
export interface LineDatum {
    label: string;
    value: number;
}
export interface LineChartProps {
    data: readonly LineDatum[];
    color?: ColorValue;
    height?: number;
    format?: (value: number) => string;
    /** Shade the area under the line (TanStack's areaY under the lineY). */
    area?: boolean;
    /** 'texture' gives the area a living dot field; 'solid' a firm fill. */
    fill?: 'solid' | 'texture';
    /** Start the value scale at zero. On by default, so the area reads as magnitude. */
    zero?: boolean;
    tooltip?: (d: LineDatum) => ReactNode;
    'aria-label'?: string;
}
/** One ordered series: a line through the observations, optionally filled to its baseline. */
export declare function LineChart({ data, color, height, format, area, fill, zero, tooltip, 'aria-label': ariaLabel, }: LineChartProps): import("react").JSX.Element;
export interface LineSeries {
    id: string;
    label: string;
    color: ColorValue;
    values: readonly number[];
}
export interface MultiLineDatum {
    label: string;
    rows: readonly {
        series: LineSeries;
        value: number;
        raw: number;
    }[];
}
export interface MultiLineChartProps {
    labels: readonly string[];
    series: readonly LineSeries[];
    height?: number;
    format?: (value: number) => string;
    /** Index every series to its own first observation (100), so shapes compare relative change. */
    indexed?: boolean;
    /** Ring the final point of each line, so the ends read without matching legend colours. */
    endFocus?: boolean;
    tooltip?: (d: MultiLineDatum) => ReactNode;
    'aria-label'?: string;
}
/** Several series on a shared ordered domain, with a legend and ringed end points. */
export declare function MultiLineChart({ labels, series, height, format, indexed, endFocus, tooltip, 'aria-label': ariaLabel, }: MultiLineChartProps): import("react").JSX.Element;
export interface TrendDatum {
    label: string;
    value: number;
}
export interface TrendRow extends TrendDatum {
    /** Trailing mean over the window; null until the window is full. */
    average: number | null;
}
export interface TrendChartProps {
    data: readonly TrendDatum[];
    /** Trailing window length for the mean. Defaults to 5. */
    window?: number;
    color?: ColorValue;
    height?: number;
    format?: (value: number) => string;
    tooltip?: (d: TrendRow) => ReactNode;
    'aria-label'?: string;
}
/** Raw observations as a thin line and dots, with a trailing rolling mean on top. */
export declare function TrendChart({ data, window, color, height, format, tooltip, 'aria-label': ariaLabel, }: TrendChartProps): import("react").JSX.Element;
export interface DifferenceDatum {
    label: string;
    /** Primary boundary. */
    a: number;
    /** Comparison boundary. */
    b: number;
}
export interface DifferenceChartProps {
    data: readonly DifferenceDatum[];
    /** Name of the primary boundary. */
    aLabel?: string;
    /** Name of the comparison boundary. */
    bLabel?: string;
    color?: ColorValue;
    comparisonColor?: ColorValue;
    /** Fill where the primary boundary is above the comparison. */
    positiveColor?: ColorValue;
    /** Fill where it is below. */
    negativeColor?: ColorValue;
    height?: number;
    format?: (value: number) => string;
    tooltip?: (d: DifferenceDatum) => ReactNode;
    'aria-label'?: string;
}
/** Two boundaries and the band between them, split at their exact interpolated crossings. */
export declare function DifferenceChart({ data, aLabel, bLabel, color, comparisonColor, positiveColor, negativeColor, height, format, tooltip, 'aria-label': ariaLabel, }: DifferenceChartProps): import("react").JSX.Element;
export interface BandDatum {
    label: string;
    value: number;
    /** Lower edge of the interval. */
    lo: number;
    /** Upper edge of the interval. */
    hi: number;
}
export interface BandChartProps {
    data: readonly BandDatum[];
    color?: ColorValue;
    bandColor?: ColorValue;
    /** Legend label for the line. */
    valueLabel?: string;
    /** Legend label for the shaded interval. */
    bandLabel?: string;
    height?: number;
    format?: (value: number) => string;
    tooltip?: (d: BandDatum) => ReactNode;
    'aria-label'?: string;
}
/** A centre line inside a shaded interval, the way a Bollinger band surrounds its mean. */
export declare function BandChart({ data, color, bandColor, valueLabel, bandLabel, height, format, tooltip, 'aria-label': ariaLabel, }: BandChartProps): import("react").JSX.Element;
export interface AnnotatedDatum {
    label: string;
    value: number;
}
export interface LineAnnotation {
    /** Row index the note belongs to. */
    index: number;
    label: string;
}
export interface AnnotatedLineChartProps {
    data: readonly AnnotatedDatum[];
    annotations: readonly LineAnnotation[];
    color?: ColorValue;
    height?: number;
    format?: (value: number) => string;
    /** Place labels below the point instead of above. */
    below?: boolean;
    tooltip?: (d: AnnotatedDatum) => ReactNode;
    'aria-label'?: string;
}
/** A line with a handful of ringed, labelled observations over it. */
export declare function AnnotatedLineChart({ data, annotations, color, height, format, below, tooltip, 'aria-label': ariaLabel, }: AnnotatedLineChartProps): import("react").JSX.Element;
