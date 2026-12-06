import type { ComponentPropsWithRef, ElementType, ReactNode } from 'react';
import type { ColorValue } from '../tokens';
export type TextTone = 'primary' | 'secondary' | 'muted' | 'faint';
export interface TextProps extends ComponentPropsWithRef<'span'> {
    tone?: TextTone;
    size?: 'xs' | 'sm' | 'md' | 'lg';
    weight?: 'regular' | 'medium' | 'semibold';
    mono?: boolean;
    /** Tabular figures, so changing numbers don't jiggle. */
    numeric?: boolean;
    /** Clip to one line with an ellipsis. */
    truncate?: boolean;
    as?: ElementType;
}
export declare function Text({ tone, size, weight, mono, numeric, truncate, as, className, ...rest }: TextProps): import("react").JSX.Element;
export interface StatProps {
    /** The headline figure, e.g. "357.8 GB". */
    value: ReactNode;
    /** Quieter text after it, e.g. "of 512 GB used". */
    label?: ReactNode;
    size?: 'sm' | 'md' | 'lg' | 'xl';
    className?: string;
}
export declare function Stat({ value, label, size, className }: StatProps): import("react").JSX.Element;
export interface StatusLineProps extends ComponentPropsWithRef<'p'> {
    icon?: ReactNode;
    /** Tints the icon. */
    color?: ColorValue;
}
/**
 * One line that says what is happening now: "Calculating ~/Movies", or a hovered
 * category's detail. Overflow ellipsizes rather than wrapping.
 */
export declare function StatusLine({ icon, color, className, style, children, ...rest }: StatusLineProps): import("react").JSX.Element;
/** Emphasised words in a StatusLine or Notice. */
export declare function Strong({ className, ...rest }: ComponentPropsWithRef<'span'>): import("react").JSX.Element;
/** De-emphasised words in a StatusLine or Notice. */
export declare function Muted({ className, ...rest }: ComponentPropsWithRef<'span'>): import("react").JSX.Element;
/** A file path or identifier in faint monospace. Ellipsizes when it runs out of room. */
export declare function Path({ className, ...rest }: ComponentPropsWithRef<'span'>): import("react").JSX.Element;
export declare function Kbd({ className, ...rest }: ComponentPropsWithRef<'kbd'>): import("react").JSX.Element;
