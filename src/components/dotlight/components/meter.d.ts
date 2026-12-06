import type { CSSProperties } from 'react';
import { type ColorValue } from '../tokens';
export interface DotMeterProps {
    /** 0–1. Values outside the range are clamped. */
    value: number;
    color?: ColorValue;
    /** 0–1. A white limit line over the bar, e.g. a target or another teacher's score. */
    tick?: number;
    /** CSS width. Leave out to fill the row or table cell. */
    width?: number | string;
    className?: string;
    style?: CSSProperties;
    /** Describes the reading for screen readers. Defaults to the percentage. */
    'aria-label'?: string;
}
/**
 * A light, CSS-only dot bar for table rows and lists, where a canvas per row
 * would be wasteful. Same look as `DotProgress`, no JS: an 8px dotted track, a
 * tinted dot fill, and an optional white tick.
 */
export declare function DotMeter({ value, color, tick, width, className, style, 'aria-label': ariaLabel }: DotMeterProps): import("react").JSX.Element;
