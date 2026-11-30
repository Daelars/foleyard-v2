"use client";

// PROTOTYPE ONLY — small shared primitives for the v3 shell. Plain elements,
// prototype-local CSS, no global component restyling.

import { useEffect, useId, useRef } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Sparkles,
  Tag,
  X,
  Bookmark,
  Heart,
  Folder,
  Archive,
  Minus,
} from "lucide-react";

import {
  OUTCOME_LABEL,
  REASON_LABEL,
  type Outcome,
  type Reason,
  type TagOrigin,
} from "../fixtures";

export function IconButton({
  label,
  size = "md",
  active,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  size?: "sm" | "md";
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={`fy-icon-btn${size === "sm" ? " fy-icon-btn--sm" : ""}${
        active ? " is-on" : ""
      }${className ? ` ${className}` : ""}`}
      {...rest}
    >
      {children}
    </button>
  );
}

const REASON_ICON: Record<Reason, ReactNode> = {
  new: <Sparkles aria-hidden />,
  untagged: <Tag aria-hidden />,
  suggested: <Sparkles aria-hidden />,
  duplicate: <Copy aria-hidden />,
  failed: <AlertTriangle aria-hidden />,
};

export function ReasonIcon({ reason }: { reason: Reason }) {
  return <span className="fy-reason-glyph">{REASON_ICON[reason]}</span>;
}

export function ReasonChip({
  reason,
  count,
  title,
}: {
  reason: Reason;
  count?: number;
  title?: string;
}) {
  return (
    <span
      className="fy-chip"
      data-reason={reason}
      title={title ?? REASON_LABEL[reason]}
    >
      <span className="fy-chip-icon" aria-hidden>
        {reason === "failed" ? <AlertTriangle /> : reason === "duplicate" ? <Copy /> : <span className="fy-chip-dot" />}
      </span>
      {REASON_LABEL[reason]}
      {count !== undefined && count > 0 ? (
        <b className="fy-chip-count">{count}</b>
      ) : null}
    </span>
  );
}

const OUTCOME_ICON: Record<Outcome, ReactNode> = {
  shelved: <Bookmark aria-hidden />,
  favorited: <Heart aria-hidden />,
  tagged: <Tag aria-hidden />,
  filed: <Folder aria-hidden />,
  kept: <Check aria-hidden />,
  dismissed: <X aria-hidden />,
};

export function OutcomeChip({
  outcome,
  detail,
}: {
  outcome: Outcome;
  detail?: string;
}) {
  return (
    <span className="fy-chip fy-chip--outcome" data-outcome={outcome}>
      <span className="fy-chip-icon" aria-hidden>
        {OUTCOME_ICON[outcome]}
      </span>
      {OUTCOME_LABEL[outcome]}
      {detail ? <span className="fy-chip-detail">{detail}</span> : null}
    </span>
  );
}

const ORIGIN_LABEL: Record<TagOrigin, string> = {
  manual: "manual",
  deterministic: "rules",
  semantic_ai: "ai",
};

export function OriginLabel({
  origin,
  confidence,
}: {
  origin: TagOrigin;
  confidence?: number;
}) {
  return (
    <span className="fy-origin" data-origin={origin}>
      {ORIGIN_LABEL[origin]}
      {origin === "semantic_ai" && confidence !== undefined
        ? ` ${confidence.toFixed(2)}`
        : ""}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="fy-kbd">{children}</kbd>;
}

// --- Menus -----------------------------------------------------------------

export function useDismiss(
  open: boolean,
  ref: React.RefObject<HTMLElement | null>,
  onClose: () => void,
) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, ref, onClose]);
}

export function Menu({
  open,
  onClose,
  label,
  align = "start",
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  align?: "start" | "end";
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useDismiss(open, ref, onClose);
  if (!open) return null;
  return (
    <div
      ref={ref}
      id={id}
      role="menu"
      aria-label={label}
      data-align={align}
      className={`fy-menu${className ? ` ${className}` : ""}`}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
          (ref.current?.parentElement?.querySelector("button") as HTMLButtonElement | null)?.focus();
        }
      }}
    >
      {children}
    </div>
  );
}

export function MenuItem({
  label,
  description,
  hint,
  icon,
  onSelect,
  disabled,
  tone,
}: {
  label: string;
  description?: string;
  hint?: string;
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  tone?: "danger";
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className="fy-menu-item"
      data-tone={tone}
      onClick={onSelect}
      disabled={disabled}
    >
      <span className="fy-menu-icon" aria-hidden>
        {icon ?? <Minus />}
      </span>
      <span className="fy-menu-text">
        <span className="fy-menu-label">{label}</span>
        {description ? (
          <span className="fy-menu-desc">{description}</span>
        ) : null}
      </span>
      {hint ? <Kbd>{hint}</Kbd> : null}
    </button>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="fy-menu-label-row">{children}</div>;
}

// --- Snooze presets --------------------------------------------------------

export const SNOOZE_PRESETS: ReadonlyArray<{
  key: string;
  label: string;
  seconds: number;
  clock: string;
}> = [
  { key: "1h", label: "In an hour", seconds: 3600, clock: "1h" },
  { key: "tomorrow", label: "Tomorrow", seconds: 86400, clock: "24h" },
  { key: "week", label: "Next week", seconds: 604800, clock: "7d" },
];

export function SnoozeMenu({
  open,
  onClose,
  onPick,
  align = "start",
  className,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (seconds: number, label: string) => void;
  align?: "start" | "end";
  className?: string;
}) {
  return (
    <Menu
      open={open}
      onClose={onClose}
      label="Snooze"
      align={align}
      className={className}
    >
      <MenuLabel>Wake this up later</MenuLabel>
      {SNOOZE_PRESETS.map((preset) => (
        <MenuItem
          key={preset.key}
          icon={<Clock />}
          label={preset.label}
          description={`Hidden until then · wake early anytime`}
          hint={preset.clock}
          onSelect={() => {
            onPick(preset.seconds, preset.label.toLowerCase());
            onClose();
          }}
        />
      ))}
      <div className="fy-menu-note">
        Snoozed rows wait in Later. A failed run always comes back.
      </div>
    </Menu>
  );
}

export { Archive, Bookmark, Check, Clock, Heart, Sparkles, Tag };
