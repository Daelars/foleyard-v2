export type RGB = readonly [number, number, number];
export declare const WHITE: RGB;
/** Parse `#rgb` or `#rrggbb`. Anything else reads as white. */
export declare function toRgb(hex: string): RGB;
export declare function mix(a: RGB, b: RGB, t: number): RGB;
export declare function rgbCss(c: RGB): string;
