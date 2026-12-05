import { type ReactNode } from 'react';
export interface SpotlightApi {
    /** The id currently spotlighted, or null. */
    readonly focus: string | null;
    enter(id: string): void;
    /** Clears the spotlight only if `id` still holds it, so moving between targets doesn't flicker. */
    leave(id: string): void;
    clear(): void;
}
export interface SpotlightProps {
    children: ReactNode;
    /** Ignore hovers, e.g. while the data is still loading. */
    disabled?: boolean;
}
/**
 * Links everything inside it that talks about the same ids. Hover a legend item,
 * a bar segment or a button and every other part dims.
 */
export declare function Spotlight({ children, disabled }: SpotlightProps): import("react").JSX.Element;
/** The nearest Spotlight, or null outside one. */
export declare function useSpotlight(): SpotlightApi | null;
/** Make an element a spotlight target. Spread `handlers` onto it. */
export declare function useSpotlightTarget(id: string | undefined): {
    focused: boolean;
    dimmed: boolean;
    handlers: {
        onPointerEnter: () => void;
        onPointerLeave: () => void;
        onFocus: () => void;
        onBlur: () => void;
    } | {
        onPointerEnter?: undefined;
        onPointerLeave?: undefined;
        onFocus?: undefined;
        onBlur?: undefined;
    };
};
