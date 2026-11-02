/**
 * V8 redesign rollout flags (Application context).
 * Feature status: experimental. Contract: internal.
 *
 * Build-time and per deployment: `NEXT_PUBLIC_*` values are inlined by
 * Next, so the server render and the client render read the same constant
 * (no hydration flip) and a build either ships the surface or it does not.
 * Unset means off. Tests read the same function, so both branches can be
 * exercised by setting the variable.
 */

/** The V8 column that replaces the icon rail (V8 pieces 7 and 8). */
export const V8_SIDEBAR_FLAG = "NEXT_PUBLIC_FOLEYARD_V8_SIDEBAR";

export function isV8SidebarEnabled(): boolean {
  return (
    typeof process !== "undefined" &&
    process.env.NEXT_PUBLIC_FOLEYARD_V8_SIDEBAR === "1"
  );
}
