"use client";

import { toast } from "sonner";

import {
  AUTO_TAG_V2_CLAP_STATUS,
  AUTO_TAG_V2_DISMISS_CANDIDATE,
  AUTO_TAG_V2_DOWNLOAD_MODEL,
  AUTO_TAG_V2_ID,
  AUTO_TAG_V2_LIST_CANDIDATES,
  AUTO_TAG_V2_PREVIEW,
  AUTO_TAG_V2_PROMOTE_CANDIDATE,
  AUTO_TAG_V2_REPAIR_PROMOTED_ORIGINS,
  AUTO_TAG_V2_TAG_FILES,
  AUTO_TAG_V2_TAG_SEMANTIC,
} from "@foleyard/auto-tag-v2";
import {
  DROP_RULES_V2_ID,
  DROP_RULES_V2_OPEN_SETTINGS,
  DROP_RULES_V2_PREVIEW,
} from "@foleyard/drop-rules-v2";
import {
  FOLDER_JANITOR_V2_DELETE_FOLDERS,
  FOLDER_JANITOR_V2_ID,
  FOLDER_JANITOR_V2_REMOVE_FILES,
  FOLDER_JANITOR_V2_SCAN_FOLDER,
  FOLDER_JANITOR_V2_SCAN_LIBRARY,
} from "@foleyard/folder-janitor-v2";
import {
  LIBRARY_GATHERER_V2_GATHER,
  LIBRARY_GATHERER_V2_ID,
  LIBRARY_GATHERER_V2_PREVIEW,
} from "@foleyard/library-gatherer-v2";
import {
  MAKE_PACK_V2_ID,
  MAKE_PACK_V2_SOURCE_RECENT,
  MAKE_PACK_V2_SOURCE_SELECTION,
  MAKE_PACK_V2_SOURCE_SHELF,
} from "@foleyard/make-pack-v2";
import {
  SMART_COLLECTIONS_V2_ID,
  SMART_COLLECTIONS_V2_SAVE_SEARCH,
} from "@foleyard/smart-collections-v2";
import {
  SOUND_SHELF_V2_ADD,
  SOUND_SHELF_V2_CLEAR,
  SOUND_SHELF_V2_ID,
  SOUND_SHELF_V2_LIST,
  SOUND_SHELF_V2_REMOVE,
} from "@foleyard/sound-shelf-v2";

import { invokeV2Command } from "@/lib/extensions-v2/contributions";
import { requestMakePack, type MakePackSource } from "@/lib/make-pack-request";
import { SOUND_SHELF_CHANGED_EVENT } from "@/lib/shelf-events";

/**
 * Where a v2 command's outcome goes when the user picks it (Application
 * context, R6).
 *
 * A command result the renderer cannot surface is a bug, not a message:
 * the palette used to answer every command it did not special-case with
 * "Extension command completed." while dropping the returned value. Each
 * route below names one honest outcome — the dialog that orchestrates the
 * command, the view that shows its list or status, or the action it runs
 * with a message built from the value it returned. The palette lists a
 * command only when `canOfferV2Command` says it can carry it through, and
 * every dispatch refuses out loud what it cannot carry, so nothing is ever
 * picked and then swallowed.
 *
 * Commands that stay unrouted on purpose: Drop Rules' `apply` and
 * `prepare-drag` need a staging/destination grant from the drop menu. The
 * candidate and model verbs are routed to the Auto Tag board, where the
 * queue and the download confirmation live.
 */
export type V2CommandSurface = "shelf" | "auto-tag" | "extension-settings";

export type V2CommandRoute =
  | {
      kind: "surface";
      surface: V2CommandSurface;
      /** Arm the surface's destructive confirm as it opens. */
      confirm?: "clear-shelf";
    }
  | { kind: "dialog"; dialog: "janitor" | "gather" | "drop-preview" | "save-search" }
  | { kind: "make-pack"; source: MakePackSource }
  | {
      kind: "run";
      /** The command takes its input from the current selection. */
      fromSelection?: true;
      /** Message built from the value the command returned. */
      report: (value: unknown) => string;
      /** Broadcast after a successful run so live views reload. */
      changed?: "shelf";
    };

export type V2CommandOpeners = {
  /** Open the janitor report dialog (scans and folder deletes live there). */
  openJanitor?: () => void;
  /** Open the gather dialog (grant orchestration lives there). */
  openGather?: () => void;
  /** Open the Drop Rules preview over the current selection. */
  openDropPreview?: (fileIds: string[]) => void;
  /** Open the save-search dialog (it owns the name prompt). */
  openSaveSearch?: () => void;
  showShelf?: () => void;
  showAutoTag?: () => void;
  openExtensionSettings?: () => void;
  /** Arm the Shelf view's Clear confirmation. */
  requestClearShelf?: () => void;
};

function readRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function readCount(value: unknown, key: string): number | null {
  const candidate = readRecord(value)[key];
  return typeof candidate === "number" && Number.isFinite(candidate)
    ? candidate
    : null;
}

function readList(value: unknown, key: string): unknown[] {
  const candidate = readRecord(value)[key];
  return Array.isArray(candidate) ? candidate : [];
}

function count(value: number, singular: string, plural: string): string {
  return `${value} ${value === 1 ? singular : plural}`;
}

/** ` (7 on the Shelf)` when the value reports the new size, else nothing. */
function shelfTail(value: unknown): string {
  const total = readCount(value, "total");
  return total === null ? "" : ` (${count(total, "sound", "sounds")} on the Shelf)`;
}

function reportShelfAdd(value: unknown): string {
  const added = readCount(value, "added") ?? 0;
  if (added === 0) {
    return `Nothing new to add${shelfTail(value)}.`;
  }
  return `Added ${count(added, "sound", "sounds")} to the Shelf${shelfTail(value)}.`;
}

function reportShelfRemove(value: unknown): string {
  const removed = readCount(value, "removed") ?? 0;
  if (removed === 0) {
    return `Nothing to remove${shelfTail(value)}.`;
  }
  return `Removed ${count(removed, "sound", "sounds")} from the Shelf${shelfTail(value)}.`;
}

function reportIndexRemove(value: unknown): string {
  const removed = readCount(value, "removed") ?? 0;
  if (removed === 0) {
    return "Nothing was removed from the Library index.";
  }
  const unknown = readList(value, "unknownIds").length;
  const unknownNote = unknown > 0 ? `, ${count(unknown, "id", "ids")} unknown` : "";
  return `Removed ${count(removed, "sound", "sounds")} from the Library index${unknownNote}.`;
}

/** Shared tail for the tag reports: only the non-zero problem counts. */
function tagNote(value: unknown): string {
  const parts: string[] = [];
  const skipped = readList(value, "skipped").length;
  const missing = readList(value, "missing").length;
  const failed = readList(value, "failedFiles").length;
  if (skipped > 0) parts.push(`${skipped} skipped`);
  if (missing > 0) parts.push(`${missing} missing`);
  if (failed > 0) parts.push(`${failed} failed`);
  return parts.length === 0 ? "" : ` (${parts.join(", ")})`;
}

function reportPreview(value: unknown): string {
  const planned = readList(value, "planned").length;
  if (planned === 0) {
    return "No selected sound matches the filename rules.";
  }
  const unmatched = readList(value, "untaggedFileIds").length;
  const unmatchedNote =
    unmatched > 0 ? `, ${count(unmatched, "sound", "sounds")} unmatched` : "";
  return `Would tag ${count(planned, "sound", "sounds")}${unmatchedNote}.`;
}

function reportTagFiles(value: unknown): string {
  const tagged = readCount(value, "tagged") ?? 0;
  const attached = readCount(value, "attached") ?? 0;
  if (tagged === 0) {
    return `No filename rule matched${tagNote(value)}.`;
  }
  return `Tagged ${count(tagged, "sound", "sounds")} with ${count(attached, "tag", "tags")}${tagNote(value)}.`;
}

function reportTagSemantic(value: unknown): string {
  const tagged = readCount(value, "tagged") ?? 0;
  const attached = readCount(value, "attached") ?? 0;
  if (tagged === 0) {
    return `CLAP tagged nothing this run${tagNote(value)}.`;
  }
  return `CLAP tagged ${count(tagged, "sound", "sounds")} with ${count(attached, "tag", "tags")}${tagNote(value)}.`;
}

function routeKey(extensionId: string, commandId: string): string {
  return `${extensionId}:${commandId}`;
}

