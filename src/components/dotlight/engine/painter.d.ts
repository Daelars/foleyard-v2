import { DotBuffer } from './buffer';
import { type RGB } from './color';
import type { DotSurface } from './surface';
/**
 * The drawing core every dot chart uses. Shapes are given in fractions of the
 * plot box (0–1 across, 0–1 down) and rasterised onto the dot grid: points are
 * lit clusters, lines and outlines are lit dots, fills are solid or a living
 * field of dots that re-roll and twinkle. Later shapes replace earlier ones
 * where they overlap.
 */
/** How the chart reveals itself on mount. */
export type Sweep = 'x' | 'y' | 'radial' | 'none';
export type FillMode = 'solid' | 'texture' | 'outline';
export interface ShapeStyle {
    /** 0–1. Defaults vary by shape. */
    alpha?: number;
    /** 0–1 white burned over the colour. */
    white?: number;
    /** Series id for emphasis: when another series is focused this one dims. */
    id?: string;
    /** Skip every n-th dot for a dashed or dotted line. */
    dash?: number;
}
export interface FillStyle extends ShapeStyle {
    /** solid: every dot lit; texture: a sparse living field; outline: the edge only. */
    mode?: FillMode;
    /** 0–1 share of dots lit in texture mode. */
    density?: number;
}
/** A hover target, in CSS pixels of the plot box. */
export type HitShape = {
    kind: 'point';
    x: number;
    y: number;
    r: number;
} | {
    kind: 'rect';
    x0: number;
    y0: number;
    x1: number;
    y1: number;
} | {
    kind: 'arc';
    cx: number;
    cy: number;
    r0: number;
    r1: number;
    a0: number;
    a1: number;
} | {
    kind: 'column';
    x0: number;
    x1: number;
};
export interface Hit<D = unknown> {
    /** Series or group id; hovering it focuses that id. */
    id: string;
    datum: D;
    /** Where the tooltip points, CSS pixels in the plot box. */
    anchor: {
        x: number;
        y: number;
    };
    shape: HitShape;
}
export interface PainterOptions {
    motion: boolean;
    dot: number;
    gap: number;
    sweep: Sweep;
    /** Alpha of the dim background field of dots; 0 hides it. */
    field: number;
    /** Tick positions (fractions) whose rows and columns of the field glow a little brighter. */
    gridX: readonly number[];
    gridY: readonly number[];
    focus: string | null;
    /** The datum under the pointer, so a chart can light it. */
    hover: Hit | null;
    /** Series ids the chart should not draw or make hoverable. */
    hidden?: ReadonlySet<string>;
}
export declare class Painter {
    readonly dots: DotBuffer;
    private readonly emphasisMap;
    private hitList;
    private seen;
    private settling;
    W: number;
    H: number;
    cols: number;
    rows: number;
    pitch: number;
    private x0;
    private y0;
    private dotSize;
    /** Seconds, for twinkle; 0 when motion is off. */
    time: number;
    /** 0–1 eased progress of the mount reveal. */
    reveal: number;
    hover: Hit | null;
    private opts;
    private hidden;
    private dt;
    /** Set up a frame. Called by the scene before the chart draws. */
    begin(W: number, H: number, dpr: number, opts: PainterOptions, time: number, reveal: number, dt: number): void;
    /** Flush the buffer; returns true while emphasis is still easing. */
    end(L: CanvasRenderingContext2D): boolean;
    get hits(): readonly Hit[];
    /** Whether a series is hidden this frame, from `PainterOptions.hidden`. */
    isHidden(id: string | undefined): boolean;
    col(fx: number): number;
    row(fy: number): number;
    /** Fraction → CSS pixels in the plot box. */
    px(fx: number): number;
    py(fy: number): number;
    private cx;
    private cy;
    /** How strongly a series shows: dim 0.25–1 when another is focused, boost 0–1 when it is. */
    emphasis(id: string | undefined): {
        dim: number;
        boost: number;
    };
    /** Whether the mount reveal has reached a cell yet, and how close it is to the front (for the white edge). */
    private front;
    private raw;
    /** Light one cell. `color` is a hex string or RGB. Respects the reveal, the series' emphasis and `hidden`. */
    cell(c: number, r: number, color: string | RGB, alpha?: number, white?: number, id?: string): void;
    /** A living dot: lit and twinkling according to the shared noise, for textures. */
    private living;
    /**
     * A point: a cluster of dots (`size` dots across, any whole number) or, with
     * `px`, a filled disc of that CSS-pixel radius for dots sized by value.
     */
    dot(fx: number, fy: number, color: string, style?: ShapeStyle & {
        /** Dots across: 1, 2, 3 … Defaults to 3. Ignored when `px` is set. */
        size?: number;
        /** Radius in CSS pixels: a filled disc, round at any grid density. */
        px?: number;
        ring?: string;
    }): void;
    /** A dotted ring of CSS-pixel radius `rad` around the cell (c, r). */
    private ring;
    /** A straight run of dots between two points. */
    line(x0: number, y0: number, x1: number, y1: number, color: string, style?: ShapeStyle): void;
    /** A line through points in order. `step` goes across, then up or down. */
    polyline(points: readonly (readonly [number, number])[], color: string, style?: ShapeStyle & {
        step?: boolean;
    }): void;
    /** An axis-aligned rectangle between two corners. */
    rect(x0: number, y0: number, x1: number, y1: number, color: string, style?: FillStyle): void;
    /** The region between an upper and a lower boundary, filled column by column. Points must run left to right. */
    area(top: readonly (readonly [number, number])[], bottom: readonly (readonly [number, number])[] | number, color: string, style?: FillStyle): void;
    /** Any polygon, filled by testing each cell's centre. */
    polygon(points: readonly (readonly [number, number])[], color: string, style?: FillStyle): void;
    /**
     * An annular sector centred at (fcx, fcy). Radii are CSS pixels so circles stay round;
     * angles are radians from 12 o'clock, clockwise. r0 = 0 gives a pie slice.
     */
    arc(fcx: number, fcy: number, r0: number, r1: number, a0: number, a1: number, color: string, style?: FillStyle): void;
    /** A circle of radius r CSS pixels. */
    circle(fcx: number, fcy: number, r: number, color: string, style?: FillStyle): void;
    /** Shared fill: walks cells from `each` and lights them per mode. */
    private fillCells;
    /** Register a hover target. Later targets win where they overlap. Hidden series are skipped. */
    hit<D>(id: string, datum: D, shape: HitShape, anchor?: {
        x: number;
        y: number;
    }): void;
    /** Shorthand: a point target at a fraction position. */
    hitPoint<D>(id: string, datum: D, fx: number, fy: number, r?: number): void;
    /** Shorthand: a rectangle target between two fraction corners. */
    hitRect<D>(id: string, datum: D, x0: number, y0: number, x1: number, y1: number): void;
    /** Shorthand: an arc target, same arguments as `arc`. */
    hitArc<D>(id: string, datum: D, fcx: number, fcy: number, r0: number, r1: number, a0: number, a1: number): void;
    /** Whether the hovered target is this series at (about) this point. */
    isHover(id: string | undefined, fx: number, fy: number): boolean;
}
/** Find the target under a point. Points match within their radius, nearest first. */
export declare function hitTest(hits: readonly Hit[], x: number, y: number): Hit | null;
/** Scene wrapper: runs the reveal clock and the chart's draw on a surface. */
export declare class PainterScene {
    readonly painter: Painter;
    private born;
    frame(surface: DotSurface, draw: (p: Painter) => void, opts: PainterOptions, time: number, dt: number, live: boolean, glow?: number): boolean;
    restart(): void;
}
/** Angle of a vector, radians from 12 o'clock clockwise, 0–2π. */
export declare function angleOf(dx: number, dy: number): number;
/** A point at radius r, angle a (from 12 o'clock clockwise), around (cx, cy). */
export declare function polarPoint(cx: number, cy: number, r: number, a: number): {
    x: number;
    y: number;
};
