import type { DotSurface } from '../surface';
export interface ChartSceneProps {
    readonly data: readonly number[];
    readonly max: number;
    readonly color: string;
    readonly focus: number | null;
    readonly motion: boolean;
    readonly dot: number;
    readonly gap: number;
    readonly glow: number;
}
/** Columns of dots that fill from the bottom: a bar chart in the dot-matrix style. */
export declare class ChartScene {
    private readonly dots;
    private shown;
    private emphasis;
    private bars;
    private born;
    barAt(x: number): number | null;
    /** Centre of a bar in CSS pixels, for positioning tooltips. */
    barCenter(i: number): number | null;
    /** Draw one frame. Returns true while bars are still growing or focus is fading. */
    frame(surface: DotSurface, p: ChartSceneProps, time: number, dt: number): boolean;
}
