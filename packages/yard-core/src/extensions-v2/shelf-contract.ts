import type {
  ExtensionV2Contribution,
  ExtensionV2Definition,
  ExtensionV2ShelfOptions,
} from "./definition";

/**
 * Shelf row/page contract for v2 shelf contributions (Yard Core context).
 *
 * A shelf contribution names one list command. That command returns a
 * `V2ShelfPage`: rows the renderer shows as Auto Tag-style shelf items,
 * with optional status, detail lines, and verbs. Every verb is a
 * command reference declared in the same definition, so invocation
 * reuses the single execution path (ownership, enablement, approvals,
 * capabilities, availability) instead of a parallel action channel.
 *
 * The contract is data only. Validation is framework-free and shared by
 * the host (before a result reaches a renderer) and by tests, so a
 * malformed page fails the command instead of rendering half a shelf.
 */

export const V2_SHELF_DEFAULT_VISIBLE_ROWS = 3;
export const V2_SHELF_MAX_VISIBLE_ROWS = 20;
export const V2_SHELF_MAX_ITEMS = 100;
export const V2_SHELF_MAX_LINES = 12;
export const V2_SHELF_MAX_VERBS = 8;
export const V2_SHELF_MAX_TOTAL = 1_000_000;
export const V2_SHELF_MAX_ID_LENGTH = 200;
export const V2_SHELF_MAX_LABEL_LENGTH = 200;
export const V2_SHELF_MAX_VALUE_LENGTH = 300;
export const V2_SHELF_MAX_STATUS_LENGTH = 40;
export const V2_SHELF_MAX_EMPTY_TEXT_LENGTH = 200;
/** Per-verb command input sent with the invocation (bytes). */
export const V2_SHELF_MAX_VERB_INPUT_BYTES = 4_096;

export type V2ShelfTone = "info" | "warn" | "danger" | "success" | "muted";

export const KNOWN_V2_SHELF_TONES: readonly V2ShelfTone[] = [
  "info",
  "warn",
  "danger",
  "success",
  "muted",
];

export function isV2ShelfTone(value: unknown): value is V2ShelfTone {
  return (
    typeof value === "string" &&
    (KNOWN_V2_SHELF_TONES as readonly string[]).includes(value)
  );
}

export type V2ShelfDetailLine = {
  id: string;
  label: string;
  /** Right-aligned value; omitted for a label-only line. */
  value?: string;
  tone?: V2ShelfTone;
};

/**
 * A row verb. `commandId` must appear in the contribution's declared
 * `shelf.verbs`; `input` is passed to the command unchanged and is
 * revalidated against the command schema at execution.
 */
export type V2ShelfRowVerb = {
  commandId: string;
  input?: unknown;
  /** Overrides the declared verb's confirmation for this row. */
  destructive?: boolean;
};

export type V2ShelfItem = {
  id: string;
  label: string;
  /** Status word in the row's right slot (tone + short label). */
  status?: { tone: V2ShelfTone; label: string };
  /** Plain right-aligned value used when `status` is absent (e.g. a duration). */
  value?: string;
  /** Detail lines revealed when the row expands. */
  lines?: V2ShelfDetailLine[];
  /** Verbs this row offers, drawn from the contribution's declared verbs. */
  verbs?: V2ShelfRowVerb[];
};

export type V2ShelfPage = {
  items: V2ShelfItem[];
  /**
   * Total rows available. Omitted means `items.length`. A value above
   * `items.length` drives "Show N more" without a second read.
   */
  total?: number;
};

/** Badge count for a page: the declared total, else the returned row count. */
export function v2ShelfPageCount(page: V2ShelfPage): number {
  return typeof page.total === "number" ? page.total : page.items.length;
}

function nonEmptyString(
  value: unknown,
  maxLength: number,
): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= maxLength
  );
}

function verbInputBytes(value: unknown): number | null {
  try {
    const text = JSON.stringify(value);
    return text === undefined ? null : text.length;
  } catch {
    return null;
  }
}

/**
 * Validate an untrusted shelf page against the contribution that
 * produced it. Returns null when valid, otherwise a user-readable
 * reason naming the row and field. Empty pages are valid.
 */