const ROUTES: Record<string, V2CommandRoute> = {
  // Auto Tag: the board shows coverage, the candidate queue and the CLAP
  // model badge, so status and queue commands land there; the per-file verbs
  // run against the selection and report what they wrote.
  [routeKey(AUTO_TAG_V2_ID, AUTO_TAG_V2_CLAP_STATUS)]: { kind: "surface", surface: "auto-tag" },
  [routeKey(AUTO_TAG_V2_ID, AUTO_TAG_V2_LIST_CANDIDATES)]: { kind: "surface", surface: "auto-tag" },
  [routeKey(AUTO_TAG_V2_ID, AUTO_TAG_V2_PROMOTE_CANDIDATE)]: { kind: "surface", surface: "auto-tag" },
  [routeKey(AUTO_TAG_V2_ID, AUTO_TAG_V2_DISMISS_CANDIDATE)]: { kind: "surface", surface: "auto-tag" },
  [routeKey(AUTO_TAG_V2_ID, AUTO_TAG_V2_DOWNLOAD_MODEL)]: { kind: "surface", surface: "auto-tag" },
  [routeKey(AUTO_TAG_V2_ID, AUTO_TAG_V2_REPAIR_PROMOTED_ORIGINS)]: {
    kind: "surface",
    surface: "auto-tag",
  },
  [routeKey(AUTO_TAG_V2_ID, AUTO_TAG_V2_PREVIEW)]: {
    kind: "run",
    fromSelection: true,
    report: reportPreview,
  },
  [routeKey(AUTO_TAG_V2_ID, AUTO_TAG_V2_TAG_FILES)]: {
    kind: "run",
    fromSelection: true,
    report: reportTagFiles,
  },
  [routeKey(AUTO_TAG_V2_ID, AUTO_TAG_V2_TAG_SEMANTIC)]: {
    kind: "run",
    fromSelection: true,
    report: reportTagSemantic,
  },

  // Drop Rules: the preview plans output names over the selection, and the
  // settings live in the Extensions tab. Apply and prepare-drag need a grant
  // the palette cannot supply, so they stay in the drop menu.
  [routeKey(DROP_RULES_V2_ID, DROP_RULES_V2_PREVIEW)]: { kind: "dialog", dialog: "drop-preview" },
  [routeKey(DROP_RULES_V2_ID, DROP_RULES_V2_OPEN_SETTINGS)]: {
    kind: "surface",
    surface: "extension-settings",
  },

  // Folder Janitor: scans and folder deletes return reports that only the
  // dialog can confirm; index removals settle immediately.
  [routeKey(FOLDER_JANITOR_V2_ID, FOLDER_JANITOR_V2_SCAN_LIBRARY)]: { kind: "dialog", dialog: "janitor" },
  [routeKey(FOLDER_JANITOR_V2_ID, FOLDER_JANITOR_V2_SCAN_FOLDER)]: { kind: "dialog", dialog: "janitor" },
  [routeKey(FOLDER_JANITOR_V2_ID, FOLDER_JANITOR_V2_DELETE_FOLDERS)]: { kind: "dialog", dialog: "janitor" },
  [routeKey(FOLDER_JANITOR_V2_ID, FOLDER_JANITOR_V2_REMOVE_FILES)]: {
    kind: "run",
    report: reportIndexRemove,
  },

  // Library Gatherer: both commands return grant plans, so the dialog runs them.
  [routeKey(LIBRARY_GATHERER_V2_ID, LIBRARY_GATHERER_V2_PREVIEW)]: { kind: "dialog", dialog: "gather" },
  [routeKey(LIBRARY_GATHERER_V2_ID, LIBRARY_GATHERER_V2_GATHER)]: { kind: "dialog", dialog: "gather" },

  // Make Pack: every source hands the plan to the dialog that reviews it.
  [routeKey(MAKE_PACK_V2_ID, MAKE_PACK_V2_SOURCE_SELECTION)]: { kind: "make-pack", source: "selection" },
  [routeKey(MAKE_PACK_V2_ID, MAKE_PACK_V2_SOURCE_SHELF)]: { kind: "make-pack", source: "shelf" },
  [routeKey(MAKE_PACK_V2_ID, MAKE_PACK_V2_SOURCE_RECENT)]: { kind: "make-pack", source: "recent" },

  // Smart Collections: the save-search command needs a name and query, so the
  // dialog collects the name and reads the current search itself.
  [routeKey(SMART_COLLECTIONS_V2_ID, SMART_COLLECTIONS_V2_SAVE_SEARCH)]: {
    kind: "dialog",
    dialog: "save-search",
  },

  // Sound Shelf: the list is the Shelf view; Clear arms its confirmation
  // instead of wiping the scratchpad from a palette keystroke.
  [routeKey(SOUND_SHELF_V2_ID, SOUND_SHELF_V2_LIST)]: { kind: "surface", surface: "shelf" },
  [routeKey(SOUND_SHELF_V2_ID, SOUND_SHELF_V2_CLEAR)]: {
    kind: "surface",
    surface: "shelf",
    confirm: "clear-shelf",
  },
  [routeKey(SOUND_SHELF_V2_ID, SOUND_SHELF_V2_ADD)]: {
    kind: "run",
    report: reportShelfAdd,
    changed: "shelf",
  },
  [routeKey(SOUND_SHELF_V2_ID, SOUND_SHELF_V2_REMOVE)]: {
    kind: "run",
    report: reportShelfRemove,
    changed: "shelf",
  },
};

