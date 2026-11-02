import type { V2HandlerContext } from "yard-core";

/**
 * Finished-pack history for the Make Pack shelf.
 *
 * Make Pack keeps no record of finished packs today: the export result
 * lives only in the job snapshot, which handlers cannot read (job
 * operations expose progress and cancellation only) and which a shelf
 * page deliberately does not use (the running pip comes from
 * `jobs/summary`). A shelf whose rows were the job snapshot could never
 * show a finished pack, so this module keeps the last
 * `MAX_PACK_HISTORY` successful exports in the extension's own state
 * blob. It is real export data, not fixture state: entries are written
 * by the same handler that writes the files, using the existing
 * `operations.state` port (the settings table, no new migration).
 *
 * Forgetting an entry removes only the record. Files in the destination
 * are never deleted: the operations contract has no generic delete and
 * finished packs are user-owned output.
 */

export const PACK_HISTORY_STATE_KEY = "pack-history";
export const MAX_PACK_HISTORY = 20;

export type PackHistoryFormat = "folder" | "zip";

export type PackHistoryEntry = {
  id: string;
  packName: string;
  outputFormat: PackHistoryFormat;
  outputPath: string;
  copied: number;
  skipped: number;
  missing: number;
  failed: number;
  manifestIncluded: boolean;
  createdAt: string;
};

type StoredPackHistory = {
  version: 1;
  packs: PackHistoryEntry[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPackHistoryEntry(value: unknown): value is PackHistoryEntry {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.packName === "string" &&
    value.packName.length > 0 &&
    (value.outputFormat === "folder" || value.outputFormat === "zip") &&
    typeof value.outputPath === "string" &&
    typeof value.copied === "number" &&
    Number.isFinite(value.copied) &&
    typeof value.skipped === "number" &&
    typeof value.missing === "number" &&
    typeof value.failed === "number" &&
    typeof value.manifestIncluded === "boolean" &&
    typeof value.createdAt === "string" &&
    Number.isFinite(Date.parse(value.createdAt))
  );
}

/** Newest-first finished packs; corrupt rows are ignored, never rendered. */
export function readPackHistory(ctx: V2HandlerContext): PackHistoryEntry[] {
  const stored = ctx.operations.state.read(PACK_HISTORY_STATE_KEY);
  if (!isRecord(stored) || !Array.isArray(stored.packs)) return [];
  return stored.packs
    .filter(isPackHistoryEntry)
    .slice(0, MAX_PACK_HISTORY);
}

function writePackHistory(
  ctx: V2HandlerContext,
  packs: PackHistoryEntry[],
): void {
  const stored: StoredPackHistory = {
    version: 1,
    packs: packs.slice(0, MAX_PACK_HISTORY),
  };
  ctx.operations.state.write(PACK_HISTORY_STATE_KEY, stored);
}

function createPackId(now: Date): string {
  return `pack_${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export type NewPackHistoryEntry = Omit<PackHistoryEntry, "id" | "createdAt">;

/** Record one successful export at the head of the bounded history. */
export function recordPackHistory(
  ctx: V2HandlerContext,
  entry: NewPackHistoryEntry,
  now: Date = new Date(),
): PackHistoryEntry {
  const pack: PackHistoryEntry = {
    ...entry,
    id: createPackId(now),
    createdAt: now.toISOString(),
  };
  writePackHistory(ctx, [pack, ...readPackHistory(ctx)]);
  return pack;
}

/** Remove one finished pack from the shelf. Returns false when unknown. */
export function forgetPackHistory(
  ctx: V2HandlerContext,
  packId: string,
): boolean {
  const current = readPackHistory(ctx);
  const next = current.filter((pack) => pack.id !== packId);
  if (next.length === current.length) return false;
  writePackHistory(ctx, next);
  return true;
}

/**
 * Short right-slot age label ("just now", "12m", "2d", "3w"). Returns
 * null for an unparseable timestamp so the row simply omits its status.
 */
export function packAgeLabel(
  createdAt: string,
  now: Date = new Date(),
): string | null {
  const created = Date.parse(createdAt);
  if (!Number.isFinite(created)) return null;
  const elapsed = now.getTime() - created;
  if (elapsed < 0) return null;
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  if (days < 30) return `${Math.floor(days / 7)}w`;
  return `${Math.floor(days / 30)}mo`;
}
