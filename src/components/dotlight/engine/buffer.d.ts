import type { RGB } from './color';
/**
 * A pixel buffer for square dots. Scenes write thousands of dots a frame; doing
 * that as canvas fillRect calls means thousands of draw ops. Writing them into
 * one ImageData and uploading it once is far cheaper.
 *
 * Coordinates are CSS pixels relative to the box. Dots are snapped to device
 * pixels, so pair this with a grid from `fitGrid(..., dpr)` for even spacing.
 */
export declare class DotBuffer {
    private readonly canvas;
    private readonly ctx;
    private image;
    private px;
    private w;
    private h;
    private dpr;
    /** Rows touched since the last clear, so clearing skips untouched space. */
    private minRow;
    private maxRow;
    constructor();
    /** Size to a box of `width` × `height` CSS pixels. */
    resize(width: number, height: number, dpr: number): void;
    /** Rows cleared since the last upload; they must be re-sent even if nothing is drawn there now. */
    private staleMin;
    private staleMax;
    clear(): void;
    /**
     * Paint one square dot: `rgb` at `alpha`, with white laid over it at `white`.
     * Later dots replace earlier ones where they overlap; they are not blended.
     */
    dot(x: number, y: number, size: number, rgb: RGB, alpha: number, white?: number): void;
    /** Upload and draw onto `L`, whose transform is CSS pixels with (0, 0) at the box. */
    flush(L: CanvasRenderingContext2D): void;
}
