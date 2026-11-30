"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`: v8's "confirm inline", kept as a
// shared primitive so the column, the table, the dossier and Settings all
// confirm the same way. Press a verb and the row's own tail becomes the verb,
// a ✓ and a ✗. Nothing opens, nothing moves, Esc or ✗ steps back.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, IconButton } from "@/components/dotlight";

export function useConfirm() {
  const [pending, setPending] = useState<string | null>(null);
  return {
    pending,
    ask: (id: string) => setPending(id),
    cancel: () => setPending(null),
  };
}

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

  return (
    <span
      className="v8d-confirm"
      data-tone={destructive ? "danger" : "default"}
      role="group"
      aria-label={verb}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <span className="v8d-confirm__verb">{verb}</span>
      <IconButton
        ref={yes}
        type="button"
        size="sm"
        variant={destructive ? "danger" : "soft"}
        aria-label={`Confirm ${verb.toLowerCase()}`}
        icon={<Icon name="check" />}
        onClick={onConfirm}
      />
      <IconButton
        type="button"
        size="sm"
        variant="ghost"
        aria-label="Cancel"
        icon={<Icon name="x" />}
        onClick={onCancel}
      />
    </span>
  );
}

/** A 40px row whose tail is either its quiet action or the inline confirm. */
export function ConfirmRow({
  icon,
  label,
  meta,
  verb,
  destructive,
  actionIcon,
  asking,
  onAsk,
  onCancel,
  onConfirm,
}: {
  icon?: ReactNode;
  label: string;
  meta?: string;
  verb: string;
  destructive: boolean;
  actionIcon: ReactNode;
  asking: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <li className="v8d-crow" data-asking={asking}>
      {icon ? <span className="v8d-crow__icon">{icon}</span> : null}
      <span className="v8d-crow__text">
        <span className="v8d-crow__name">{label}</span>
        {meta ? <span className="v8d-crow__meta">{meta}</span> : null}
      </span>
      {asking ? (
        <ConfirmInline
          verb={verb}
          destructive={destructive}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      ) : (
        <span className="v8d-crow__act">
          <IconButton
            type="button"
            size="sm"
            variant="ghost"
            aria-label={`${verb} ${label}`}
            data-tip={verb}
            icon={actionIcon}
            onClick={onAsk}
          />
        </span>
      )}
    </li>
  );
}
