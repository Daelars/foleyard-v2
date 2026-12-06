"use client";

import type { HTMLAttributes, ReactNode } from "react";

/**
 * Variant I library host. Mount once at the route root:
 *
 *   <VariantIProvider className="h-full">…</VariantIProvider>
 *
 * The provider renders the `[data-variant-i]` scope marker (which activates
 * the tokens in styles.css) and the shared keyframe stylesheet. The
 * `data-variant-i` marker and the keyframes are global once mounted, so
 * fixed-position library portals rendered anywhere under the route keep the
 * same tokens and animation names.
 *
 * The V8 shell's background is a flat `#09090b`; the provider adds no
 * ambience of its own so the real app matches the prototype pixel for pixel.
 *
 * Import the library stylesheet once from the route layout:
 *   import "src/components/variant-i/styles.css";
 */
const KEYFRAME_CSS = `
@keyframes vi-menu-in { from { opacity: 0; transform: translateY(-4px) scale(0.99); } to { opacity: 1; transform: translateY(0) scale(1); } }
@keyframes vi-shimmer { from { transform: translateX(-100%); } to { transform: translateX(220%); } }
@keyframes vi-pop { 0% { transform: scale(0.5); } 60% { transform: scale(1.12); } 100% { transform: scale(1); } }
@keyframes vi-draw { from { stroke-dashoffset: 12; } to { stroke-dashoffset: 0; } }
@keyframes vi-fade { from { opacity: 0; } to { opacity: 1; } }
`;

export function VariantIProvider({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
}) {
  return (
    <div data-variant-i className={className} {...props}>
      <style>{KEYFRAME_CSS}</style>
      {children}
    </div>
  );
}

/** Mount the library keyframes standalone (e.g. inside an existing root). */
export function VariantIKeyframes() {
  return <style>{KEYFRAME_CSS}</style>;
}