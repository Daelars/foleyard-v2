import type { ReactNode } from 'react';
import { type ColorValue } from '../tokens';
export interface SankeyNodeDatum {
    id: string;
    label: string;
    /** Flow stage, used for colouring. */
    stage?: string;
    /** Overrides the stage colour. */
    color?: ColorValue;
}
export interface SankeyLinkDatum {
    source: string;
    target: string;
    value: number;
    color?: ColorValue;
}
export interface SankeyChartProps {
    nodes: readonly SankeyNodeDatum[];
    links: readonly SankeyLinkDatum[];
    height?: number;
    color?: ColorValue;
    /** Node colours by stage. */
    stageColors?: Readonly<Record<string, ColorValue>>;
    /** Tint each band by its source node's colour, or use one colour for every band. */
    linkColor?: 'source' | 'uniform';
    /** Node labels above each node: names, or names with their flow value. */
    labels?: 'none' | 'name' | 'value';
    /** Suffix for values in tooltips and value labels, e.g. "clips". */
    unit?: string;
    format?: (value: number) => string;
    tooltipNode?: (node: SankeyNodeDatum, value: number) => ReactNode;
    tooltipLink?: (link: SankeyLinkDatum) => ReactNode;
    'aria-label'?: string;
}
/**
 * A Sankey diagram: TanStack's sankeyDiagram with link/rect/text marks. Columns of
 * nodes are sized by the flow through them; each link is a band of dots along a
 * smooth curve. Hovering a node lights only the flows that touch it.
 */
export declare function SankeyChart({ nodes, links, height, color, stageColors, linkColor, labels, unit, format, tooltipNode, tooltipLink, 'aria-label': ariaLabel, }: SankeyChartProps): import("react").JSX.Element;
export interface TreeDatum {
    /** Dotted path, e.g. "pipeline.clean.dedupe". Ancestors are implied. */
    path: string;
    /** Optional label for the last segment, when the path segment is a slug. */
    label?: string;
}
export interface TreeChartProps {
    data: readonly TreeDatum[];
    delimiter?: string;
    height?: number;
    /** Labels beside every node. Defaults to true. */
    labels?: boolean;
    tooltip?: (node: TreeDatum, depth: number, leaves: number) => ReactNode;
    'aria-label'?: string;
}
/**
 * A tidy tree / dendrogram: TanStack's treeLayout with link, dot and text marks.
 * Nodes are dots, parent-child links are elbow polylines, and the names live in a
 * DOM layer over the plot so they stay crisp.
 */
export declare function TreeChart({ data, delimiter, height, labels, tooltip, 'aria-label': ariaLabel, }: TreeChartProps): import("react").JSX.Element;
export interface TreemapDatum {
    /** Dotted path: "datasets.beat-sheets". The first segment groups the cells. */
    path: string;
    value: number;
    color?: ColorValue;
}
export interface TreemapChartProps {
    data: readonly TreemapDatum[];
    delimiter?: string;
    height?: number;
    /** In-cell labels and group headings. Defaults to true. */
    labels?: boolean;
    /** Suffix for values in tooltips, e.g. "clips". */
    unit?: string;
    format?: (value: number) => string;
    tooltip?: (datum: TreemapDatum, share: number) => ReactNode;
    'aria-label'?: string;
}
/**
 * A squarified treemap: TanStack's treemap mark. Leaves are nested inside their
 * group, drawn as living texture blocks with a one-dot gutter.
 */
export declare function TreemapChart({ data, delimiter, height, labels, unit, format, tooltip, 'aria-label': ariaLabel, }: TreemapChartProps): import("react").JSX.Element;
export interface SunburstDatum {
    /** Dotted path, e.g. "datasets.train.beats". */
    path: string;
    value: number;
    color?: ColorValue;
}
export interface SunburstChartProps {
    data: readonly SunburstDatum[];
    delimiter?: string;
    height?: number;
    /** Inner radius as a share of the outer, 0–0.7. */
    donut?: number;
    /** Shown in the middle. */
    centre?: ReactNode;
    /** Suffix for values in tooltips, e.g. "clips". */
    unit?: string;
    format?: (value: number) => string;
    tooltip?: (datum: SunburstDatum, share: number) => ReactNode;
    'aria-label'?: string;
}
/**
 * A sunburst: TanStack's polar + sunburst. One dotted ring per depth, angle
 * carrying the branch's share of the corpus.
 */
export declare function SunburstChart({ data, delimiter, height, donut, centre, unit, format, tooltip, 'aria-label': ariaLabel, }: SunburstChartProps): import("react").JSX.Element;
export interface VoronoiSeed {
    id: string;
    label: string;
    /** 0–1 across the plot box. */
    x: number;
    /** 0–1 down the plot box. */
    y: number;
    value?: number;
    color?: ColorValue;
}
export interface VoronoiChartProps {
    seeds: readonly VoronoiSeed[];
    height?: number;
    color?: ColorValue;
    /** Labels under each seed dot. Defaults to true. */
    labels?: boolean;
    tooltip?: (seed: VoronoiSeed, area: number) => ReactNode;
    'aria-label'?: string;
}
/**
 * Voronoi adjacency: TanStack's delaunayLink and spatial index, shown as the cells
 * themselves. Each cell is the region nearest its seed, lit along the edges.
 */
export declare function VoronoiChart({ seeds, height, color, labels, tooltip, 'aria-label': ariaLabel, }: VoronoiChartProps): import("react").JSX.Element;
export interface ForceNodeDatum {
    id: string;
    label?: string;
    /** Colour group, looked up in `colors`. */
    group?: string;
    color?: ColorValue;
}
export interface ForceLinkDatum {
    source: string;
    target: string;
    value?: number;
}
export interface ForceGraphChartProps {
    nodes: readonly ForceNodeDatum[];
    links: readonly ForceLinkDatum[];
    height?: number;
    /** Simulation ticks. Defaults to 320. */
    iterations?: number;
    /** Stage colours by group. */
    colors?: Readonly<Record<string, ColorValue>>;
    /** Label the busiest nodes. Defaults to true. */
    labels?: boolean;
    tooltipNode?: (node: ForceNodeDatum, degree: number) => ReactNode;
    tooltipLink?: (link: ForceLinkDatum) => ReactNode;
    'aria-label'?: string;
}
/**
 * A force-directed network: TanStack's forceLayout with link, dot and text marks.
 * The simulation settles once in memory; links are dotted, node size follows
 * degree, and hovering a node lights it and its neighbours.
 */
export declare function ForceGraphChart({ nodes, links, height, iterations, colors, labels, tooltipNode, tooltipLink, 'aria-label': ariaLabel, }: ForceGraphChartProps): import("react").JSX.Element;
