import type { DotSurface } from '../surface';
export interface BarSegmentInput {
    readonly id: string;
    /** Hex colour. */
    readonly color: string;
    readonly value: number;
}
export interface BarSceneProps {
    readonly segments: readonly BarSegmentInput[];
    readonly max: number;
    /** Segment to spotlight. The others dim. */
    readonly focus: string | null;
    /** Ride a white front along the end of the filled part. */
    readonly scanning: boolean;
    /** Shrinking segments heat up at their trailing edge and shed particles. */
    readonly dissolve: boolean;
    /** Ignore values and sweep a comet along the track. */
    readonly indeterminate: boolean;
    readonly motion: boolean;
    readonly radius: number;
    readonly dot: number;
    readonly gap: number;
    /** Seconds to ease toward new values. 0 follows them exactly. */
    readonly transition: number;
    /** Draw the dim dots of the empty track. */
    readonly track: boolean;
    readonly glow: number;
}
/** The segmented dot-matrix bar behind DotBar, DotProgress and DotSlider. */
export declare class BarScene {
    private readonly shown;
    private readonly emphasis;
    private readonly heat;
    private readonly particles;
    private readonly dots;
    private slots;
    private rows;
    private density;
    private usedX;
    private scanGlow;
    private settling;
    /** The segment under `x` CSS pixels from the bar's left edge. */
    segmentAt(x: number): string | null;
    /** The eased value currently on screen for a segment. */
    shownValue(id: string): number;
    /**
     * Draw one frame. Returns true while something is moving (values easing,
     * scanning, particles, focus fading); false when only the slow twinkle is
     * left, which lets the caller drop to a lower frame rate.
     */
    frame(surface: DotSurface, p: BarSceneProps, time: number, dt: number): boolean;
    private layout;
    /** Break dots off the trailing edge of every shrinking segment. */
    private shed;
    private drawShell;
    private drawCells;
    /** A soft band of light that sweeps the empty track, for work of unknown length. */
    private drawComet;
    /** A soft white bloom at the end of the bar while it is still growing. */
    private drawScanFront;
}
