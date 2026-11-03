import {
  extendedOperationsOf,
  immediateV2Result,
  V2OperationError,
  type ExtensionV2Host,
  type IndexedAudioFile,
  type V2HandlerContext,
  type V2ShelfPage,
} from "yard-core";

import {
  SOUND_SHELF_V2_ADD,
  SOUND_SHELF_V2_CLEAR,
  SOUND_SHELF_V2_ID,
  SOUND_SHELF_V2_LIST,
  SOUND_SHELF_V2_LIST_SHELF,
  SOUND_SHELF_V2_PLAY,
  SOUND_SHELF_V2_REMOVE,
  SOUND_SHELF_V2_UNSHELVE,
} from "./definition";

/**
 * Sound Shelf v2 command handlers (Yard Tools context, S2 #177).
 *
 * Every effect runs through the v2 shelf op (E1 #176): the store holds
 * Library index IDs, add validates against the index before writing
 * (an unindexed ID rejects the whole call and nothing is stored), and
 * every read repairs itself by pruning IDs that left the index. The
 * op persists before notifying and enforces `library:read` first, so
 * an unauthorized handler stays confined. No v1 imports, no direct
 * storage access, no favorites and no Collections.
 *
 * All four commands settle immediately: there is no destructive
 * filesystem effect to review, so no plan/grant/job machinery is
 * needed. add/remove read the selected sounds from the invocation;
 * clear/list are global.
 */

export type SoundShelfV2MutationResult = {
  added: number;
  removed: number;
  total: number;
};

export type SoundShelfV2ListResult = {
  ids: string[];
  repaired: string[];
  total: number;
};

function selectedIds(ctx: V2HandlerContext): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const file of ctx.files) {
    if (!seen.has(file.id)) {
      seen.add(file.id);
      ids.push(file.id);
    }
  }
  if (ids.length === 0) {
    throw new V2OperationError(
      "input-invalid",
      "No sounds are selected; select at least one sound and retry.",
    );
  }
  return ids;
}

export function runAddSelected(ctx: V2HandlerContext) {
  const { shelf } = extendedOperationsOf(ctx);
  const { added, total } = shelf.add(selectedIds(ctx));
  return immediateV2Result({ added, removed: 0, total });
}

export function runRemoveSelected(ctx: V2HandlerContext) {
  const { shelf } = extendedOperationsOf(ctx);
  const { removed, total } = shelf.remove(selectedIds(ctx));
  return immediateV2Result({ added: 0, removed, total });
}

export function runClear(ctx: V2HandlerContext) {
  const { shelf } = extendedOperationsOf(ctx);
  const { removed } = shelf.clear();
  return immediateV2Result({ added: 0, removed, total: 0 });
}

export function runList(ctx: V2HandlerContext) {
  const { shelf } = extendedOperationsOf(ctx);
  const { ids, repaired } = shelf.list();
  return immediateV2Result({ ids, repaired, total: ids.length });
}

function inputRecord(ctx: V2HandlerContext): Record<string, unknown> {
  return typeof ctx.invocation.input === "object" && ctx.invocation.input !== null
    ? (ctx.invocation.input as Record<string, unknown>)
    : {};
}

