import { type CSSProperties, type ReactNode } from 'react';
import { type ColorValue } from '../tokens';
export interface PlotPoint<D = unknown> {
    x: number;
    y: number;
    /** Ring this point, e.g. the setup in production. */
    ring?: boolean;
    /** Anything the tooltip needs. */
    data?: D;
}
export interface PlotSeries<D = unknown> {
    id: string;
    color: ColorValue;
    points: readonly PlotPoint<D>[];
    /** How consecutive points join. Defaults to 'none' (a scatter). */
    line?: 'none' | 'straight' | 'step';
    /** Fill under the line with a sparse dot field. */
    area?: boolean;
    /** Draw each point as a lit cluster. Defaults to true. */
    markers?: boolean;
    /** Shown at the right edge beside the series' last point when `endLabels` is on. */
    label?: string;
}
export interface PlotAxis {
    min: number;
    max: number;
    /** Logarithmic scale. `min` must be above 0. */
    log?: boolean;
    /** Tick values. Defaults to round numbers across the range. */
    ticks?: readonly number[];
    format?: (value: number) => string;
    /** Axis title. The y title sits above the plot, the x title below it. */
    label?: string;
}
export interface PlotReference {
    axis: 'x' | 'y';
    value: number;
    label?: string;
    color?: ColorValue;
}
export interface DotPlotProps<D = unknown> {
    series: readonly PlotSeries<D>[];
    x: PlotAxis;
    y: PlotAxis;
    /** Dashed lines across the plot, e.g. a ceiling. */
    references?: readonly PlotReference[];
    /** Total height in pixels, axes included. Defaults to 300. */
    height?: number;
    /** Label each series at the right edge. Reserves room for the labels. */
    endLabels?: boolean;
    /** Spotlighted series. Leave undefined to follow hover. */
    focus?: string | null;
    onFocusChange?: (seriesId: string | null) => void;
    /** Tooltip content for the hovered point. */
    tooltip?: (point: PlotPoint<D>, series: PlotSeries<D>) => ReactNode;
    /** Colour of point rings. Defaults to blue. */
    ringColor?: ColorValue;
    dot?: number;
    gap?: number;
    glow?: number;
    className?: string;
    style?: CSSProperties;
    'aria-label'?: string;
}
/**
 * Scatter, line, step and area charts on the dot grid. Lines are lit dots,
 * points are glowing clusters, and hovering a point spotlights its series.
 */
export declare function DotPlot<D = unknown>({ series, x, y, references, height, endLabels, focus, onFocusChange, tooltip, ringColor, dot, gap, glow, className, style, 'aria-label': ariaLabel, }: DotPlotProps<D>): import("react").JSX.Element;
