/** Integer hash → [0, 1). */
export declare function hash(a: number, b: number, c: number, d: number): number;
/** A stable positive seed for an id, so a segment keeps its dot pattern wherever it moves. */
export declare function seedOf(id: string): number;
export interface DotSample {
    /** 0–1. Whether the dot is lit; cross-fades when it re-rolls. */
    lit: number;
    /** ~0.78–1. Slow per-dot shimmer. */
    twinkle: number;
    /** 0–1. A brief white flash on a few dots. */
    sparkle: number;
}
/**
 * The living-dot model shared by every scene. Each dot re-rolls on its own slow
 * clock and cross-fades into its next state, so patterns drift without popping.
 * Returns a shared object: read it before calling again.
 */
export declare function sampleDot(seed: number, c: number, r: number, time: number, density: number, sparkleChance?: number): DotSample;
/** Lit dots settle along the bottom edge and cling a little to the top. */
export declare function rowProfile(rows: number): number[];
