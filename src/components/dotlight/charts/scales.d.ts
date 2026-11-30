/** A numeric axis: linear by default, or logarithmic. */
export interface NumberAxis {
    type?: 'linear' | 'log';
    min: number;
    max: number;
    /** Tick values. Defaults to round numbers across the range. */
    ticks?: readonly number[];
    format?: (value: number) => string;
    /** Axis title. */
    label?: string;
    /** Hide the tick labels (the gridlines stay). */
    hideTicks?: boolean;
}
/** A category axis: one band per value, in order. */
export interface BandAxis {
    type: 'band';
    domain: readonly string[];
    /** Share of each band left empty between bars, 0–1. Defaults to 0.25. */
    padding?: number;
    format?: (value: string) => string;
    label?: string;
    hideTicks?: boolean;
}
export type Axis = NumberAxis | BandAxis;
/**
 * Maps a value to a 0–1 fraction of the plot box. For band axes it returns the
 * centre of the band, and `bandwidth` is the band's width as a fraction.
 */
export interface Scale {
    (value: number | string): number;
    /** Width of one band (band axes); 0 for numeric axes. */
    bandwidth: number;
    /** Start of a band (band axes). */
    start: (value: string) => number;
    ticks: readonly (number | string)[];
    label: (tick: number | string) => string;
    isBand: boolean;
}
/** Build a scale. `flip` puts the minimum at 1 (bottom) for y axes. */
export declare function makeScale(axis: Axis, flip?: boolean): Scale;
/** Round-number ticks: 1-2-5 decades on a log axis, about five steps on a linear one. */
export declare function niceTicks(min: number, max: number, log?: boolean): number[];
export declare function formatNumber(v: number): string;
/** The smallest and largest of some numbers, padded by a share of the span. */
export declare function extent(values: readonly number[], pad?: number): [number, number];
