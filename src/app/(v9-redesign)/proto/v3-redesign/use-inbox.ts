"use client";

// PROTOTYPE ONLY — in-session state for `/p/foleyard/v3-redesign`.
//
// One reducer-shaped hook owns the attention queue: decisions, simulated
// runs, the undo stack and the toast. Nothing persists and nothing touches
// `@yard-core`; every action mutates local state only.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  ASSETS,
  HISTORY,
  INITIAL_LATER,
  INITIAL_NEEDS,
  INITIAL_SETTLED,
  OUTCOME_LABEL,
  RUN_SEEDS,
  assetById,
  appendAssets,
  formatClock,
  replaceAssets,
  replaceCollections,
  type Asset,
  type AssetTag,
  type HistoryEntry,
  type Outcome,
  type Reason,
  type RunSeed,
} from "./fixtures";
import {
  ensureTag,
  fetchCollections,
  fetchExtensionSettings,
  fetchJobs,
  fetchLibraryPage,
  fetchLibraryScope,
  fetchRoots,
  fetchRuntime,
  fetchScan,
  fetchShelves,
  fetchTags,
  fillPeaks,
  removeLibraryRoot,
  saveLibraryRoot,
  setFavorite,
  setFileTag,
  startLibraryScan,
  type ApiCollection,
  type ApiTag,
  type LiveJob,
  type RuntimeExtension,
  type ScanSnapshot,
  type ShelfPage,
} from "../v9-1-settings/live-library";

export type DecisionState = "needs" | "later" | "settled" | "resolved";

export type Decision = {
  state: DecisionState;
  reasons: Reason[];
  /** Clock second at which this item last came back to the user. */
  returnedAt: number;
  snoozeUntil?: number;
  settledAt?: number;
  outcome?: Outcome;
  detail?: string;
  runId?: string;
};

export type AssetMods = {
  favorite?: boolean;
  onShelf?: boolean;
  addedTags?: AssetTag[];
  collection?: string;
};

export type InboxRow = {
  key: string;
  kind: "asset" | "run";
  asset?: Asset;
  run?: RunSeed;
  decision: Decision;
  /** Effective tags: fixture tags plus anything attached this session. */
  tags: AssetTag[];
  suggestions: string[];
};

export type RunViewState = "running" | "finished" | "failed" | "cancelled";

export type RunView = {
  seed: RunSeed;
  state: RunViewState;
  progress: number;
  elapsed: number;
  attempt: number;
};

export type Toast = {
  id: number;
  text: string;
  undoable: boolean;
  outcome?: Outcome;
};

export type Announcement = { text: string; seq: number };

type UndoPatch = {
  decisions: Array<[string, Decision | undefined]>;
  mods: Array<[string, AssetMods | undefined]>;
  focusKey: string | null;
  dossierOpen: boolean;
};

export type UndoEntry = UndoPatch & {
  id: number;
  label: string;
};

type PendingSettle = UndoPatch & {
  id: number;
  key: string;
  outcome: Outcome;
  detail?: string;
  nextKey: string | null;
  toastText: string;
  announcement: string;
  modsPatch?: { assetId: string; patch: AssetMods };
  remaining: number;
};

export type SettleMenuOutcome = Outcome;

const FIRST_NEEDS = (() => {
  const key = [...INITIAL_NEEDS].sort((a, b) => b.returnedAt - a.returnedAt)[0];
  return key?.assetId ?? null;
})();

function initialDecisions(): Record<string, Decision> {
  const out: Record<string, Decision> = {};
  for (const seed of INITIAL_NEEDS) {
    out[seed.assetId] = {
      state: "needs",
      reasons: seed.reasons,
      returnedAt: seed.returnedAt,
    };
  }
  for (const seed of INITIAL_LATER) {
    out[seed.assetId] = {
      state: "later",
      reasons: seed.reasons,
      returnedAt: seed.returnedAt,
      snoozeUntil: seed.snoozeUntil,
    };
  }
  for (const seed of INITIAL_SETTLED) {
    out[seed.assetId] = {
      state: "settled",
      reasons: seed.reasons,
      returnedAt: seed.returnedAt,
      outcome: seed.outcome,
      settledAt: seed.settledAt,
      detail: seed.detail,
    };
  }
  return out;
}

