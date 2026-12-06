import { type CSSProperties } from 'react';
import { DotSurface, type Overhang } from '../engine/surface';
import { type FrameCallback } from '../engine/ticker';
/** True when the viewer asked for less motion. */
export declare function useReducedMotion(): boolean;
/** Run `fn` on every animation frame, on the loop shared with all dotlight canvases. */
export declare function useFrame(fn: FrameCallback, active?: boolean): void;
export interface TweenOptions {
    /** Seconds. */
    duration?: number;
    ease?: (t: number) => number;
}
export declare const easeInOutCubic: (t: number) => number;
export declare const easeOutCubic: (t: number) => number;
/** Animate a number toward `target` whenever it changes. Good for counting stats. */
export declare function useTween(target: number, { duration, ease }?: TweenOptions): number;
/**
 * Wire a scene to a canvas that overhangs a sized box. Pauses while the box is
 * off screen and follows its size and the device pixel ratio.
 *
 * `frame` returns true while something is moving. When it returns false the
 * canvas drops to IDLE_FPS until the next render or the next busy frame.
 */
export declare function useDotCanvas(frame: (surface: DotSurface, time: number, dt: number) => boolean | void, overhang: Overhang): {
    boxRef: import("react").RefObject<HTMLDivElement | null>;
    canvasRef: import("react").RefObject<HTMLCanvasElement | null>;
    canvasStyle: CSSProperties;
};
