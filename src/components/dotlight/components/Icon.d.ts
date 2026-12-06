import type { CSSProperties } from 'react';
import { type ColorValue } from '../tokens';
declare const ICONS: {
    readonly apps: string;
    readonly terminal: "<rect x=\"1\" y=\"2.5\" width=\"14\" height=\"11\" rx=\"2.6\" fill=\"currentColor\"/><path d=\"M4.3 6.1 6.7 8l-2.4 1.9M8.3 10.3h3.4\" fill=\"none\" stroke=\"#121214\" stroke-opacity=\".6\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>";
    readonly photo: `<path d="M1 13.6 5.7 6.2l3.2 4.6 1.9-2.5 4.2 5.3Z" fill="currentColor" stroke="currentColor" stroke-linejoin="round"/><circle cx="11.6" cy="3.9" r="1.9" fill="currentColor" opacity=".6"/>`;
    readonly film: "<rect x=\"1.5\" y=\"2\" width=\"13\" height=\"12\" rx=\"2\" fill=\"currentColor\"/><path d=\"M4.5 2v12M11.5 2v12M1.5 5.5h3M1.5 8h3M1.5 10.5h3M11.5 5.5h3M11.5 8h3M11.5 10.5h3\" stroke=\"#121214\" stroke-opacity=\".6\"/>";
    readonly document: "<path d=\"M3.5 2h5.4l3.6 3.6V14H3.5Z\" fill=\"currentColor\" stroke=\"currentColor\" stroke-linejoin=\"round\"/><path d=\"M8.9 2v3.6h3.6\" fill=\"none\" stroke=\"#121214\" stroke-opacity=\".6\"/><path d=\"M5.6 8.4h4.8M5.6 10.9h4.8\" stroke=\"#121214\" stroke-opacity=\".6\" stroke-linecap=\"round\"/>";
    readonly music: `<path d="M6.2 11.6V3.4l7.3-1.8v8.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><ellipse cx="4.3" cy="11.8" rx="2.4" ry="1.9" fill="currentColor"/><ellipse cx="11.6" cy="10" rx="2.4" ry="1.9" fill="currentColor"/>`;
    readonly gear: `<circle cx="8" cy="8" r="5.4" fill="none" stroke="currentColor" stroke-width="2.6" stroke-dasharray="2.12 2.12"/><circle cx="8" cy="8" r="3.7" fill="none" stroke="currentColor" stroke-width="1.7"/>`;
    readonly box: "<path d=\"M8 1.3 14.2 4.7v6.6L8 14.7 1.8 11.3V4.7Z\" fill=\"currentColor\" opacity=\".6\"/><path d=\"M8 1.3 14.2 4.7 8 8.1 1.8 4.7Z\" fill=\"currentColor\"/><path d=\"M8 8.1v6.6\" stroke=\"#121214\" stroke-opacity=\".6\"/>";
    readonly trash: string;
    readonly folder: "<path d=\"M1.5 4a1.5 1.5 0 0 1 1.5-1.5h3.2l1.6 1.8H13A1.5 1.5 0 0 1 14.5 5.8v6.7A1.5 1.5 0 0 1 13 14H3a1.5 1.5 0 0 1-1.5-1.5Z\" fill=\"currentColor\"/><path d=\"M1.5 6.5h13\" stroke=\"#121214\" stroke-opacity=\".6\"/>";
    readonly cpu: "<rect x=\"3.5\" y=\"3.5\" width=\"9\" height=\"9\" rx=\"1.8\" fill=\"currentColor\"/><rect x=\"6\" y=\"6\" width=\"4\" height=\"4\" rx=\".8\" fill=\"none\" stroke=\"#121214\" stroke-opacity=\".6\"/><path d=\"M6 1.5v2M10 1.5v2M6 12.5v2M10 12.5v2M1.5 6h2M1.5 10h2M12.5 6h2M12.5 10h2\" stroke=\"currentColor\" stroke-width=\"1.3\" stroke-linecap=\"round\"/>";
    readonly memory: "<rect x=\"1.5\" y=\"4\" width=\"13\" height=\"7\" rx=\"1.5\" fill=\"currentColor\"/><path d=\"M4.5 6.2v2.6M7 6.2v2.6M9.5 6.2v2.6M12 6.2v2.6\" stroke=\"#121214\" stroke-opacity=\".6\" stroke-linecap=\"round\"/><path d=\"M3.5 11v2M6.5 11v2M9.5 11v2M12.5 11v2\" stroke=\"currentColor\" stroke-width=\"1.2\" stroke-linecap=\"round\"/>";
    readonly bolt: `<path d="M9.3 1.2 3 9.1h4.5l-.9 5.7L13 6.9H8.4Z" fill="currentColor" stroke="currentColor" stroke-width=".6" stroke-linejoin="round"/>`;
    readonly wifi: "<path d=\"M1.8 6.2a9 9 0 0 1 12.4 0M4 8.6a5.8 5.8 0 0 1 8 0M6.2 11a2.6 2.6 0 0 1 3.6 0\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"8\" cy=\"13.1\" r=\"1.1\" fill=\"currentColor\"/>";
    readonly cloud: `<path d="M4.6 13a3.4 3.4 0 0 1-.4-6.8 4.3 4.3 0 0 1 8.2 1A2.9 2.9 0 0 1 12 13Z" fill="currentColor"/>`;
    readonly globe: "<circle cx=\"8\" cy=\"8\" r=\"6.3\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M1.8 8h12.4M8 1.7c-3.3 3.5-3.3 9.1 0 12.6M8 1.7c3.3 3.5 3.3 9.1 0 12.6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.2\"/>";
    readonly bell: "<path d=\"M3.2 11.2V7.4a4.8 4.8 0 0 1 9.6 0v3.8l1.2 1.4H2Z\" fill=\"currentColor\" stroke=\"currentColor\" stroke-linejoin=\"round\"/><path d=\"M6.4 13.9a1.7 1.7 0 0 0 3.2 0\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>";
    readonly lock: "<rect x=\"2.8\" y=\"7\" width=\"10.4\" height=\"7.5\" rx=\"1.8\" fill=\"currentColor\"/><path d=\"M5 7V5a3 3 0 0 1 6 0v2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M8 9.8v1.8\" stroke=\"#121214\" stroke-opacity=\".6\" stroke-width=\"1.5\" stroke-linecap=\"round\"/>";
    readonly user: `<circle cx="8" cy="5" r="3" fill="currentColor"/><path d="M2.3 14.5a5.7 5.7 0 0 1 11.4 0Z" fill="currentColor" opacity=".7"/>`;
    readonly sparkle: `<path d="M8 1.2c.5 3.3 1.5 4.3 4.8 4.8-3.3.5-4.3 1.5-4.8 4.8-.5-3.3-1.5-4.3-4.8-4.8 3.3-.5 4.3-1.5 4.8-4.8Z" fill="currentColor"/><path d="M12.6 10.4c.2 1.5.7 2 2.2 2.2-1.5.2-2 .7-2.2 2.2-.2-1.5-.7-2-2.2-2.2 1.5-.2 2-.7 2.2-2.2Z" fill="currentColor" opacity=".6"/>`;
    readonly moon: `<path d="M13.6 10.2A6 6 0 0 1 5.8 2.4a6 6 0 1 0 7.8 7.8Z" fill="currentColor"/>`;
    readonly clock: "<circle cx=\"8\" cy=\"8\" r=\"6.3\" fill=\"currentColor\"/><path d=\"M8 4.6V8l2.3 1.6\" stroke=\"#121214\" stroke-opacity=\".6\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>";
    readonly download: "<path d=\"M8 2v8.2M4.6 7 8 10.4 11.4 7M2.5 13.5h11\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>";
    readonly upload: "<path d=\"M8 10.5V2.3M4.6 5.5 8 2.1l3.4 3.4M2.5 13.5h11\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>";
    readonly check: `<path d="M3 8.6 6.4 11.9 13 4.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
    readonly x: "<path d=\"M4 4l8 8M12 4l-8 8\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.6\"/>";
    readonly plus: "<path d=\"M8 3v10M3 8h10\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.6\"/>";
    readonly minus: "<path d=\"M3 8h10\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.6\"/>";
    readonly search: "<circle cx=\"7\" cy=\"7\" r=\"4.6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"m10.4 10.4 3.6 3.6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>";
    readonly 'chevron-right': "<path d=\"m6 3.5 4.5 4.5L6 12.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.6\"/>";
    readonly 'chevron-down': "<path d=\"M3.5 6 8 10.5 12.5 6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.6\"/>";
    readonly 'arrow-up-right': "<path d=\"M4.5 11.5 11.5 4.5M5.5 4.5h6v6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>";
    readonly rescan: string;
    readonly info: "<circle cx=\"8\" cy=\"8\" r=\"6.3\" fill=\"currentColor\"/><path d=\"M8 7.3v3.9\" stroke=\"#121214\" stroke-opacity=\".6\" stroke-width=\"1.6\" stroke-linecap=\"round\"/><circle cx=\"8\" cy=\"5\" r=\"1\" fill=\"#121214\" fill-opacity=\".6\"/>";
    readonly warning: "<path d=\"M8 1.8 15 14H1Z\" fill=\"currentColor\" stroke=\"currentColor\" stroke-linejoin=\"round\"/><path d=\"M8 6.2v3.6\" stroke=\"#121214\" stroke-opacity=\".6\" stroke-width=\"1.6\" stroke-linecap=\"round\"/><circle cx=\"8\" cy=\"11.8\" r=\"1\" fill=\"#121214\" fill-opacity=\".6\"/>";
    readonly play: `<path d="M4.5 2.6v10.8a.8.8 0 0 0 1.2.7l8.6-5.4a.8.8 0 0 0 0-1.4L5.7 1.9a.8.8 0 0 0-1.2.7Z" fill="currentColor"/>`;
    readonly pause: `<rect x="3.5" y="2.5" width="3.2" height="11" rx="1" fill="currentColor"/><rect x="9.3" y="2.5" width="3.2" height="11" rx="1" fill="currentColor"/>`;
};
export type IconName = keyof typeof ICONS;
export declare const iconNames: IconName[];
export interface IconProps {
    name: IconName;
    /** Pixel size. Defaults to 16. */
    size?: number;
    color?: ColorValue;
    className?: string;
    style?: CSSProperties;
    /** Give the icon a name for screen readers. Without it the icon is decorative. */
    label?: string;
}
export declare function Icon({ name, size, color, className, style, label }: IconProps): import("react").JSX.Element;
export {};