/** The declared outcome for one command, or null when it has none. */
export function routeForV2Command(
  extensionId: string,
  commandId: string,
): V2CommandRoute | null {
  return ROUTES[routeKey(extensionId, commandId)] ?? null;
}

/**
 * Whether this picker can carry the route through: surface and dialog routes
 * need their opener, and selection-input commands need a selection.
 */
export function canOfferV2Command(
  route: V2CommandRoute,
  openers: V2CommandOpeners,
  hasSelection: boolean,
): boolean {
  if (route.kind === "run") {
    return route.fromSelection ? hasSelection : true;
  }
  if (route.kind === "make-pack") return true;
  if (route.kind === "surface") {
    if (route.surface === "shelf") {
      return (
        Boolean(openers.showShelf) &&
        (route.confirm !== "clear-shelf" || Boolean(openers.requestClearShelf))
      );
    }
    if (route.surface === "auto-tag") return Boolean(openers.showAutoTag);
    return Boolean(openers.openExtensionSettings);
  }
  if (route.dialog === "janitor") return Boolean(openers.openJanitor);
  if (route.dialog === "gather") return Boolean(openers.openGather);
  if (route.dialog === "drop-preview") return Boolean(openers.openDropPreview);
  return Boolean(openers.openSaveSearch);
}

export type V2CommandRequest = {
  extensionId: string;
  commandId: string;
  /** Label used when a message has no returned value to quote. */
  title: string;
  fileIds: string[];
  openers: V2CommandOpeners;
};

type ExecuteBody = {
  ok?: boolean;
  error?: { message?: string };
  outcome?: { kind?: string; value?: unknown; jobId?: string };
};

/**
 * Carry out one command's declared outcome: open the surface or dialog, hand
 * the request to Make Pack, or run it and report what it returned. Never
 * invents a result — a command without a route is refused out loud.
 */
export async function runV2CommandOutcome(
  request: V2CommandRequest,
): Promise<void> {
  const fileIds = request.fileIds.filter(Boolean);
  const route = routeForV2Command(request.extensionId, request.commandId);

  if (!route) {
    toast.error(
      `“${request.title}” has no outcome this view can show; it was not run.`,
    );
    return;
  }
  if (!canOfferV2Command(route, request.openers, fileIds.length > 0)) {
    toast.error(`“${request.title}” needs its own surface; open it from there.`);
    return;
  }

  if (route.kind === "surface") {
    if (route.surface === "shelf") {
      request.openers.showShelf?.();
      if (route.confirm === "clear-shelf") request.openers.requestClearShelf?.();
    } else if (route.surface === "auto-tag") {
      request.openers.showAutoTag?.();
    } else {
      request.openers.openExtensionSettings?.();
    }
    return;
  }

  if (route.kind === "make-pack") {
    requestMakePack({ source: route.source, fileIds });
    return;
  }

  if (route.kind === "dialog") {
    if (route.dialog === "janitor") request.openers.openJanitor?.();
    else if (route.dialog === "gather") request.openers.openGather?.();
    else if (route.dialog === "drop-preview") request.openers.openDropPreview?.(fileIds);
    else request.openers.openSaveSearch?.();
    return;
  }

  const result = await invokeV2Command({
    extensionId: request.extensionId,
    commandId: request.commandId,
    fileIds,
    ...(route.fromSelection ? { commandInput: { fileIds } } : {}),
  });
  if (!result.ok) {
    toast.error(result.message);
    return;
  }
  const body = result.body as ExecuteBody | null;
  if (!body || body.ok !== true) {
    toast.error(body?.error?.message ?? `“${request.title}” failed.`);
    return;
  }
  const outcome = body.outcome;
  if (outcome?.kind === "job") {
    toast.success(`“${request.title}” started in the background.`);
    return;
  }
  if (outcome?.kind === "review" || outcome?.kind === "review-required") {
    toast.message(`“${request.title}” is waiting for review.`);
    return;
  }
  toast.success(
    outcome?.kind === "immediate"
      ? route.report(outcome.value)
      : `“${request.title}” finished without a report.`,
  );
  if (route.changed === "shelf") {
    window.dispatchEvent(new CustomEvent(SOUND_SHELF_CHANGED_EVENT));
  }
}