export function validateV2ShelfPage(
  value: unknown,
  allowedVerbCommandIds: readonly string[],
  options?: { maxItems?: number },
): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "A shelf page must be an object with an items array.";
  }
  const page = value as Record<string, unknown>;
  if (!Array.isArray(page.items)) {
    return "A shelf page must include an items array.";
  }
  const maxItems = Math.max(1, options?.maxItems ?? V2_SHELF_MAX_ITEMS);
  if (page.items.length > maxItems) {
    return `A shelf page holds ${page.items.length} rows; the limit is ${maxItems}.`;
  }
  const total = page.total;
  if (
    total !== undefined &&
    (typeof total !== "number" ||
      !Number.isInteger(total) ||
      total < 0 ||
      total > V2_SHELF_MAX_TOTAL)
  ) {
    return `Shelf total must be an integer between 0 and ${V2_SHELF_MAX_TOTAL}.`;
  }
  if (typeof total === "number" && total < page.items.length) {
    return `Shelf total (${total}) cannot be smaller than the returned row count (${page.items.length}).`;
  }

  const allowed = new Set(allowedVerbCommandIds);
  const seenIds = new Set<string>();
  for (let index = 0; index < page.items.length; index += 1) {
    const raw = page.items[index];
    const where = `Shelf row ${index}`;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return `${where} must be an object.`;
    }
    const item = raw as Record<string, unknown>;
    if (!nonEmptyString(item.id, V2_SHELF_MAX_ID_LENGTH)) {
      return `${where} needs a non-empty id of at most ${V2_SHELF_MAX_ID_LENGTH} characters.`;
    }
    if (seenIds.has(item.id)) {
      return `${where} repeats id ${JSON.stringify(item.id)}; shelf row ids must be unique.`;
    }
    seenIds.add(item.id);
    if (!nonEmptyString(item.label, V2_SHELF_MAX_LABEL_LENGTH)) {
      return `${where} needs a non-empty label of at most ${V2_SHELF_MAX_LABEL_LENGTH} characters.`;
    }
    if (item.value !== undefined && typeof item.value !== "string") {
      return `${where} value must be a string.`;
    }
    if (typeof item.value === "string" && item.value.length > V2_SHELF_MAX_VALUE_LENGTH) {
      return `${where} value exceeds ${V2_SHELF_MAX_VALUE_LENGTH} characters.`;
    }

    if (item.status !== undefined) {
      if (typeof item.status !== "object" || item.status === null) {
        return `${where} status must be an object with tone and label.`;
      }
      const status = item.status as Record<string, unknown>;
      if (!isV2ShelfTone(status.tone)) {
        return `${where} status tone must be one of: ${KNOWN_V2_SHELF_TONES.join(", ")}.`;
      }
      if (!nonEmptyString(status.label, V2_SHELF_MAX_STATUS_LENGTH)) {
        return `${where} status needs a non-empty label of at most ${V2_SHELF_MAX_STATUS_LENGTH} characters.`;
      }
    }

    if (item.lines !== undefined) {
      if (!Array.isArray(item.lines)) {
        return `${where} lines must be an array.`;
      }
      if (item.lines.length > V2_SHELF_MAX_LINES) {
        return `${where} has ${item.lines.length} detail lines; the limit is ${V2_SHELF_MAX_LINES}.`;
      }
      const seenLines = new Set<string>();
      for (let lineIndex = 0; lineIndex < item.lines.length; lineIndex += 1) {
        const rawLine = item.lines[lineIndex];
        const lineWhere = `${where} line ${lineIndex}`;
        if (typeof rawLine !== "object" || rawLine === null || Array.isArray(rawLine)) {
          return `${lineWhere} must be an object.`;
        }
        const line = rawLine as Record<string, unknown>;
        if (!nonEmptyString(line.id, V2_SHELF_MAX_ID_LENGTH)) {
          return `${lineWhere} needs a non-empty id.`;
        }
        if (seenLines.has(line.id)) {
          return `${lineWhere} repeats id ${JSON.stringify(line.id)}.`;
        }
        seenLines.add(line.id);
        if (!nonEmptyString(line.label, V2_SHELF_MAX_LABEL_LENGTH)) {
          return `${lineWhere} needs a non-empty label.`;
        }
        if (line.value !== undefined && typeof line.value !== "string") {
          return `${lineWhere} value must be a string.`;
        }
        if (typeof line.value === "string" && line.value.length > V2_SHELF_MAX_VALUE_LENGTH) {
          return `${lineWhere} value exceeds ${V2_SHELF_MAX_VALUE_LENGTH} characters.`;
        }
        if (line.tone !== undefined && !isV2ShelfTone(line.tone)) {
          return `${lineWhere} tone must be one of: ${KNOWN_V2_SHELF_TONES.join(", ")}.`;
        }
      }
    }

    if (item.verbs !== undefined) {
      if (!Array.isArray(item.verbs)) {
        return `${where} verbs must be an array.`;
      }
      if (item.verbs.length > V2_SHELF_MAX_VERBS) {
        return `${where} has ${item.verbs.length} verbs; the limit is ${V2_SHELF_MAX_VERBS}.`;
      }
      const seenVerbs = new Set<string>();
      for (let verbIndex = 0; verbIndex < item.verbs.length; verbIndex += 1) {
        const rawVerb = item.verbs[verbIndex];
        const verbWhere = `${where} verb ${verbIndex}`;
        if (typeof rawVerb !== "object" || rawVerb === null || Array.isArray(rawVerb)) {
          return `${verbWhere} must be an object.`;
        }
        const verb = rawVerb as Record<string, unknown>;
        if (typeof verb.commandId !== "string" || !verb.commandId.trim()) {
          return `${verbWhere} needs a non-empty commandId.`;
        }
        if (!allowed.has(verb.commandId)) {
          return `${verbWhere} references command ${JSON.stringify(verb.commandId)}, which the shelf does not declare in shelf.verbs.`;
        }
        if (seenVerbs.has(verb.commandId)) {
          return `${verbWhere} repeats command ${JSON.stringify(verb.commandId)}; each row lists a verb once.`;
        }
        seenVerbs.add(verb.commandId);
        if (verb.destructive !== undefined && typeof verb.destructive !== "boolean") {
          return `${verbWhere} destructive must be a boolean when present.`;
        }
        if (verb.input !== undefined) {
          const bytes = verbInputBytes(verb.input);
          if (bytes === null) {
            return `${verbWhere} input must be JSON-serializable.`;
          }
          if (bytes > V2_SHELF_MAX_VERB_INPUT_BYTES) {
            return `${verbWhere} input is ${bytes} bytes; the limit is ${V2_SHELF_MAX_VERB_INPUT_BYTES}.`;
          }
        }
      }
    }
  }
  return null;
}

