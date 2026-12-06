import { type ReactNode } from 'react';
import { type ColorValue } from '../tokens';
export interface SliceDatum {
    id: string;
    label: string;
    value: number;
    color: ColorValue;
}
export interface PieChartProps {
    data: readonly SliceDatum[];
    /** Inner radius as a share of the outer, 0–0.9. 0 is a pie; around 0.6 is a donut. */
    donut?: number;
    /** Gap between slices, in degrees. */
    gapAngle?: number;
    height?: number;
    /** Fixed square size in px: sets both width and height, centred in its container. Overrides `height`. */
    size?: number;
    /** Shown in the middle of a donut. */
    centre?: ReactNode;
    /** A legend under the chart. On by default. */
    legend?: boolean;
    format?: (value: number) => string;
    tooltip?: (d: SliceDatum, share: number) => ReactNode;
    'aria-label'?: string;
}
/** Pie and donut: TanStack's pie + radialArc. Slices are dot-filled sectors that sweep in clockwise. */
export declare function PieChart({ data, donut, gapAngle, height, size, centre, legend, format, tooltip, 'aria-label': ariaLabel, }: PieChartProps): import("react").JSX.Element;
export interface GaugeDatum {
    /** What the reading measures, e.g. "cache hit rate". */
    label?: string;
    value: number;
}
export interface GaugeChartProps {
    value: number;
    /** Bottom of the scale. Defaults to 0. */
    min?: number;
    /** Top of the scale. Defaults to 100. */
    max?: number;
    /** Caption under the number. */
    label?: string;
    color?: ColorValue;
    /** The unfilled 270° track. */
    track?: ColorValue;
    height?: number;
    format?: (value: number) => string;
    tooltip?: (d: GaugeDatum) => ReactNode;
    'aria-label'?: string;
}
/**
 * A partial-circle gauge: TanStack's pie + radialArc over a restricted angle
 * interval, with a needle tip and the reading in a DOM overlay.
 */
export declare function GaugeChart({ value, min, max, label, color, track, height, format, tooltip, 'aria-label': ariaLabel, }: GaugeChartProps): import("react").JSX.Element;
export interface RadarSeries {
    id: string;
    label: string;
    color: ColorValue;
    /** One value per axis, in the same order. */
    values: readonly number[];
}
export interface RadarChartProps {
    axes: readonly string[];
    series: readonly RadarSeries[];
    /** Full radius. Defaults to the largest value. */
    max?: number;
    height?: number;
    legend?: boolean;
    format?: (value: number) => string;
    tooltip?: (hit: {
        series: RadarSeries;
        axis: string;
        value: number;
    }) => ReactNode;
    'aria-label'?: string;
}
/**
 * Radar profile: TanStack's polar + radialGrid + angleGrid + radialArea +
 * radialLine. Texture-filled polygons over dotted rings, with DOM axis labels.
 */
export declare function RadarChart({ axes, series, max, height, legend, format, tooltip, 'aria-label': ariaLabel, }: RadarChartProps): import("react").JSX.Element;
export interface PolarLineDatum {
    /** Angle in scale units (degrees of a day, hours of a clock, …). 0 is 12 o'clock. */
    angle: number;
    value: number;
    label?: string;
}
export interface PolarLineChartProps {
    data: readonly PolarLineDatum[];
    /** Full radius. Defaults to the largest value. */
    max?: number;
    /** Angular domain. Defaults to 360, or the largest angle. */
    angleMax?: number;
    /** Angle values to label around the outside. Defaults to four evenly spaced. */
    angleLabels?: readonly number[];
    angleFormat?: (angle: number) => string;
    height?: number;
    color?: ColorValue;
    /** Fill the closed profile with a living texture. */
    fill?: boolean;
    format?: (value: number) => string;
    tooltip?: (d: PolarLineDatum) => ReactNode;
    'aria-label'?: string;
}
/**
 * A closed numeric line on a polar grid: TanStack's polar + radialLine +
 * radialGrid + angleGrid (the full-year weather path).
 */
export declare function PolarLineChart({ data, max, angleMax, angleLabels, angleFormat, height, color, fill, format, tooltip, 'aria-label': ariaLabel, }: PolarLineChartProps): import("react").JSX.Element;
export interface PolarScatterSeries {
    id: string;
    label: string;
    color: ColorValue;
}
export interface PolarScatterDatum {
    /** Angle in scale units. 0 is 12 o'clock, clockwise. */
    angle: number;
    radius: number;
    label?: string;
    /** A series id, matching one of `series`. */
    series?: string;
}
export interface PolarScatterChartProps {
    data: readonly PolarScatterDatum[];
    series?: readonly PolarScatterSeries[];
    /** Full radius. Defaults to the largest radius. */
    maxRadius?: number;
    /** Angular domain. Defaults to 360. */
    angleMax?: number;
    height?: number;
    color?: ColorValue;
    size?: 1 | 2 | 3;
    format?: (value: number) => string;
    angleFormat?: (angle: number) => string;
    tooltip?: (d: PolarScatterDatum) => ReactNode;
    'aria-label'?: string;
}
/** Points by angle and radius: TanStack's polar + radialDot + polar guides. */
export declare function PolarScatterChart({ data, series, maxRadius, angleMax, height, color, size, format, angleFormat, tooltip, 'aria-label': ariaLabel, }: PolarScatterChartProps): import("react").JSX.Element;
export interface RadialBarDatum {
    label: string;
    value: number;
    color?: ColorValue;
}
export interface RadialBarChartProps {
    data: readonly RadialBarDatum[];
    /** Full scale. Defaults to the largest value. */
    max?: number;
    height?: number;
    /** Centre hole as a share of the outer radius, 0–0.9. */
    hole?: number;
    /** Ring thickness as a share of each ring's pitch, 0.2–1. */
    thickness?: number;
    legend?: boolean;
    centre?: ReactNode;
    format?: (value: number) => string;
    tooltip?: (d: RadialBarDatum, share: number) => ReactNode;
    'aria-label'?: string;
}
/**
 * Concentric radial bars: one ring per category, each extending through angle
 * from 12 o'clock — TanStack's polar + radialBarAngle + band angle scale.
 */
export declare function RadialBarChart({ data, max, height, hole, thickness, legend, centre, format, tooltip, 'aria-label': ariaLabel, }: RadialBarChartProps): import("react").JSX.Element;
export interface PolarSunburstChild {
    label: string;
    value: number;
}
export interface PolarSunburstParent {
    id: string;
    label: string;
    color: ColorValue;
    children: readonly PolarSunburstChild[];
}
export interface PolarSunburstChartProps {
    data: readonly PolarSunburstParent[];
    height?: number;
    /** Centre hole as a share of the outer radius, 0–0.9. */
    hole?: number;
    /** Gap between parent branches, in degrees. */
    gapAngle?: number;
    /** Share of the annulus taken by the inner (parent) ring. */
    innerShare?: number;
    legend?: boolean;
    centre?: ReactNode;
    format?: (value: number) => string;
    tooltip?: (hit: {
        parent: PolarSunburstParent;
        child?: PolarSunburstChild;
        value: number;
        share: number;
    }) => ReactNode;
    'aria-label'?: string;
}
/**
 * A two-level sunburst: the inner ring is the parents, the outer ring their
 * children — TanStack's polar + sunburst mark on a flat hierarchy.
 */
export declare function PolarSunburstChart({ data, height, hole, gapAngle, innerShare, legend, centre, format, tooltip, 'aria-label': ariaLabel, }: PolarSunburstChartProps): import("react").JSX.Element;
