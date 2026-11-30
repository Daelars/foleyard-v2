"use client";

// V8 flow modal shell: the prototype's `.v8-scrim` + `.v8-modal`, shared by
// the Make Pack and Drop Rules dialogs. Same head/body/foot structure, same
// close affordance (a 24px `t3-act` that takes focus on mount) and the same
// Escape / scrim-click dismissal the app's dialogs had.
import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export const V8_TITLE_ID = "v8-flow-title";

export function V8FlowModal({
  title,
  titleId = V8_TITLE_ID,
  onClose,
  children,
  footer,
}: {
  title: string;
  titleId?: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  // The parent's close callback is usually an inline arrow: keep the latest
  // one in a ref so mounting only ever focuses the close button once.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div
      className="v8f-scrim"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="v8f-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="v8f-head">
          <h2 id={titleId}>{title}</h2>
          <button
            ref={closeRef}
            type="button"
            className="v8f-act"
            aria-label="Close"
            onClick={onClose}
          >
            <X aria-hidden />
          </button>
        </header>
        <div className="vi-scroll v8f-body">{children}</div>
        <footer className="v8f-foot">{footer}</footer>
      </div>
    </div>
  );
}