/**
 * The shelf contribution that owns one command, if any. The host uses
 * this to decide whether an immediate result must validate as a shelf
 * page; the renderer uses the same rule to resolve a shelf from the
 * catalog.
 */
export function shelfContributionForCommand(
  definition: Pick<ExtensionV2Definition, "contributions">,
  commandId: string,
): ExtensionV2Contribution | null {
  for (const contribution of definition.contributions ?? []) {
    if (contribution.type !== "shelf") continue;
    if (contribution.commandId === commandId) return contribution;
  }
  return null;
}

/** Declared options for a shelf contribution (never undefined). */
export function shelfOptionsForContribution(
  contribution: ExtensionV2Contribution,
): ExtensionV2ShelfOptions {
  return contribution.shelf ?? {};
}

/** Command IDs a shelf row may reference, in declaration order. */
export function shelfVerbCommandIds(
  contribution: ExtensionV2Contribution,
): string[] {
  return (contribution.shelf?.verbs ?? []).map((verb) => verb.commandId);
}

/** Clamp a declared row cap; absent means the contract default. */
export function shelfVisibleRows(
  contribution: ExtensionV2Contribution,
): number {
  const declared = contribution.shelf?.visibleRows;
  if (typeof declared !== "number" || !Number.isInteger(declared)) {
    return V2_SHELF_DEFAULT_VISIBLE_ROWS;
  }
  return Math.max(1, Math.min(V2_SHELF_MAX_VISIBLE_ROWS, declared));
}

/**
 * Validate a shelf command result for the host. Returns null when the
 * command is not a shelf list, when the definition declares no shelf
 * for it, or when the page is valid; otherwise a reason.
 */
export function checkV2ShelfProducedValue(
  definition: Pick<ExtensionV2Definition, "contributions">,
  commandId: string,
  value: unknown,
): string | null {
  const contribution = shelfContributionForCommand(definition, commandId);
  if (!contribution) return null;
  return validateV2ShelfPage(value, shelfVerbCommandIds(contribution));
}
