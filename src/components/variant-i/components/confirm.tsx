"use client";

import { useEffect, useRef } from "react";
import { Check, X } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Inline confirm (V8). Pressing a verb swaps its trigger for the verb, a ✓
 * and a ✗ on the same line: nothing opens and nothing moves. The ✓ takes
 * focus; Escape or ✗ steps back.
 */
export function ConfirmInline({
  verb,
  destructive = true,
  onConfirm,
  onCancel,
}: {
  verb: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const yes = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    yes.current?.focus();
  }, []);

  const act =
    "grid size-6 place-items-center rounded text-[var(--fy-text-3)] outline-none transition-colors hover:bg-white/[0.09] hover:text-[var(--fy-text-1)] focus-visible:ring-2 focus-visible:ring-[var(--fy-focus)] [&_svg]:size-[13px] [&_svg]:stroke-[1.7]";

  return (
    <span
      role="group"
      aria-label={verb}
      className="inline-flex shrink-0 items-center gap-px motion-safe:[animation:vi-fade_0.12s_ease-out]"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <span
        className={cn(
          "mr-1.5 text-xs",
          destructive ? "text-[var(--fy-danger)]" : "text-[var(--fy-text-2)]",
        )}
      >
        {verb}
      </span>
      <button
        ref={yes}
        type="button"
        aria-label={`Confirm ${verb.toLowerCase()}`}
        onClick={onConfirm}
        className={cn(
          act,
          destructive &&
            "text-[var(--fy-danger)] hover:bg-[color-mix(in_oklab,var(--fy-danger)_14%,transparent)] hover:text-[var(--fy-danger)]",
        )}
      >
        <Check aria-hidden />
      </button>
      <button type="button" aria-label="Cancel" onClick={onCancel} className={act}>
        <X aria-hidden />
      </button>
    </span>
  );
}
