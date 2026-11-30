/** How far a canvas reaches past its box, so glow and particles aren't clipped. */
export interface Overhang {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
}
export declare function overhang(sides: number, top?: number): Overhang;
/** A rectangle in CSS pixels, relative to the box's top-left. */
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}
/**
 * A canvas that overhangs its box. Scenes draw a crisp frame into an offscreen
 * layer; `end()` composites it over a bloom made from that layer.
 *
 * The bloom is the expensive part, so it is computed small: a tight halo from a
 * half-resolution copy and a wide one from a quarter-resolution copy, and only
 * over the region the scene says it drew into.
 */
export declare class DotSurface {
    private readonly canvas;
    readonly overhang: Overhang;
    private readonly ctx;
    private readonly layer;
    private readonly lctx;
    private readonly half;
    private readonly hctx;
    private readonly quarter;
    private readonly qctx;
    /** What the previous frame touched, so only that needs clearing. */
    private drawn;
    /** Box size in CSS pixels. */
    width: number;
    height: number;
    dpr: number;
    constructor(canvas: HTMLCanvasElement, overhang: Overhang);
    resize(width: number, height: number, dpr: number): void;
    /** Clear the layer and return its context, in CSS pixels with (0, 0) at the box's top-left. */
    begin(): CanvasRenderingContext2D;
    /**
     * Composite the layer onto the visible canvas. `glow` scales the bloom (0 turns
     * it off). `bounds` is where the scene drew, in box CSS pixels; it defaults to
     * the box. Anything drawn outside it is not shown.
     */
    end(glow?: number, bounds?: Rect): void;
    /** CSS-pixel bounds → device-pixel area on the canvas, padded and snapped to multiples of 4. */
    private area;
}
