import { type ReactNode } from 'react';
import { type ColorValue } from '../tokens';
export interface DistributionGroup {
    id: string;
    label: string;
    color?: ColorValue;
    values: readonly number[];
}
/** A Tukey summary: quartiles, the whiskers inside 1.5 × IQR and the observations beyond them. */
export interface BoxSummary {
    q1: number;
    median: number;
    q3: number;
    low: number;
    high: number;
    outliers: readonly number[];
    n: number;
}
export interface HistogramBin {
    x0: number;
    x1: number;
    count: number;
}
export interface BeeswarmChartProps {
    groups: readonly DistributionGroup[];
    /** Fallback colour for groups without one. Defaults to blue. */
    color?: ColorValue;
    height?: number;
    xLabel?: string;
    format?: (value: number) => string;
    tooltip?: (group: DistributionGroup, value: number) => ReactNode;
    'aria-label'?: string;
}
export interface HistogramChartProps {
    values: readonly number[];
    /** Equal-width bins; ignored when `thresholds` is given. Defaults to 12. */
    bins?: number;
    /** Explicit bin edges. */
    thresholds?: readonly number[];
    color?: ColorValue;
    height?: number;
    xLabel?: string;
    yLabel?: string;
    format?: (value: number) => string;
    tooltip?: (bin: HistogramBin, share: number) => ReactNode;
    'aria-label'?: string;
}
export interface BoxPlotChartProps {
    groups: readonly DistributionGroup[];
    color?: ColorValue;
    height?: number;
    yLabel?: string;
    format?: (value: number) => string;
    tooltip?: (group: DistributionGroup, summary: BoxSummary) => ReactNode;
    outlierTooltip?: (group: DistributionGroup, value: number) => ReactNode;
    'aria-label'?: string;
}
export interface EcdfChartProps {
    groups: readonly DistributionGroup[];
    color?: ColorValue;
    height?: number;
    xLabel?: string;
    format?: (value: number) => string;
    tooltip?: (group: DistributionGroup, value: number, share: number) => ReactNode;
    'aria-label'?: string;
}
export interface RidgelineChartProps {
    groups: readonly DistributionGroup[];
    color?: ColorValue;
    height?: number;
    xLabel?: string;
    /** How far one density rises, as a multiple of the row gap. Defaults to 1.3. */
    overlap?: number;
    format?: (value: number) => string;
    tooltip?: (group: DistributionGroup, peak: number) => ReactNode;
    'aria-label'?: string;
}
export interface ViolinChartProps {
    groups: readonly DistributionGroup[];
    color?: ColorValue;
    height?: number;
    xLabel?: string;
    format?: (value: number) => string;
    tooltip?: (group: DistributionGroup, summary: BoxSummary) => ReactNode;
    'aria-label'?: string;
}
/** Every observation kept visible: points pack sideways along one axis within each group (dodgeY). */
export declare function BeeswarmChart({ groups, color, height, xLabel, format, tooltip, 'aria-label': ariaLabel, }: BeeswarmChartProps): import("react").JSX.Element;
/** Fixed-width bins as dot-filled bars: TanStack's binX · rect. */
export declare function HistogramChart({ values, bins, thresholds, color, height, xLabel, yLabel, format, tooltip, 'aria-label': ariaLabel, }: HistogramChartProps): import("react").JSX.Element;
/** Compact group summaries: box, median, 1.5 × IQR whiskers and outlier dots (boxY). */
export declare function BoxPlotChart({ groups, color, height, yLabel, format, tooltip, outlierTooltip, 'aria-label': ariaLabel, }: BoxPlotChartProps): import("react").JSX.Element;
/** A cumulative step line per group: the share of observations at or below each value. */
export declare function EcdfChart({ groups, color, height, xLabel, format, tooltip, 'aria-label': ariaLabel, }: EcdfChartProps): import("react").JSX.Element;
/** Stacked density profiles, one row per group, sharing one quantitative axis (ridgelineY). */
export declare function RidgelineChart({ groups, color, height, xLabel, overlap, format, tooltip, 'aria-label': ariaLabel, }: RidgelineChartProps): import("react").JSX.Element;
/** Mirrored density per group with a median dot: TanStack's violinY · binY · median. */
export declare function ViolinChart({ groups, color, height, xLabel, format, tooltip, 'aria-label': ariaLabel, }: ViolinChartProps): import("react").JSX.Element;
