"use client";

// V8 settings parts: the real tab grammar (title and line, icon-headed
// sections, hairline rows) and the few controls the tabs share, styled by
// settings.css.
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { Loader2, Trash2, type LucideIcon } from "lucide-react";

import { ConfirmInline } from "@/components/variant-i";

import { cn } from "@/lib/utils";

/** Each tab opens with its title and one line. */
export function TabHead({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="v8s-tabhead">
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

/** A section: icon-and-label head, meta at the right, then its body. */
export function Block({
  icon: Icon,
  title,
  meta,
  spin = false,
  children,
}: {
  icon: LucideIcon;
  title: string;
  meta?: ReactNode;
  spin?: boolean;
  children?: ReactNode;
}) {
  return (
    <section className="v8s-block">
      <header className="v8s-block-head">
        <h4>
          <Icon aria-hidden className={cn(spin && "v8s-spin")} />
          {title}
        </h4>
        {meta}
      </header>
      {children}
    </section>
  );
}

export function Chip({ children }: { children: ReactNode }) {
  return <span className="v8s-chip mono">{children}</span>;
}

export function SettingsButton({
  tone = "default",
  loading = false,
  disabled,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: "default" | "primary" | "ghost";
  loading?: boolean;
}) {
  return (
    <button
      type="button"
      data-tone={tone}
      disabled={loading || disabled}
      aria-busy={loading || undefined}
      className={cn("v8s-btn", className)}
      {...props}
    >
      {loading ? <Loader2 aria-hidden className="v8s-spin" /> : null}
      {children}
    </button>
  );
}

export const SettingsInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function SettingsInput({ className, ...props }, ref) {
    return <input ref={ref} className={cn("v8s-input", className)} {...props} />;
  },
);

export function SettingsSwitch({
  checked,
  onCheckedChange,
  label,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      className="v8s-switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
    >
      <i aria-hidden />
    </button>
  );
}

/** A trailing destructive icon that turns into the inline confirm. */
export function RemoveAction({
  label,
  verb,
  asking,
  onAsk,
  onCancel,
  onConfirm,
}: {
  label: string;
  verb: string;
  asking: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return asking ? (
    <ConfirmInline verb={verb} onCancel={onCancel} onConfirm={onConfirm} />
  ) : (
    <button
      type="button"
      className="v8s-act"
      data-tone="danger"
      aria-label={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onAsk}
    >
      <Trash2 aria-hidden />
    </button>
  );
}