function initialRunAttempts(): Record<string, { startedAt: number; attempt: number; cancelled: boolean }> {
  const out: Record<string, { startedAt: number; attempt: number; cancelled: boolean }> = {};
  for (const seed of RUN_SEEDS) {
    out[seed.id] = { startedAt: seed.startedAt, attempt: 1, cancelled: false };
  }
  return out;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function sortNeeds(rows: InboxRow[]): InboxRow[] {
  return [...rows].sort((a, b) => b.decision.returnedAt - a.decision.returnedAt);
}

function sortLater(rows: InboxRow[]): InboxRow[] {
  return [...rows].sort(
    (a, b) => (a.decision.snoozeUntil ?? 0) - (b.decision.snoozeUntil ?? 0),
  );
}

function sortSettled(rows: InboxRow[]): InboxRow[] {
  return [...rows].sort(
    (a, b) => (b.decision.settledAt ?? 0) - (a.decision.settledAt ?? 0),
  );
}

/** Effective tag list for an asset, merging this session's attachments. */
export function tagsFor(asset: Asset, mods: AssetMods | undefined): AssetTag[] {
  return mods?.addedTags?.length
    ? [...asset.tags, ...mods.addedTags]
    : asset.tags;
}

export function isFavorite(asset: Asset, mods: AssetMods | undefined): boolean {
  return mods?.favorite ?? asset.favorite;
}

export function isOnShelf(asset: Asset, mods: AssetMods | undefined): boolean {
  return mods?.onShelf ?? asset.onShelf;
}

export function useInbox() {
  // The fixture run clock is gone. It only animated invented run progress,
  // and it re-rendered the shell (and every row) once a second forever.
  const [clock] = useState(0);  const clockRef = useRef(0);
  const [decisions, setDecisions] = useState<Record<string, Decision>>(initialDecisions);
  const [mods, setMods] = useState<Record<string, AssetMods>>({});
  const [runAttempts, setRunAttempts] = useState(initialRunAttempts);
  const [focusKey, setFocusKey] = useState<string | null>(FIRST_NEEDS);
  const focusKeyRef = useRef<string | null>(FIRST_NEEDS);
  focusKeyRef.current = focusKey;
  const [dossierOpen, setDossierOpen] = useState(true);
  const [toast, setToast] = useState<Toast | null>(null);
  const [announcement, setAnnouncement] = useState<Announcement>({
    text: "",
    seq: 0,
  });
  const [undoStackState, setUndoStackState] = useState<UndoEntry[]>([]);
  const undoRef = useRef<UndoEntry[]>([]);

  // --- Live library -------------------------------------------------------
  // The prototype's fixture rows are swapped for the real index on mount.
  // The array identity stays stable, and `liveVersion` is the re-render
  // signal that lets every memo on the surface see the new contents.
  const [liveVersion, setLiveVersion] = useState(0);
  const [liveCollections, setLiveCollections] = useState<ApiCollection[]>([]);
  const [liveTags, setLiveTags] = useState<ApiTag[]>([]);
  const [liveTotal, setLiveTotal] = useState(0);
  const [liveRoots, setLiveRoots] = useState<string[]>([]);
  const [liveScanning, setLiveScanning] = useState(false);
  const [liveScan, setLiveScan] = useState<ScanSnapshot>({
    running: false,
    phase: "idle",
    discovered: 0,
    indexed: 0,
    metadata: 0,
    added: 0,
    removed: 0,
  });
  const [liveVersionName, setLiveVersionName] = useState("");
  const [liveExtensions, setLiveExtensions] = useState<RuntimeExtension[]>([]);
  const [liveExtensionSettings, setLiveExtensionSettings] = useState<
    Record<string, Record<string, boolean | string | number>>
  >({});
  const [liveJobs, setLiveJobs] = useState<LiveJob[]>([]);
  const [liveShelves, setLiveShelves] = useState<Record<string, ShelfPage>>({});
  const liveTagsRef = useRef<ApiTag[]>([]);
  liveTagsRef.current = liveTags;

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    (async () => {
      const [page, collections, tags, roots, scan, runtime, jobs] = await Promise.all([
        fetchLibraryPage(500, controller.signal),
        fetchCollections(controller.signal),
        fetchTags(controller.signal),
        fetchRoots(controller.signal),
        fetchScan(controller.signal),
        fetchRuntime(controller.signal),
        fetchJobs(controller.signal),
      ]);
      if (cancelled) return;
      replaceAssets(page.assets);
      replaceCollections(
        collections
          .filter((collection) => !collection.isSmart)
          .map((collection) => ({ id: collection.id, name: collection.name })),
      );
      setLiveCollections(collections);
      setLiveTags(tags);
      setLiveTotal(page.total);
      setLiveRoots(roots);
      setLiveScanning(scan.running);
      setLiveScan(scan);
      setLiveVersionName(runtime.version);
      setLiveExtensions(runtime.extensions);
      setLiveJobs(jobs);
      setLiveVersion((version) => version + 1);
      void fetchShelves(runtime.extensions, controller.signal).then((shelves) => {
        if (cancelled) return;
        setLiveShelves(shelves);
        setLiveVersion((version) => version + 1);
      });
      void Promise.all(
        runtime.extensions.map(
          async (extension) =>
            [
              extension.id,
              await fetchExtensionSettings(extension.id, controller.signal),
            ] as const,
        ),
      ).then((entries) => {
        if (cancelled) return;
        setLiveExtensionSettings(Object.fromEntries(entries));
        setLiveVersion((version) => version + 1);
      });
      scopeState.current = {
        scope: "all",
        query: "",
        offset: page.assets.length,
        total: page.total,
        loading: false,
      };
      peaksControllerRef.current = controller;
      await fillPeaks(page.assets, controller.signal, 120);
      if (!cancelled && !controller.signal.aborted) {
        setLiveVersion((version) => version + 1);
      }
    })().catch(() => {
      // An unread library keeps the prototype's rows rather than a blank app.
    });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  // Poll only while a job is live; an idle library must not tick.
  useEffect(() => {
    if (!liveJobs.some((job) => job.state === "running" || job.state === "queued")) {
      return;
    }
    const timer = window.setInterval(async () => {
      setLiveJobs(await fetchJobs());
    }, 2000);
    return () => window.clearInterval(timer);
  }, [liveJobs]);

  const scopeSeqRef = useRef(0);
  const peaksControllerRef = useRef<AbortController | null>(null);
  const scopeState = useRef({
    scope: "all",
    query: "",
    offset: 0,
    total: 0,
    loading: false,
  });

  /** Re-read one scope on the server: all, favourites, a collection, search. */
  const loadScope = useCallback(async (scope: string, query: string) => {
    const seq = scopeSeqRef.current + 1;
    scopeSeqRef.current = seq;
    peaksControllerRef.current?.abort();
    const peaksController = new AbortController();
    peaksControllerRef.current = peaksController;
    try {
      const page = await fetchLibraryScope({ scope, query });
      if (seq !== scopeSeqRef.current) return;
      replaceAssets(page.assets);
      scopeState.current = {
        scope,
        query,
        offset: page.assets.length,
        total: page.total,
        loading: false,
      };
      setLiveTotal(page.total);
      setLiveVersion((version) => version + 1);
      await fillPeaks(page.assets, peaksController.signal, 120);
      if (seq === scopeSeqRef.current && !peaksController.signal.aborted) {
        setLiveVersion((version) => version + 1);
      }
    } catch {
      // Keep the last good scope rather than blanking the table.
    }
  }, []);

  /** The next page of the scope currently on screen. */
  const loadMore = useCallback(async () => {
    const current = scopeState.current;
    if (current.loading || current.offset >= current.total) return;
    current.loading = true;
    try {
      const page = await fetchLibraryScope({
        scope: current.scope,
        query: current.query,
        offset: current.offset,
      });
      appendAssets(page.assets);
      current.offset += page.assets.length;
      current.total = page.total;
      setLiveVersion((version) => version + 1);
      const peaksController = new AbortController();
      peaksControllerRef.current = peaksController;
      void fillPeaks(page.assets, peaksController.signal, 120).then(() => {
        if (!peaksController.signal.aborted) {
          setLiveVersion((version) => version + 1);
        }
      });
    } catch {
      // The page already on screen stays.
    } finally {
      current.loading = false;
    }
  }, []);

  const addRoot = useCallback(async (path: string) => {
    const next = await saveLibraryRoot(path);
    if (!next) return false;
    setLiveRoots(next);
    setLiveVersion((version) => version + 1);
    return true;
  }, []);

  const removeRoot = useCallback(async (path: string) => {
    const next = await removeLibraryRoot(path);
    if (!next) return false;
    setLiveRoots(next);
    setLiveVersion((version) => version + 1);
    return true;
  }, []);

  const startScan = useCallback(async () => {
    const started = await startLibraryScan();
    if (!started) return false;
    setLiveScanning(true);
    const timer = window.setInterval(async () => {
      const status = await fetchScan();
      setLiveScan(status);
      setLiveScanning(status.running);
      if (!status.running) {
        window.clearInterval(timer);
        void loadScope("all", "");
      }
    }, 1500);
    return true;
  }, [loadScope]);
  const [leavingKey, setLeavingKey] = useState<string | null>(null);
  const pendingRef = useRef<PendingSettle | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const toastSeq = useRef(0);
  const announceSeq = useRef(0);

  const announce = useCallback((text: string) => {
    announceSeq.current += 1;
    setAnnouncement({ text, seq: announceSeq.current });
  }, []);

  const pushUndo = useCallback((entry: UndoEntry) => {
    undoRef.current = [entry, ...undoRef.current].slice(0, 25);
    setUndoStackState(undoRef.current);
  }, []);

  const popUndo = useCallback((): UndoEntry | undefined => {
    const [head, ...rest] = undoRef.current;
    undoRef.current = rest;
    setUndoStackState(rest);
    return head;
  }, []);

  // --- Runs ---------------------------------------------------------------
  const runs = useMemo<RunView[]>(() => {
    return RUN_SEEDS.map((seed) => {
      const attempt = runAttempts[seed.id] ?? {
        startedAt: seed.startedAt,
        attempt: 1,
        cancelled: false,
      };
      const elapsed = Math.max(0, clock - attempt.startedAt);
      const raw = Math.min(1, elapsed / seed.durationSec);
      let state: RunViewState = "running";
      if (attempt.cancelled) state = "cancelled";
      else if (seed.failAt !== undefined && raw >= seed.failAt) state = "failed";
      else if (raw >= 1) state = "finished";
      const progress =
        state === "failed"
          ? (seed.failAt ?? raw) * 100
          : state === "cancelled"
            ? raw * 100
            : raw * 100;
      return {
        seed,
        state,
        progress,
        elapsed: state === "running" ? elapsed : Math.min(elapsed, seed.durationSec),
        attempt: attempt.attempt,
      };
    });
  }, [clock, runAttempts]);

  const runsRef = useRef(runs);
  runsRef.current = runs;
  const handedBackRef = useRef<Set<string>>(new Set());

  // Hand-back: a failed run returns to the top of Needs you exactly once per
  // attempt, with a "Run failed" reason. This is the T3 behaviour that failed
  // work must come back to the user rather than linger in a progress badge.
  useEffect(() => {
    for (const run of runs) {
      const token = `${run.seed.id}:${run.attempt}`;
      if (run.state !== "failed" || handedBackRef.current.has(token)) continue;
      handedBackRef.current.add(token);
      const key = `run:${run.seed.id}`;
      setDecisions((prev) => ({
        ...prev,
        [key]: {
          state: "needs",
          reasons: ["failed"],
          returnedAt: clockRef.current,
          runId: run.seed.id,
          detail: run.seed.failReason,
        },
      }));
      if (!focusKeyRef.current) {
        setFocusKey(key);
        setDossierOpen(true);
      }
      announce(
        `${run.seed.label} failed and returned to Needs you. ${run.seed.failReason ?? ""}`,
      );
    }
  }, [runs, announce]);

  const running = useMemo(() => runs.filter((run) => run.state === "running"), [runs]);

  const liveHistory = useMemo<HistoryEntry[]>(() => {
    const terminal = runs.filter((run) => run.state !== "running");
    const entries = terminal.map<HistoryEntry>((run) => ({
      id: `live-${run.seed.id}-${run.attempt}`,
      label: run.seed.label,
      tool: run.seed.tool,
      state:
        run.state === "finished"
          ? "finished"
          : run.state === "failed"
            ? "failed"
            : "cancelled",
      durationLabel: formatClock(run.elapsed),
      items:
        run.state === "failed" ? (run.seed.failedItems ?? 0) : run.seed.total,
      ago: "just now",
      log:
        run.state === "failed"
          ? [
              `indexed ${run.seed.total - (run.seed.failedItems ?? 0)} of ${run.seed.total}`,
              run.seed.failReason ?? "run failed",
              "handed back to Needs you",
            ]
          : run.state === "finished"
            ? [
                `completed ${run.seed.total} items`,
                "manifest written",
                "run finished cleanly",
              ]
            : [
                `stopped at ${Math.round(run.progress)}%`,
                "cancelled by you",
                "partial outputs discarded",
              ],
    }));
    return [...entries, ...HISTORY];
  }, [runs]);

  // --- Rows ---------------------------------------------------------------
  const rowFor = useCallback(
    (key: string, decision: Decision): InboxRow | null => {
      if (key.startsWith("run:")) {
        const runId = key.slice(4);
        const seed = RUN_SEEDS.find((candidate) => candidate.id === runId);
        if (!seed) return null;
        return {
          key,
          kind: "run",
          run: seed,
          decision,
          tags: [],
          suggestions: [],
        };
      }
      const asset = assetById(key);
      if (!asset) return null;
      return {
        key,
        kind: "asset",
        asset,
        decision,
        tags: tagsFor(asset, mods[asset.id]),
        suggestions: asset.suggestions,
      };
    },
    [mods],
  );

  const allRows = useMemo(() => {
    const out: InboxRow[] = [];
    for (const [key, decision] of Object.entries(decisions)) {
      const row = rowFor(key, decision);
      if (row) out.push(row);
    }
    return out;
  }, [decisions, rowFor]);

  const needsRows = useMemo(
    () => sortNeeds(allRows.filter((row) => row.decision.state === "needs")),
    [allRows],
  );
  const laterRows = useMemo(
    () => sortLater(allRows.filter((row) => row.decision.state === "later")),
    [allRows],
  );
  const settledRows = useMemo(
    () => sortSettled(allRows.filter((row) => row.decision.state === "settled")),
    [allRows],
  );
  const rowsByKey = useMemo(
    () => new Map(allRows.map((row) => [row.key, row])),
    [allRows],
  );

  const focusedRow = focusKey ? rowsByKey.get(focusKey) ?? null : null;

  // --- Mutations ----------------------------------------------------------
  const buildModsPatch = useCallback(
    (row: InboxRow, outcome: Outcome, detail?: string) => {
      if (row.kind !== "asset" || !row.asset) return undefined;
      switch (outcome) {
        case "shelved":
          return { assetId: row.asset.id, patch: { onShelf: true } };
        case "favorited":
          return { assetId: row.asset.id, patch: { favorite: true } };
        case "tagged": {
          const names = detail
            ? [detail.replace(/^#/, "")]
            : row.suggestions;
          if (names.length === 0) return undefined;
          return {
            assetId: row.asset.id,
            patch: {
              addedTags: names.map((name) => ({
                name,
                origin: "manual" as const,
              })),
            },
          };
        }
        case "filed":
          return {
            assetId: row.asset.id,
            patch: { collection: detail ?? "Night Beds" },
          };
        default:
          return undefined;
      }
    },
    [],
  );

  const commitSettle = useCallback(
    (pending: PendingSettle) => {
      setDecisions((prev) => {
        const current = prev[pending.key];
        if (!current || current.state === "settled" || current.state === "resolved") {
          return prev;
        }
        return {
          ...prev,
          [pending.key]: {
            ...current,
            state: "settled",
            settledAt: clockRef.current,
            outcome: pending.outcome,
            detail: pending.detail,
          },
        };
      });
      if (pending.modsPatch) {
        const { assetId, patch } = pending.modsPatch;
        setMods((prev) => ({
          ...prev,
          [assetId]: { ...prev[assetId], ...patch },
        }));
      }
      pushUndo({
        id: pending.id,
        label: pending.toastText,
        decisions: pending.decisions,
        mods: pending.mods,
        focusKey: pending.focusKey,
        dossierOpen: pending.dossierOpen,
      });
      setFocusKey(pending.nextKey);
      if (pending.nextKey) setDossierOpen(true);
      setToast({
        id: pending.id,
        text: pending.toastText,
        undoable: true,
        outcome: pending.outcome,
      });
      announce(`${pending.announcement} ${pending.remaining} left in Needs you.`);
    },
    [announce, pushUndo],
  );

  const flushSettle = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    const pending = pendingRef.current;
    pendingRef.current = null;
    setLeavingKey(null);
    if (pending) commitSettle(pending);
  }, [commitSettle]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
    };
  }, []);

  const settle = useCallback(
    (key: string, outcome: Outcome, detail?: string) => {
      const row = rowsByKey.get(key);
      if (!row || row.decision.state !== "needs") return;
      const list = needsRows;
      const index = list.findIndex((candidate) => candidate.key === key);
      const nextCandidates =
        focusKey === key
          ? [list[index + 1], list[index - 1]]
          : [null, null];
      const next =
        nextCandidates.find(
          (candidate): candidate is InboxRow =>
            Boolean(candidate && candidate.key !== key),
        ) ?? null;
      const title = row.kind === "run" ? row.run?.label : row.asset?.filename;
      const suffix =
        outcome === "tagged" && detail
          ? ` · ${detail}`
          : outcome === "filed" && detail
            ? ` · ${detail}`
            : "";
      const toastText = `${OUTCOME_LABEL[outcome]} ${title ?? "item"}${suffix}`;
      toastSeq.current += 1;
      const pending: PendingSettle = {
        id: toastSeq.current,
        key,
        outcome,
        detail,
        nextKey: focusKey === key ? (next?.key ?? null) : focusKey,
        toastText,
        announcement: toastText + ".",
        remaining: Math.max(0, list.length - 1),
        modsPatch: buildModsPatch(row, outcome, detail),
        decisions: [[key, row.decision]],
        mods: row.asset
          ? [[row.asset.id, mods[row.asset.id]]]
          : [],
        focusKey,
        dossierOpen,
      };
      if (prefersReducedMotion()) {
        commitSettle(pending);
        return;
      }
      flushSettle();
      pendingRef.current = pending;
      setLeavingKey(key);
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        flushSettle();
      }, 140);
    },
    [
      rowsByKey,
      needsRows,
      buildModsPatch,
      commitSettle,
      flushSettle,
      mods,
      focusKey,
      dossierOpen,
    ],
  );

  const snoozePreset = useCallback(
    (key: string, seconds: number, label: string) => {
      const row = rowsByKey.get(key);
      if (!row || row.decision.state !== "needs") return;
      const list = needsRows;
      const index = list.findIndex((candidate) => candidate.key === key);
      const next = list[index + 1] ?? list[index - 1] ?? null;
      toastSeq.current += 1;
      setDecisions((prev) => ({
        ...prev,
        [key]: {
          ...prev[key],
          state: "later",
          snoozeUntil: clockRef.current + seconds,
        },
      }));
      pushUndo({
        id: toastSeq.current,
        label: `Snoozed ${row.asset?.filename ?? row.run?.label ?? "item"}`,
        decisions: [[key, row.decision]],
        mods: [],
        focusKey,
        dossierOpen,
      });
      setFocusKey(focusKey === key ? (next?.key ?? null) : focusKey);
      setToast({
        id: toastSeq.current,
        text: `Snoozed · wakes ${label}`,
        undoable: true,
      });
      announce(
        `Snoozed ${row.asset?.filename ?? row.run?.label ?? "item"} ${label}.`,
      );
    },
    [rowsByKey, needsRows, mods, pushUndo, focusKey, dossierOpen, announce],
  );

  const wake = useCallback(
    (key: string) => {
      const row = rowsByKey.get(key);
      if (!row || row.decision.state !== "later") return;
      toastSeq.current += 1;
      setDecisions((prev) => ({
        ...prev,
        [key]: {
          ...prev[key],
          state: "needs",
          returnedAt: clockRef.current,
          snoozeUntil: undefined,
        },
      }));
      pushUndo({
        id: toastSeq.current,
        label: `Woke ${row.asset?.filename ?? row.run?.label ?? "item"}`,
        decisions: [[key, row.decision]],
        mods: [],
        focusKey,
        dossierOpen,
      });
      setFocusKey(key);
      setDossierOpen(true);
      setToast({
        id: toastSeq.current,
        text: `Woke ${row.asset?.filename ?? row.run?.label ?? "item"}`,
        undoable: true,
      });
      announce(`Woke ${row.asset?.filename ?? row.run?.label ?? "item"}.`);
    },
    [rowsByKey, pushUndo, focusKey, dossierOpen, announce],
  );

  const reopen = useCallback(
    (key: string) => {
      const row = rowsByKey.get(key);
      if (!row || row.decision.state !== "settled") return;
      toastSeq.current += 1;
      setDecisions((prev) => ({
        ...prev,
        [key]: {
          ...prev[key],
          state: "needs",
          returnedAt: clockRef.current,
          settledAt: undefined,
          outcome: undefined,
          detail: undefined,
        },
      }));
      pushUndo({
        id: toastSeq.current,
        label: `Reopened ${row.asset?.filename ?? "item"}`,
        decisions: [[key, row.decision]],
        mods: [],
        focusKey,
        dossierOpen,
      });
      setFocusKey(key);
      setDossierOpen(true);
      setToast({
        id: toastSeq.current,
        text: `Reopened ${row.asset?.filename ?? "item"}`,
        undoable: true,
      });
      announce(`Reopened ${row.asset?.filename ?? "item"} in Needs you.`);
    },
    [rowsByKey, pushUndo, focusKey, dossierOpen, announce],
  );

  const cancelRun = useCallback(
    (runId: string) => {
      const run = runsRef.current.find((candidate) => candidate.seed.id === runId);
      if (!run || run.state !== "running") return;
      setRunAttempts((prev) => ({
        ...prev,
        [runId]: { ...prev[runId], cancelled: true },
      }));
      announce(`Cancelled ${run.seed.label}.`);
    },
    [announce],
  );

  const retryRun = useCallback(
    (runId: string) => {
      const seed = RUN_SEEDS.find((candidate) => candidate.id === runId);
      if (!seed) return;
      const key = `run:${runId}`;
      const row = rowsByKey.get(key);
      if (row?.decision.state === "needs") {
        const list = needsRows;
        const index = list.findIndex((candidate) => candidate.key === key);
        const next = list[index + 1] ?? list[index - 1] ?? null;
        setFocusKey(next?.key ?? null);
      }
      handedBackRef.current.delete(`${runId}:${(runAttempts[runId]?.attempt ?? 1) + 1}`);
      setRunAttempts((prev) => ({
        ...prev,
        [runId]: {
          startedAt: clockRef.current,
          attempt: (prev[runId]?.attempt ?? 1) + 1,
          cancelled: false,
        },
      }));
      setDecisions((prev) => {
        if (!prev[key]) return prev;
        return { ...prev, [key]: { ...prev[key], state: "resolved" } };
      });
      toastSeq.current += 1;
      setToast({
        id: toastSeq.current,
        text: `Retrying ${seed.label}`,
        undoable: false,
      });
      announce(`Retrying ${seed.label}.`);
    },
    [rowsByKey, needsRows, runAttempts, announce],
  );

  const undoLast = useCallback(() => {
    if (pendingRef.current) {
      pendingRef.current = null;
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      setLeavingKey(null);
      return;
    }
    const entry = popUndo();
    if (!entry) return;
    setDecisions((prev) => {
      const next = { ...prev };
      for (const [key, decision] of entry.decisions) {
        if (decision === undefined) delete next[key];
        else next[key] = decision;
      }
      return next;
    });
    if (entry.mods.length > 0) {
      setMods((prev) => {
        const next = { ...prev };
        for (const [assetId, patch] of entry.mods) {
          if (patch === undefined) delete next[assetId];
          else next[assetId] = patch;
        }
        return next;
      });
    }
    setFocusKey(entry.focusKey);
    setDossierOpen(entry.dossierOpen);
    setToast(null);
    announce(`Undid: ${entry.label}.`);
  }, [announce, popUndo]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const reset = useCallback(() => {
    if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = null;
    pendingRef.current = null;
    handedBackRef.current.clear();
    undoRef.current = [];
    setUndoStackState([]);
    setDecisions(initialDecisions());
    setMods({});
    setRunAttempts(initialRunAttempts());
    setFocusKey(FIRST_NEEDS);
    setDossierOpen(true);
    setLeavingKey(null);
    setToast(null);
    announce("Prototype data reset.");
  }, [announce]);

  const openRow = useCallback((key: string) => {
    setFocusKey(key);
    setDossierOpen(true);
  }, []);

  /** Library-side edits (favorite/shelf/tag/collection) without a queue decision. */
  const patchAsset = useCallback((assetId: string, patch: AssetMods) => {
    if (typeof patch.favorite === "boolean") {
      void setFavorite(assetId, patch.favorite);
    }
    for (const tag of patch.addedTags ?? []) {
      void (async () => {
        const known = liveTagsRef.current.find(
          (candidate) => candidate.name.toLowerCase() === tag.name.toLowerCase(),
        );
        const tagId = known?.id ?? (await ensureTag(tag.name));
        if (tagId) {
          await setFileTag(assetId, tagId, true);
          if (!known) {
            setLiveTags((current) => [
              ...current,
              { id: tagId, name: tag.name, color: null, origin: tag.origin },
            ]);
          }
        }
      })();
    }
    setMods((prev) => {
      const current = prev[assetId] ?? {};
      const addedTags = patch.addedTags
        ? [...(current.addedTags ?? []), ...patch.addedTags]
        : current.addedTags;
      return { ...prev, [assetId]: { ...current, ...patch, addedTags } };
    });
  }, []);

  const closeDossier = useCallback(() => setDossierOpen(false), []);

  return {
    clock,
    decisions,
    mods,
    needsRows,
    laterRows,
    settledRows,
    rowsByKey,
    focusedRow,
    focusKey,
    dossierOpen,
    setFocusKey,
    openRow,
    patchAsset,
    closeDossier,
    leavingKey,
    runs,
    running,
    liveHistory,
    settle,
    snoozePreset,
    wake,
    reopen,
    cancelRun,
    retryRun,
    undoLast,
    canUndo: undoStackState.length > 0,
    toast,
    announcement,
    reset,
    assets: useMemo(() => [...ASSETS], [liveVersion]),
    liveVersion,
    liveCollections,
    liveTags,
    liveTotal,
    liveRoots,
    liveScanning,
    liveScan,
    liveVersionName,
    liveExtensions,
    liveExtensionSettings,
    liveJobs,
    liveShelves,
    loadScope,
    loadMore,
    addRoot,
    removeRoot,
    startScan,
  };
}

export type InboxApi = ReturnType<typeof useInbox>;
