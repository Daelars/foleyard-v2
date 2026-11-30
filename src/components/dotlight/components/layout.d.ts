import type { ComponentPropsWithRef, ReactNode } from 'react';
export interface CardProps extends ComponentPropsWithRef<'section'> {
    /** `raised` floats on the page; `inset` sits recessed inside another card. */
    variant?: 'raised' | 'inset';
    /** Fill the background with a faint dot grid. */
    textured?: boolean;
}
export declare function Card({ variant, textured, className, ...rest }: CardProps): import("react").JSX.Element;
export declare function CardBody({ className, ...rest }: ComponentPropsWithRef<'div'>): import("react").JSX.Element;
export interface CardHeaderProps extends Omit<ComponentPropsWithRef<'header'>, 'title'> {
    title?: ReactNode;
    /** Shown under the title, e.g. a StatusLine. */
    subtitle?: ReactNode;
    /** Right-aligned, e.g. a ghost button. */
    action?: ReactNode;
}
export declare function CardHeader({ title, subtitle, action, className, children, ...rest }: CardHeaderProps): import("react").JSX.Element;
export declare function CardFooter({ className, ...rest }: ComponentPropsWithRef<'footer'>): import("react").JSX.Element;
export interface DividerProps {
    className?: string;
    /** Inset from the sides, matching card padding. */
    inset?: boolean;
}
export declare function Divider({ className, inset }: DividerProps): import("react").JSX.Element;
export interface StackProps extends ComponentPropsWithRef<'div'> {
    direction?: 'row' | 'column';
    /** Gap in pixels. Defaults to 12. */
    gap?: number;
    align?: 'start' | 'center' | 'end' | 'stretch' | 'baseline';
    justify?: 'start' | 'center' | 'end' | 'between';
    wrap?: boolean;
}
/** Flexbox with the spacing scale built in. */
export declare function Stack({ direction, gap, align, justify, wrap, className, style, ...rest }: StackProps): import("react").JSX.Element;
