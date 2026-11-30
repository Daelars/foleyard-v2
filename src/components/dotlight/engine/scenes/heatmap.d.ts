import type { DotSurface } from '../surface';
export interface HeatmapSceneProps {
    /** Columns of rows, each value 0–1. */
    readonly data: readonly (readonly number[])[];
    readonly color: string;
    /** Side of one cell in CSS pixels. Each cell is a 2×2 cluster of dots. */
    readonly cell: number;
    readonly gap: number;
    readonly focus: readonly [number, number] | null;
    readonly motion: boolean;
    readonly glow: number;
}
/** A grid of 2×2 dot clusters whose lit count follows the value: a contribution graph. */
export declare class HeatmapScene {
    private readonly dots;
    private born;
    cellAt(x: number, y: number, p: Pick<HeatmapSceneProps, 'cell' | 'gap' | 'data'>): [number, number] | null;
    /** Draw one frame. Returns true while the reveal sweep is still crossing. */
    frame(surface: DotSurface, p: HeatmapSceneProps, time: number): boolean;
}
