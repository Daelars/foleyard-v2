import { type ReactNode } from 'react';
import { type ColorValue } from '../tokens';
export interface MatrixHeatmapDatum {
    /** Column category. */
    x: string;
    /** Row category. */
    y: string;
    value: number;
}
export interface MatrixHeatmapProps {
    data: readonly MatrixHeatmapDatum[];
    /** Column order. Derived from the data when omitted. */
    columns?: readonly string[];
    /** Row order, top to bottom. Derived from the data when omitted. */
    rows?: readonly string[];
    color?: ColorValue;
    height?: number;
    /** Bottom of the colour domain. Defaults to the smallest value. */
    min?: number;
    /** Top of the colour domain. Defaults to the largest value. */
    max?: number;
    format?: (value: number) => string;
    tooltip?: (d: MatrixHeatmapDatum) => ReactNode;
    'aria-label'?: string;
}
/**
 * An ordinal cell matrix: TanStack's `cell` with band x and y. Each cell is a
 * block of dots whose brightness is its value; hovering names both categories.
 */
export declare function MatrixHeatmapChart({ data, columns, rows, color, height, min, max, format, tooltip, 'aria-label': ariaLabel, }: MatrixHeatmapProps): import("react").JSX.Element;
export interface CalendarHeatmapDatum {
    /** ISO day, `YYYY-MM-DD`, in UTC. */
    date: string;
    value: number;
}
export interface CalendarHeatmapProps {
    data: readonly CalendarHeatmapDatum[];
    color?: ColorValue;
    height?: number;
    format?: (value: number) => string;
    tooltip?: (d: CalendarHeatmapDatum) => ReactNode;
    'aria-label'?: string;
}
/**
 * A contribution calendar: TanStack's `binTimeX` at a day interval, laid out as
 * Monday weeks across and weekdays down. Days outside the data read as empty.
 */
export declare function CalendarHeatmapChart({ data, color, height, format, tooltip, 'aria-label': ariaLabel, }: CalendarHeatmapProps): import("react").JSX.Element;
export interface BinnedScatterDatum {
    x: number;
    y: number;
}
export interface BinnedScatterBin {
    /** Bin edges in data units. */
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    count: number;
}
export interface BinnedScatterProps {
    data: readonly BinnedScatterDatum[];
    /** Columns of bins. Rows follow the plot's proportions. Defaults to 26. */
    bins?: number;
    color?: ColorValue;
    height?: number;
    xLabel?: string;
    yLabel?: string;
    format?: (value: number) => string;
    tooltip?: (bin: BinnedScatterBin) => ReactNode;
    'aria-label'?: string;
}
/** A two-dimensional binned heatmap: TanStack's `binX` × `binY`, one cell per interval pair. */
export declare function BinnedScatterChart({ data, bins, color, height, xLabel, yLabel, format, tooltip, 'aria-label': ariaLabel, }: BinnedScatterProps): import("react").JSX.Element;
export interface ContourCell {
    /** Grid position. */
    row: number;
    col: number;
    value: number;
    /** Band index, 0 for the lowest. */
    band: number;
}
export interface ContourChartProps {
    /** Row-major grid of samples, row 0 at the top. */
    values: readonly (readonly number[])[];
    /** Band thresholds, ascending. Defaults to five even bands across the range. */
    levels?: readonly number[];
    color?: ColorValue;
    height?: number;
    format?: (value: number) => string;
    xLabel?: string;
    yLabel?: string;
    tooltip?: (cell: ContourCell) => ReactNode;
    'aria-label'?: string;
}
/**
 * Levels through a regular scalar grid: TanStack's `contour`. Each sample is a
 * block of dots coloured by band, with the band boundaries lit brighter.
 */
export declare function ContourChart({ values, levels, color, height, format, xLabel, yLabel, tooltip, 'aria-label': ariaLabel, }: ContourChartProps): import("react").JSX.Element;
export interface DensityChartDatum {
    x: number;
    y: number;
}
export interface DensityCell {
    /** Cell centre in data units. */
    x: number;
    y: number;
    /** Kernel density estimate, in sample weight per unit². */
    density: number;
    /** Band index, 1 for the faintest drawn band. */
    level: number;
    /** Grid position, for drawing. */
    row: number;
    col: number;
}
export interface DensityChartProps {
    data: readonly DensityChartDatum[];
    /** Kernel width as a share of the x range. Defaults to 0.09. */
    bandwidth?: number;
    /** Number of bands. Defaults to 5. */
    levels?: number;
    color?: ColorValue;
    height?: number;
    xLabel?: string;
    yLabel?: string;
    format?: (value: number) => string;
    tooltip?: (cell: DensityCell) => ReactNode;
    'aria-label'?: string;
}
/**
 * Kernel density contours: TanStack's `densityContour`. A Gaussian kernel is
 * summed on a grid, then each cell is lit by which density band it falls in.
 */
export declare function DensityChart({ data, bandwidth, levels, color, height, xLabel, yLabel, format, tooltip, 'aria-label': ariaLabel, }: DensityChartProps): import("react").JSX.Element;
export interface HexbinDatum {
    x: number;
    y: number;
}
export interface HexbinCell {
    /** Hexagon centre in data units. */
    x: number;
    y: number;
    count: number;
}
export interface HexbinChartProps {
    data: readonly HexbinDatum[];
    /** Hexagon columns across the plot. Defaults to 22. */
    bins?: number;
    color?: ColorValue;
    height?: number;
    xLabel?: string;
    yLabel?: string;
    tooltip?: (cell: HexbinCell) => ReactNode;
    'aria-label'?: string;
}
/** Hexagonal bins: TanStack's `hexbin`. Each flat-top hexagon is drawn with `p.polygon`. */
export declare function HexbinChart({ data, bins, color, height, xLabel, yLabel, tooltip, 'aria-label': ariaLabel, }: HexbinChartProps): import("react").JSX.Element;
