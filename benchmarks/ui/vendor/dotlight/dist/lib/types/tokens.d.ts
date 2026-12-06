/**
 * The nine signal colours. They are mirrored as `--dl-<name>` in styles/tokens.css;
 * keep the two in step.
 */
export declare const palette: {
    readonly blue: '#3d8bff';
    readonly green: '#34d058';
    readonly pink: '#ff3d9a';
    readonly violet: '#9d5cff';
    readonly teal: '#1fd0c8';
    readonly yellow: '#ffd426';
    readonly slate: '#b4b4c0';
    readonly orange: '#ff8a1e';
    readonly red: '#ff3b4d';
};
export type PaletteName = keyof typeof palette;
/** A palette name, or any `#rgb` / `#rrggbb` hex colour. */
export type ColorValue = PaletteName | `#${string}`;
export declare const paletteNames: PaletteName[];
/** Resolve a palette name to its hex value. Hex values pass through. */
export declare function resolveColor(color: ColorValue | undefined, fallback?: ColorValue): string;
