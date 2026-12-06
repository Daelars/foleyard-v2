import { type CSSProperties, type ReactNode } from 'react';
import { type Hit, type Painter, type Sweep } from '../engine/painter';
import type { ColorValue } from '../tokens';
import { type Axis, type Scale } from './scales';
export interface LegendEntry {
    id: string;
    label: string;
    color: ColorValue;
}
export interface DotFrameProps<D = unknown> {
    /** Total height in pixels, axes included. Defaults to 280. */
    height?: number;
    /** The x axis. Leave out for charts without one (pie, treemap); the scale is then 0–1. */
    x?: Axis;
    /** The y axis. Numeric y scales put the minimum at the bottom. */
    y?: Axis;
    /**
     * Paint the chart. `sx` and `sy` map values to 0–1 fractions of the plot box
     * (sy is top-down, so a higher value is nearer 0). Register hover targets with p.hit*.
     */
    draw: (p: Painter, sx: Scale, sy: Scale) => void;
    /** Tooltip content for the hovered target. */
    tooltip?: (hit: Hit<D>) => ReactNode;
    /**
     * Render the tip yourself, e.g. in a fixed layer so it is not clipped by a
     * scrolling or `overflow: hidden` panel. Called with `null` content on leave.
     * `anchor` is in viewport pixels. The in-frame tip is not drawn when this is set.
     */
    renderTip?: (content: ReactNode, anchor: {
        x: number;
        y: number;
    }) => void;
    /** Called on click over a registered hover target. */
    onMarkClick?: (hit: Hit<D>) => void;
    /** Series ids the chart should not draw or make hoverable. */
    hidden?: ReadonlySet<string>;
    /** A legend under the chart; hovering an entry focuses the series with that id. */
    legend?: readonly LegendEntry[];
    /** Focused series. Leave undefined to follow hover. */
    focus?: string | null;
    onFocusChange?: (id: string | null) => void;
    /** How the chart reveals on mount. Defaults to 'x'. */
    sweep?: Sweep;
    /** Alpha of the background dot field. Defaults to 0.04; 0 hides it. */
    field?: number;
    /** Brighten the field along tick lines. Defaults to true. */
    grid?: boolean;
    /** Keep drawing every frame, for charts that move on their own. */
    live?: boolean;
    /** Override the space reserved around the plot box for axes. */
    margin?: Partial<{
        top: number;
        right: number;
        bottom: number;
        left: number;
    }>;
    /** DOM laid over the plot box, e.g. a donut's centre label. */
    overlay?: ReactNode;
    dot?: number;
    gap?: number;
    glow?: number;
    className?: string;
    style?: CSSProperties;
    'aria-label'?: string;
}
/**
 * The frame every dotlight chart is built on: axes and gridlines as DOM, a
 * dot-matrix canvas for the marks, hover targets with a tooltip, and an optional
 * legend whose entries spotlight their series.
 */
export declare function DotFrame<D = unknown>(props: DotFrameProps<D>): import("react").JSX.Element;
