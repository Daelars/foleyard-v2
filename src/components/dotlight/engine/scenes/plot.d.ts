import { type Grid } from '../grid';
import type { DotSurface } from '../surface';
/** A point already placed in the plot box: 0–1 across, 0–1 down. */
export interface PlotScenePoint {
    readonly fx: number;
    readonly fy: number;
    /** Draw a ring around it, e.g. the setup in production. */
    readonly ring?: boolean;
    /** Burn it white, e.g. the hovered point. */
    readonly hot?: boolean;
}
export interface PlotSceneSeries {
    readonly id: string;
    /** Hex colour. */
    readonly color: string;
    readonly points: readonly PlotScenePoint[];
    /** How consecutive points are joined. */
    readonly line: 'none' | 'straight' | 'step';
    /** Fill the cells under the line with a sparse field of dots. */
    readonly area: boolean;
    /** Draw points as lit clusters. Off for a pure line. */
    readonly markers: boolean;
}
export interface PlotSceneProps {
    readonly series: readonly PlotSceneSeries[];
    /** Tick positions as 0–1 fractions; their rows and columns of dots glow a little brighter. */
    readonly gridX: readonly number[];
    readonly gridY: readonly number[];
    /** Dashed reference lines, e.g. a ceiling score. */
    readonly references: readonly {
        axis: 'x' | 'y';
        f: number;
        color: string;
    }[];
    /** Series to spotlight; the others dim. */
    readonly focus: string | null;
    readonly ringColor: string;
    readonly motion: boolean;
    readonly dot: number;
    readonly gap: number;
    readonly glow: number;
}
/**
 * A scatter, line, step or area chart drawn on the dot grid: the plot area is a
 * field of dim dots, lines are rasterised onto it, and points are lit clusters.
 */
export declare class PlotScene {
    private readonly dots;
    private readonly emphasis;
    private born;
    /** Draw a frame. Returns true while the reveal sweep or a focus change is still moving. */
    frame(surface: DotSurface, p: PlotSceneProps, time: number, dt: number): boolean;
}
export type { Grid };
