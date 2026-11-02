"use client";

// V8 menu surface for row, folder and bulk-bar menus: 224px panel, 30px
// items, icon at the leading edge, danger tone, hairline separators, and the
// inline-confirm slot. The caller positions it.
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

import "./menu.css";

export function V8Menu({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div role="menu" aria-label={label} className={cn("v8m", className)}>
      {children}
    </div>
  );
}

export function V8MenuItem({
  icon,
  checked = false,
  danger = false,
  meta,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: ReactNode;
  checked?: boolean;
  danger?: boolean;
  /** Trailing mono detail, e.g. a file count. */
  meta?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      data-tone={danger ? "danger" : undefined}
      aria-disabled={props.disabled || undefined}
      className="v8m-item"
      {...props}
    >
      {icon ? (
        <span className="v8m-icon" aria-hidden>
          {icon}
        </span>
      ) : null}
      <span className="v8m-label">{children}</span>
      {meta ? <span className="v8m-meta">{meta}</span> : null}
      {checked ? <Check aria-hidden className="v8m-check" /> : null}
    </button>
  );
}

export function V8MenuSeparator() {
  return <span className="v8m-sep" role="separator" />;
}

/** The slot a destructive item swaps into while it confirms inline. */
export function V8MenuConfirm({ children }: { children: ReactNode }) {
  return <div className="v8m-confirm">{children}</div>;
}
