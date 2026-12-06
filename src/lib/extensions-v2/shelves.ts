"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  resolveV2Shelves,
  validateV2ShelfPage,
  v2ShelfPageCount,
  type ExtensionV2Catalog,
  type V2ExtensionJobSummary,
  type V2ResolvedShelf,
  type V2ShelfPage,
  type V2ShelfRowVerb,
} from "@yard-core";

import {
  invokeV2Command,
  type V2UiContext,
  type V2UiState,
} from "./contributions";
import { subscribeV2Events } from "./event-client";
import { fetchV2JobsByExtension } from "./job-client";

/**
 * Renderer adapters for shelf contributions (Application context).
 *
 * A shelf's rows are the immediate result of its list command, read
 * through the normal execute route: permissions, availability and every
 * verb are rechecked by the host. This module only resolves declared
 * shelf metadata from the catalog, invokes commands, validates pages,
 * and refreshes on the existing v2 events (`state-changed`,
 * `contributions-changed`, `job-transition`). Nothing here is a second
 * execution path.
 */

const SHELF_EVENT_TYPES = [
  "state-changed",
  "contributions-changed",
  "approvals-changed",
  "job-transition",
] as const;

export type V2ShelfLoad =
  | { ok: true; page: V2ShelfPage }
  | { ok: false; message: string };

export type V2ShelfVerbInvocation =
  | { ok: true; value: unknown }
  | { ok: false; message: string };

function enabledIn(state: V2UiState, extensionId: string): boolean {
  const enabled = state.enabled;
  if (typeof (enabled as ReadonlySet<string>).has === "function") {
    return (enabled as ReadonlySet<string>).has(extensionId);
  }
  return (enabled as readonly string[]).includes(extensionId);
}

function availabilityContext(context: V2UiContext) {
  return {
    fileIds: [...context.fileIds],
    ...(context.folderPath ? { folderPath: context.folderPath } : {}),
    ...(context.collectionId ? { collectionId: context.collectionId } : {}),
    ...(context.dropFileCount !== undefined
      ? { dropFileCount: context.dropFileCount }
      : {}),
    ...(context.input !== undefined ? { input: context.input } : {}),
  };
}

/** Resolve every available shelf for the current catalog and UI state. */
export function resolveV2ShelvesForUi(
  catalog: ExtensionV2Catalog | null | undefined,
  uiState: V2UiState,
  context: V2UiContext = { fileIds: [] },
): V2ResolvedShelf[] {
  if (!catalog) return [];
  return resolveV2Shelves(catalog.entries, availabilityContext(context), {
    isEnabled: (id) => enabledIn(uiState, id),
    capabilities: uiState.capabilities,
    grantedPermissions: (id) =>
      catalog.entries.find((entry) => entry.id === id)?.permissions ?? [],
  });
}

/** The first shelf an extension contributes, or null. */
export function resolveV2ShelfForExtension(
  catalog: ExtensionV2Catalog | null | undefined,
  uiState: V2UiState,
  extensionId: string,
  context: V2UiContext = { fileIds: [] },
): V2ResolvedShelf | null {
  return (
    resolveV2ShelvesForUi(catalog, uiState, context).find(
      (shelf) => shelf.extensionId === extensionId,
    ) ?? null
  );
}

function outcomeOf(body: unknown): {
  ok: boolean;
  value?: unknown;
  message?: string;
} {
  if (typeof body !== "object" || body === null) {
    return { ok: false, message: "The command returned no body." };
  }
  const record = body as {
    ok?: unknown;
    outcome?: { kind?: unknown; value?: unknown };
    error?: { message?: unknown };
  };
  if (record.ok !== true) {
    return {
      ok: false,
      message:
        typeof record.error?.message === "string"
          ? record.error.message
          : "The command failed.",
    };
  }
  if (record.outcome?.kind !== "immediate") {
    return {
      ok: false,
      message: "A shelf list command must return an immediate value.",
    };
  }
  return { ok: true, value: record.outcome.value };
}

/** Read one shelf page through the execute route and validate its shape. */
export async function fetchV2ShelfPage(
  shelf: V2ResolvedShelf,
): Promise<V2ShelfLoad> {
  const response = await invokeV2Command({
    extensionId: shelf.extensionId,
    commandId: shelf.commandId,
    commandInput: {},
  });
  if (!response.ok) return { ok: false, message: response.message };
  const outcome = outcomeOf(response.body);
  if (!outcome.ok) return { ok: false, message: outcome.message ?? "The shelf failed." };
  const invalid = validateV2ShelfPage(
    outcome.value,
    shelf.verbs.map((verb) => verb.commandId),
  );
  if (invalid) return { ok: false, message: `Invalid shelf page: ${invalid}` };
  return { ok: true, page: outcome.value as V2ShelfPage };
}

/**
 * Invoke one row verb. The row supplies the command input; the host
 * revalidates it against the command schema and rechecks permissions,
 * availability and ownership, exactly like any other invocation.
 */
export async function invokeV2ShelfVerb(
  shelf: V2ResolvedShelf,
  verb: V2ShelfRowVerb,
): Promise<V2ShelfVerbInvocation> {
  const declared = shelf.verbs.find((entry) => entry.commandId === verb.commandId);
  if (!declared) {
    return {
      ok: false,
      message: `Verb ${JSON.stringify(verb.commandId)} is not declared by this shelf.`,
    };
  }
  const response = await invokeV2Command({
    extensionId: shelf.extensionId,
    commandId: verb.commandId,
    ...(verb.input !== undefined ? { commandInput: verb.input } : {}),
  });
  if (!response.ok) return { ok: false, message: response.message };
  const outcome = outcomeOf(response.body);
  if (!outcome.ok) {
    return { ok: false, message: outcome.message ?? "The verb failed." };
  }
  return { ok: true, value: outcome.value };
}

