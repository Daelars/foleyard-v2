import {
  extendedOperationsOf,
  immediateV2Result,
  V2_SHELF_MAX_ITEMS,
  V2OperationError,
  type ExtensionV2Host,
  type V2HandlerContext,
  type V2ShelfPage,
} from "yard-core";

import {
  SMART_COLLECTIONS_V2_DELETE_COLLECTION,
  SMART_COLLECTIONS_V2_ID,
  SMART_COLLECTIONS_V2_LIST_SHELF,
  SMART_COLLECTIONS_V2_MAX_NAME_LENGTH,
  SMART_COLLECTIONS_V2_SAVE_SEARCH,
} from "./definition";

/**
 * Smart Collections v2 command handlers (Yard Tools context, C3 #178).
 *
 * `save-search` serializes the query into the smart-collection filter
 * shape (`{"q": query}`, matching v1) and creates the Collection
 * through the v2 collections op (E1 #176). The op checks permissions
 * (`collections:write`) and filter shape; the application adapter
 * validates the query against the app-owned filter service and rejects
 * an invalid query with a reason, never a silent empty Collection.
 * Port errors that are not already typed surface as `input-invalid`.
 *
 * No v1 imports, no repository access, and no filter evaluation here:
 * the handler never guesses whether a query matches — it defers to the
 * app filter service through the port.
 */

export type SmartCollectionsV2SaveResult = {
  collectionId: string;
  name: string;
  query: string;
};

function readInput(ctx: V2HandlerContext): { name: string; query: string } {
  const raw =
    typeof ctx.invocation.input === "object" && ctx.invocation.input !== null
      ? (ctx.invocation.input as Record<string, unknown>)
      : {};
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const query = typeof raw.query === "string" ? raw.query.trim() : "";
  if (!name) {
    throw new V2OperationError("input-invalid", "Enter a name for the smart collection.");
  }
  if (name.length > SMART_COLLECTIONS_V2_MAX_NAME_LENGTH) {
    throw new V2OperationError(
      "input-invalid",
      `The collection name is ${name.length} characters; the limit is ${SMART_COLLECTIONS_V2_MAX_NAME_LENGTH}.`,
    );
  }
  if (!query) {
    throw new V2OperationError(
      "input-invalid",
      "Enter a search query to save; an empty query would match nothing silently.",
    );
  }
  return { name, query };
}

export function runSaveSearch(ctx: V2HandlerContext) {
  const { name, query } = readInput(ctx);
  const { collections } = extendedOperationsOf(ctx);
  // v1 filter shape: a JSON object with a `q` string. The app filter
  // service (through the port) is the single source of truth for query
  // validity; the handler never evaluates the query itself.
  const filter = JSON.stringify({ q: query });
  let collectionId: string;
  try {
    collectionId = collections.createSmart(name, filter).id;
  } catch (error) {
    if (error instanceof V2OperationError) throw error;
    throw new V2OperationError(
      "input-invalid",
      error instanceof Error ? error.message : String(error),
    );
  }
  return immediateV2Result({ collectionId, name, query } satisfies SmartCollectionsV2SaveResult);
}

function inputRecord(ctx: V2HandlerContext): Record<string, unknown> {
  return typeof ctx.invocation.input === "object" && ctx.invocation.input !== null
    ? (ctx.invocation.input as Record<string, unknown>)
    : {};
}

/**
 * Read the `{ q }` query from a stored smart-collection filter for
 * display only. Matching stays with the app filter service (the count
 * port), so this helper never decides whether a query matches.
 */
function filterQueryForDisplay(filter: string | null | undefined): string | null {
  if (!filter) return null;
  try {
    const parsed = JSON.parse(filter) as { q?: unknown };
    return typeof parsed.q === "string" && parsed.q.trim()
      ? parsed.q.trim()
      : null;
  } catch {
    return null;
  }
}

export type SmartCollectionsV2DeleteResult = {
  collectionId: string;
  deleted: boolean;
};

