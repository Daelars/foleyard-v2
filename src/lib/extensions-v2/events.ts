import { V2EventBus } from "@yard-core";

/**
 * Process-wide v2 event bus (Application context, R7).
 *
 * One bus per server process, shared by every settings/state/jobs
 * adapter and every plan route, so a request ending or a renderer
 * reload never strands subscriptions on a per-request instance. Only
 * the typed contracts in `@yard-core` cross it (`settings-changed`,
 * `state-changed`, `approvals-changed`, `job-transition`,
 * `contributions-changed`); high-frequency renderer state never does.
 * Emission always follows persistence (see `settings-state.ts`,
 * `policy.ts`, `jobs.ts`), so subscribers recover through rereads.
 * No v1 extension modules are imported here.
 */

let bus: V2EventBus | null = null;

/**
 * Process-wide bus; renderers subscribe and dispose on unmount/disable.
 *
 * Stored on `globalThis` for the same reason enablement, approvals and
 * the job manager are: Next compiles each route into its own bundle, so
 * module-level state can fork per route subtree. An SSE route that
 * subscribed to one copy while execute emitted on another would deliver
 * nothing. One realm means one bus.
 */
const BUS_KEY = "__foleyardV2EventBus" as const;

function isEventBus(value: unknown): value is V2EventBus {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { subscribe?: unknown }).subscribe === "function" &&
    typeof (value as { emit?: unknown }).emit === "function"
  );
}

export function getV2Events(): V2EventBus {
  const scope = globalThis as Record<string, unknown>;
  const existing = scope[BUS_KEY];
  if (isEventBus(existing)) return existing;
  if (!bus) bus = new V2EventBus();
  scope[BUS_KEY] = bus;
  return bus;
}