/** Invoke the optional tail verb (Clear shelf, Remove all, Copy N). */
export async function invokeV2ShelfTail(
  shelf: V2ResolvedShelf,
): Promise<V2ShelfVerbInvocation> {
  if (!shelf.tail) return { ok: false, message: "This shelf has no tail verb." };
  return invokeV2ShelfVerb(shelf, { commandId: shelf.tail.commandId });
}

export type V2ExtensionJobsState = {
  summary: V2ExtensionJobSummary | null;
  running: boolean;
};

/**
 * Poll the per-extension job rollup for a shelf badge. `enabled` lets a
 * caller that already owns the jobs data (the sidebar) skip the poll.
 */
export function useV2ExtensionJobs(
  extensionId: string | null,
  options?: { enabled?: boolean; intervalMs?: number },
): V2ExtensionJobsState {
  const enabled = options?.enabled ?? true;
  const intervalMs = Math.max(1_000, options?.intervalMs ?? 5_000);
  const [summary, setSummary] = useState<V2ExtensionJobSummary | null>(null);

  useEffect(() => {
    if (!extensionId || !enabled) return;
    let cancelled = false;
    const read = async () => {
      const result = await fetchV2JobsByExtension();
      if (cancelled || !result.ok) return;
      setSummary(
        result.extensions.find((entry) => entry.extensionId === extensionId) ?? null,
      );
    };
    void read();
    const timer = setInterval(() => void read(), intervalMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [extensionId, enabled, intervalMs]);

  return {
    summary,
    running: summary !== null && summary.running + summary.queued > 0,
  };
}

export type V2ShelfController = {
  page: V2ShelfPage | null;
  count: number;
  loading: boolean;
  error: string | null;
  jobs: V2ExtensionJobsState;
  refresh: () => Promise<void>;
  invokeVerb: (verb: V2ShelfRowVerb) => Promise<V2ShelfVerbInvocation>;
  invokeTail: () => Promise<V2ShelfVerbInvocation>;
};

/**
 * One shelf's live state: initial read, event-driven refresh, verb
 * invocation, and a job badge. Event payloads are hints; every refresh
 * rereads the list command, so a dropped event only delays the update.
 */
export function useV2Shelf(
  shelf: V2ResolvedShelf | null,
  options?: {
    pollJobs?: boolean;
    jobIntervalMs?: number;
    onChanged?: () => void;
  },
): V2ShelfController {
  const [page, setPage] = useState<V2ShelfPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shelfRef = useRef(shelf);
  const key = shelf?.key ?? null;
  const onChanged = options?.onChanged;
  const pollJobs = options?.pollJobs ?? true;
  const jobIntervalMs = options?.jobIntervalMs;

  useEffect(() => {
    shelfRef.current = shelf;
  }, [shelf]);

  const refresh = useCallback(async () => {
    const current = shelfRef.current;
    if (!current) {
      setPage(null);
      setError(null);
      return;
    }
    setLoading(true);
    const result = await fetchV2ShelfPage(current);
    if (shelfRef.current?.key !== current.key) return;
    if (result.ok) {
      setPage(result.page);
      setError(null);
    } else {
      setError(result.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!key) return;
    void refresh();
  }, [key, refresh]);

  useEffect(() => {
    if (!key) return;
    return subscribeV2Events(
      (event) => {
        const current = shelfRef.current;
        if (!current) return;
        if (
          event.extensionId !== current.extensionId &&
          event.extensionId !== "*"
        ) {
          return;
        }
        void refresh();
      },
      { types: SHELF_EVENT_TYPES },
    );
  }, [key, refresh]);

  const jobs = useV2ExtensionJobs(shelf?.extensionId ?? null, {
    enabled: pollJobs,
    ...(jobIntervalMs !== undefined ? { intervalMs: jobIntervalMs } : {}),
  });

  const invokeVerb = useCallback(
    async (verb: V2ShelfRowVerb): Promise<V2ShelfVerbInvocation> => {
      const current = shelfRef.current;
      if (!current) return { ok: false, message: "This shelf is unavailable." };
      const result = await invokeV2ShelfVerb(current, verb);
      if (result.ok) {
        onChanged?.();
        await refresh();
      } else {
        setError(result.message);
      }
      return result;
    },
    [refresh, onChanged],
  );

  const invokeTail = useCallback(async (): Promise<V2ShelfVerbInvocation> => {
    const current = shelfRef.current;
    if (!current?.tail) {
      return { ok: false, message: "This shelf has no tail verb." };
    }
    const result = await invokeV2ShelfVerb(current, {
      commandId: current.tail.commandId,
    });
    if (result.ok) {
      onChanged?.();
      await refresh();
    } else {
      setError(result.message);
    }
    return result;
  }, [refresh, onChanged]);

  const activePage = key ? page : null;
  return {
    page: activePage,
    count: activePage ? v2ShelfPageCount(activePage) : 0,
    loading,
    error: key ? error : null,
    jobs,
    refresh,
    invokeVerb,
    invokeTail,
  };
}
