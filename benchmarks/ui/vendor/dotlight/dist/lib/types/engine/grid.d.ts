/** A centred grid of square dots inside a box. */
export interface Grid {
    readonly cols: number;
    readonly rows: number;
    /** Top-left of the first dot. */
    readonly x0: number;
    readonly y0: number;
    readonly dot: number;
    readonly pitch: number;
}
/**
 * Fit a grid of `dot`-sized squares every `pitch` pixels inside the box.
 * Pass `dpr` to snap dot, pitch and origin to whole device pixels, so every dot
 * lands crisp and evenly spaced.
 */
export declare function fitGrid(width: number, height: number, dot: number, pitch: number, inset: number, dpr?: number): Grid;