/** The shelf contract bounds labels at 200 and values at 300 characters. */
function shelfText(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(0, max - 3))}...`;
}

function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "--";
  const whole = Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function formatLabel(file: IndexedAudioFile): string {
  const format = file.format ? file.format.toUpperCase() : "Unknown";
  const rate = file.sampleRate ? `${Math.round(file.sampleRate / 100) / 10} kHz` : "--";
  return shelfText(`${format} / ${rate}`, 300);
}

/** Input for a row verb: one Library sound id, already validated by schema. */
function readFileId(ctx: V2HandlerContext): string {
  const raw = inputRecord(ctx);
  const fileId = typeof raw.fileId === "string" ? raw.fileId.trim() : "";
  if (!fileId) {
    throw new V2OperationError(
      "input-invalid",
      "No sound was provided; refresh the shelf and retry.",
    );
  }
  return fileId;
}

function liveFile(ctx: V2HandlerContext, fileId: string): IndexedAudioFile {
  const record = ctx.operations.library.getFile(fileId);
  if (!record) {
    throw new V2OperationError(
      "input-invalid",
      `Sound ${JSON.stringify(fileId)} is not in the Library index; refresh the shelf and retry.`,
    );
  }
  return record;
}

/**
 * The V8 sidebar Sound Shelf: the shelved files as rows. Each row carries
 * its real Library filename, duration and the play/unshelve verbs with
 * that command's input, so the renderer never guesses a schema. `total`
 * is the repaired shelf size, so the badge and "Show N more" agree even
 * when `limit` caps the returned page.
 *
 * `play` resolves the row to a live Library sound and returns the
 * audition target; playback itself is renderer-owned (`playback.preview`)
 * and the V8 shell routes that command to the transport instead of
 * running it headless. `unshelve` removes just that row; `clear` is the
 * destructive tail verb and confirms inline.
 */
export function runListShelf(ctx: V2HandlerContext) {
  const raw = inputRecord(ctx);
  const limit = Math.max(
    1,
    Math.min(
      100,
      typeof raw.limit === "number" ? Math.floor(raw.limit) : 100,
    ),
  );
  const { shelf } = extendedOperationsOf(ctx);
  const { ids } = shelf.list();
  // Only the visible page needs rows: resolve them in one batched read
  // after the slice, never one point lookup per stored id.
  const page = ids.slice(0, limit);
  const byId = new Map(
    ctx.operations.library.getFiles(page).map((file) => [file.id, file]),
  );
  const items = page.flatMap((fileId) => {
    const file = byId.get(fileId);
    if (!file) return [];
    return [
      {
        id: file.id,
        label: shelfText(file.filename, 200),
        value: formatDuration(file.duration),
        lines: [
          {
            id: "folder",
            label: "Folder",
            value: shelfText(file.directory ?? file.libraryRoot ?? "Library", 300),
          },
          { id: "format", label: "Format", value: formatLabel(file) },
        ],
        verbs: [
          {
            commandId: SOUND_SHELF_V2_PLAY,
            input: { fileId: file.id },
          },
          {
            commandId: SOUND_SHELF_V2_UNSHELVE,
            input: { fileId: file.id },
          },
        ],
      },
    ];
  });
  return immediateV2Result({ items, total: ids.length } satisfies V2ShelfPage);
}

/** Resolve one shelf row to the live Library sound the shell auditions. */
export function runPlay(ctx: V2HandlerContext) {
  const record = liveFile(ctx, readFileId(ctx));
  return immediateV2Result({ fileId: record.id, filename: record.filename });
}

/** Remove one row from the shelf; a stale row rejects instead of lying. */
export function runUnshelve(ctx: V2HandlerContext) {
  const fileId = readFileId(ctx);
  const { shelf } = extendedOperationsOf(ctx);
  const { removed, total } = shelf.remove([fileId]);
  if (removed === 0) {
    throw new V2OperationError(
      "input-invalid",
      `Sound ${JSON.stringify(fileId)} is no longer on the shelf; refresh and retry.`,
    );
  }
  return immediateV2Result({ added: 0, removed, total });
}

/** Register all Sound Shelf commands on a v2 host. */
export function registerSoundShelfV2Handlers(host: ExtensionV2Host): void {
  host.registerHandler(SOUND_SHELF_V2_ID, SOUND_SHELF_V2_ADD, runAddSelected);
  host.registerHandler(SOUND_SHELF_V2_ID, SOUND_SHELF_V2_REMOVE, runRemoveSelected);
  host.registerHandler(SOUND_SHELF_V2_ID, SOUND_SHELF_V2_CLEAR, runClear);
  host.registerHandler(SOUND_SHELF_V2_ID, SOUND_SHELF_V2_LIST, runList);
  host.registerHandler(SOUND_SHELF_V2_ID, SOUND_SHELF_V2_LIST_SHELF, runListShelf);
  host.registerHandler(SOUND_SHELF_V2_ID, SOUND_SHELF_V2_PLAY, runPlay);
  host.registerHandler(SOUND_SHELF_V2_ID, SOUND_SHELF_V2_UNSHELVE, runUnshelve);
}
