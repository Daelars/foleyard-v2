import type { DotSurface } from '../surface';
export interface RingSceneProps {
    /** 0–1. */
    readonly value: number;
    readonly color: string;
    readonly rings: number;
    /** Degrees of sweep. 360 is a full ring starting at 12 o'clock; less makes a gauge open at the bottom. */
    readonly arc: number;
    readonly motion: boolean;
    readonly dot: number;
    readonly gap: number;
    readonly glow: number;
}
/** Concentric rings of dots, lit clockwise up to a value. */
export declare class RingScene {
    private readonly dots;
    private shown;
    private speed;
    /** Draw one frame. Returns true while the value is still moving. */
    frame(surface: DotSurface, p: RingSceneProps, time: number, dt: number): boolean;
}
