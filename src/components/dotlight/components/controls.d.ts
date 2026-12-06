import { type ComponentPropsWithRef, type ReactNode } from 'react';
import type { ColorValue } from '../tokens';
export interface ButtonProps extends ComponentPropsWithRef<'button'> {
    /** `soft` is the quiet default; `solid` is the one primary action; `glow` is a coloured call to action. */
    variant?: 'soft' | 'ghost' | 'solid' | 'glow' | 'danger';
    size?: 'sm' | 'md' | 'lg';
    /** Tint for the `glow` variant. */
    color?: ColorValue;
    loading?: boolean;
    icon?: ReactNode;
    iconRight?: ReactNode;
}
export declare function Button({ variant, size, color, loading, icon, iconRight, disabled, className, style, children, type, ...rest }: ButtonProps): import("react").JSX.Element;
export interface IconButtonProps extends Omit<ButtonProps, 'icon' | 'iconRight' | 'children'> {
    icon: ReactNode;
    /** Required: an icon alone has no name. */
    'aria-label': string;
}
export declare function IconButton({ icon, className, variant, ...rest }: IconButtonProps): import("react").JSX.Element;
interface ToggleProps extends Omit<ComponentPropsWithRef<'input'>, 'type' | 'onChange' | 'size'> {
    checked: boolean;
    onChange: (checked: boolean) => void;
    label?: ReactNode;
    description?: ReactNode;
    color?: ColorValue;
}
export type SwitchProps = ToggleProps;
/** A toggle whose track lights up as a dot grid. */
export declare function Switch({ checked, onChange, label, description, color, className, style, disabled, ...rest }: SwitchProps): import("react").JSX.Element;
export type CheckboxProps = ToggleProps;
export declare function Checkbox({ checked, onChange, label, description, color, className, style, disabled, ...rest }: CheckboxProps): import("react").JSX.Element;
export interface SegmentOption<T extends string> {
    value: T;
    label: ReactNode;
    icon?: ReactNode;
}
export interface SegmentedControlProps<T extends string> {
    options: readonly SegmentOption<T>[];
    value: T;
    onChange: (value: T) => void;
    size?: 'sm' | 'md';
    className?: string;
    'aria-label'?: string;
}
/** A row of mutually exclusive options with a sliding indicator. Arrow keys move between them. */
export declare function SegmentedControl<T extends string>({ options, value, onChange, size, className, 'aria-label': ariaLabel, }: SegmentedControlProps<T>): import("react").JSX.Element;
export interface TextFieldProps extends Omit<ComponentPropsWithRef<'input'>, 'size'> {
    label?: ReactNode;
    hint?: ReactNode;
    icon?: ReactNode;
    /** Right-aligned extra, e.g. a Kbd or unit. */
    trailing?: ReactNode;
    mono?: boolean;
    invalid?: boolean;
    size?: 'sm' | 'md';
}
export declare function TextField({ label, hint, icon, trailing, mono, invalid, size, className, id, ...rest }: TextFieldProps): import("react").JSX.Element;
export {};
