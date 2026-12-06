import { type ComponentPropsWithRef, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import type { ColorValue } from '../tokens';
export interface BadgeProps extends ComponentPropsWithRef<'span'> {
    color?: ColorValue;
    variant?: 'soft' | 'outline';
    /** Lead with a glowing status dot. */
    dot?: boolean;
    /** Pulse the dot, for live states. */
    pulse?: boolean;
}
export declare function Badge({ color, variant, dot, pulse, className, style, children, ...rest }: BadgeProps): import("react").JSX.Element;
export interface LegendProps extends ComponentPropsWithRef<'ul'> {
    /** Defaults to 3. Collapses to 2 on narrow screens. */
    columns?: 1 | 2 | 3 | 4;
}
export declare function Legend({ columns, className, style, ...rest }: LegendProps): import("react").JSX.Element;
export interface LegendItemProps {
    /** Spotlight id. Hovering lights this item and every other part that uses the same id. */
    id?: string;
    icon?: ReactNode;
    color?: ColorValue;
    label: ReactNode;
    value?: ReactNode;
    className?: string;
}
export declare function LegendItem({ id, icon, color, label, value, className }: LegendItemProps): import("react").JSX.Element;
export declare function List({ className, ...rest }: ComponentPropsWithRef<'ul'>): import("react").JSX.Element;
export interface ListItemProps {
    id?: string;
    icon?: ReactNode;
    color?: ColorValue;
    label: ReactNode;
    description?: ReactNode;
    /** Right-aligned value or control. */
    trailing?: ReactNode;
    onClick?: () => void;
    className?: string;
}
/** A row with an icon, a label, an optional description and a trailing slot. Joins the spotlight when given an id. */
export declare function ListItem({ id, icon, color, label, description, trailing, onClick, className }: ListItemProps): import("react").JSX.Element;
export interface NoticeProps {
    icon?: ReactNode;
    color?: ColorValue;
    /** Usually a Button. */
    action?: ReactNode;
    children: ReactNode;
    /** Change this when the message changes to replay the entrance. */
    messageKey?: string | number;
    className?: string;
}
/** A one-line suggestion with an action, like a card footer offering a cleanup. */
export declare function Notice({ icon, color, action, children, messageKey, className }: NoticeProps): import("react").JSX.Element;
export interface TooltipProps {
    content: ReactNode;
    side?: 'top' | 'bottom';
    /** A single focusable element. It gets `aria-describedby` pointing at the tooltip. */
    children: ReactElement<{
        'aria-describedby'?: string;
    }>;
    className?: string;
    style?: CSSProperties;
}
/** Shows on hover and keyboard focus. Positioned with CSS, so keep it out of clipped containers. */
export declare function Tooltip({ content, side, children, className, style }: TooltipProps): import("react").JSX.Element;
