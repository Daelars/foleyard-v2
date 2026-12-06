import { type ReactNode } from 'react';
import { type ColorValue } from '../tokens';
export type MapProjection = 'equirectangular' | 'orthographic';
export interface WorldRegion {
    id: string;
    label: string;
}
export interface WorldMapProps {
    projection?: MapProjection;
    /** Longitude at the centre, in degrees. Only the globe uses it. Defaults to -20. */
    rotate?: number;
    color?: ColorValue;
    height?: number;
    /** Latitude and longitude lines. Defaults to true. */
    graticule?: boolean;
    tooltip?: (region: WorldRegion) => ReactNode;
    'aria-label'?: string;
}
/**
 * A world map from hand-written continent outlines under an equirectangular or
 * orthographic projection: TanStack's `geoShape`. Land is a dot fill, so the
 * matrix itself is the geography.
 */
export declare function WorldMapChart({ projection, rotate, color, height, graticule, tooltip, 'aria-label': ariaLabel, }: WorldMapProps): import("react").JSX.Element;
export interface BubbleMapDatum {
    id: string;
    label: string;
    lon: number;
    lat: number;
    value: number;
}
export interface BubbleMapProps {
    data: readonly BubbleMapDatum[];
    projection?: MapProjection;
    rotate?: number;
    color?: ColorValue;
    /** Value at the largest bubble. Defaults to the largest in the data. */
    max?: number;
    height?: number;
    format?: (value: number) => string;
    tooltip?: (d: BubbleMapDatum) => ReactNode;
    'aria-label'?: string;
}
/** Projected points by magnitude: TanStack's `geoPath().pointRadius()`. Area reads the value. */
export declare function BubbleMapChart({ data, projection, rotate, color, max, height, format, tooltip, 'aria-label': ariaLabel, }: BubbleMapProps): import("react").JSX.Element;
export interface MapCity {
    id: string;
    label: string;
    lon: number;
    lat: number;
}
export interface RouteDatum {
    from: string;
    to: string;
    label?: string;
}
export interface RouteMapProps {
    cities: readonly MapCity[];
    routes: readonly RouteDatum[];
    projection?: MapProjection;
    rotate?: number;
    height?: number;
    /** Seconds for the travelling dot to cross an arc. Defaults to 9. */
    speed?: number;
    tooltip?: (route: RouteDatum) => ReactNode;
    'aria-label'?: string;
}
/**
 * Routes over geography: TanStack's layered `geoShape` line and point features.
 * Each arc is a sampled great circle; a bright dot travels it on every frame.
 */
export declare function RouteMapChart({ cities, routes, projection, rotate, height, speed, tooltip, 'aria-label': ariaLabel, }: RouteMapProps): import("react").JSX.Element;
export interface TileMapDatum {
    id: string;
    /** Short label printed in the tile. */
    label: string;
    /** Grid position, 0-based. */
    col: number;
    row: number;
    value: number;
}
export interface TileMapProps {
    data: readonly TileMapDatum[];
    color?: ColorValue;
    height?: number;
    /** Number of columns; defaults to the widest column in the data plus one. */
    columns?: number;
    format?: (value: number) => string;
    tooltip?: (d: TileMapDatum) => ReactNode;
    'aria-label'?: string;
}
/**
 * A choropleth on a square-tile map: TanStack's country choropleth, where each
 * region is a tile of equal area. Brightness carries the value.
 */
export declare function TileMapChart({ data, color, height, columns, format, tooltip, 'aria-label': ariaLabel, }: TileMapProps): import("react").JSX.Element;
export interface VectorFieldDatum {
    /** Position, 0–1 across and down. */
    x: number;
    y: number;
    /** Direction in degrees clockwise from up. */
    angle: number;
    magnitude: number;
}
export interface VectorFieldProps {
    data: readonly VectorFieldDatum[];
    color?: ColorValue;
    /** Length of the strongest arrow, in CSS pixels. Defaults to 26. */
    length?: number;
    height?: number;
    tooltip?: (d: VectorFieldDatum) => ReactNode;
    'aria-label'?: string;
}
/**
 * Direction and magnitude across a plane: TanStack's `vector` mark, drawn as
 * short arrows whose length and brightness follow the sampled magnitude.
 */
export declare function VectorFieldChart({ data, color, length, height, tooltip, 'aria-label': ariaLabel, }: VectorFieldProps): import("react").JSX.Element;