/**
 * The Smart Collections shelf: saved smart Collections as rows with
 * their real matching-file count (resolved by the app filter service
 * through the batched `collections.countSmartMany` port) and the saved
 * `{ q }` criteria as the expandable detail line. Delete maps to
 * `delete-collection`; the row carries that command's input so the
 * renderer never guesses a schema. `total` is the full smart-collection
 * count, so the badge and "Show N more" agree even when `limit` caps the
 * page.
 */
export function runListShelf(ctx: V2HandlerContext) {
  const raw = inputRecord(ctx);
  const limit = Math.max(
    1,
    Math.min(
      V2_SHELF_MAX_ITEMS,
      typeof raw.limit === "number" ? Math.floor(raw.limit) : V2_SHELF_MAX_ITEMS,
    ),
  );
  const { collections } = extendedOperationsOf(ctx);
  const smart = collections
    .list()
    .filter((collection) => collection.isSmart)
    .sort((a, b) => a.name.localeCompare(b.name));
  const page = smart.slice(0, limit);
  // One batched count for the whole page: the app resolves every saved
  // query behind the port, sharing a count between identical criteria,
  // instead of one round-trip per Collection on every shelf mount.
  const counts = collections.countSmartMany(page.map((collection) => collection.id));
  const items = page.map((collection) => {
    const query = filterQueryForDisplay(collection.filter);
    const batched = counts.get(collection.id);
    const count = (batched === undefined ? collections.countSmart(collection.id) : batched) ?? 0;
    return {
      id: collection.id,
      label: collection.name,
      status: {
        tone: count > 0 ? ("info" as const) : ("muted" as const),
        label: `${count} ${count === 1 ? "file" : "files"}`,
      },
      lines: [
        {
          id: "criteria",
          label: "Name contains",
          value: query ?? "(no saved query)",
        },
      ],
      verbs: [
        {
          commandId: SMART_COLLECTIONS_V2_DELETE_COLLECTION,
          input: { collectionId: collection.id, confirm: true },
        },
      ],
    };
  });
  return immediateV2Result({ items, total: smart.length } satisfies V2ShelfPage);
}

/**
 * Delete one saved smart Collection. Only smart Collections are in
 * scope: the command never deletes a regular Collection or a sound.
 * `confirm` is required because the command is destructive; the shelf
 * asks inline before sending its row input.
 */
export function runDeleteCollection(ctx: V2HandlerContext) {
  const raw = inputRecord(ctx);
  const collectionId =
    typeof raw.collectionId === "string" ? raw.collectionId.trim() : "";
  if (!collectionId) {
    throw new V2OperationError("input-invalid", "No collection was provided; refresh the shelf and retry.");
  }
  if (raw.confirm !== true) {
    throw new V2OperationError(
      "input-invalid",
      "Deleting a smart collection needs explicit confirmation.",
    );
  }
  const { collections } = extendedOperationsOf(ctx);
  const collection = collections.get(collectionId);
  if (!collection) {
    throw new V2OperationError(
      "input-invalid",
      `Collection ${JSON.stringify(collectionId)} does not exist; refresh the shelf and retry.`,
    );
  }
  if (!collection.isSmart) {
    throw new V2OperationError(
      "input-invalid",
      `Collection ${JSON.stringify(collection.name)} is not a smart collection; this shelf only deletes saved searches.`,
    );
  }
  collections.deleteCollection(collectionId);
  return immediateV2Result({
    collectionId,
    deleted: true,
  } satisfies SmartCollectionsV2DeleteResult);
}

/** Register the Smart Collections commands on a v2 host. */
export function registerSmartCollectionsV2Handlers(host: ExtensionV2Host): void {
  host.registerHandler(SMART_COLLECTIONS_V2_ID, SMART_COLLECTIONS_V2_SAVE_SEARCH, runSaveSearch);
  host.registerHandler(SMART_COLLECTIONS_V2_ID, SMART_COLLECTIONS_V2_LIST_SHELF, runListShelf);
  host.registerHandler(
    SMART_COLLECTIONS_V2_ID,
    SMART_COLLECTIONS_V2_DELETE_COLLECTION,
    runDeleteCollection,
  );
}
