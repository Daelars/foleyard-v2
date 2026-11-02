"use client";

import { useState, type ReactNode } from "react";
import {
  ArrowDownToLine,
  Bookmark,
  Check,
  Copy,
  Eraser,
  FolderInput,
  FolderOpen,
  Package,
  Play,
  Plus,
  RotateCcw,
  Shapes,
  Sparkles,
  Square,
  Tags,
  Trash2,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";

import type {
  ExtensionV2Catalog,
  V2ResolvedShelf,
  V2ResolvedShelfVerb,
  V2ShelfItem,
  V2ShelfRowVerb,
  V2ShelfVerbIcon,
} from "@yard-core";

import { ConfirmInline } from "@/components/variant-i";
import type { V2UiContext, V2UiState } from "@/lib/extensions-v2/contributions";
import {
  resolveV2ShelfForExtension,
  useV2Shelf,
  type V2ShelfController,
} from "@/lib/extensions-v2/shelves";
import { cn } from "@/lib/utils";

import "./extension-shelf.css";

/**
 * V8 extension shelf (Application context).
 *
 * One self-contained renderer for the shelf contract, in V8's shelf grammar
 * (`sidebar-v7` bet C + `v8.css`): a 32px head that counts only while
 * collapsed, 36px rows with an 18px glyph tile, the label with an ellipsis,
 * a status word (or a mono value such as a duration) in the right slot, hover
 * verbs that take that slot, and a click that opens the row in place into
 * 24px detail lines. "Show N more" caps the rows at the contribution's
 * `visibleRows`; the optional tail verb sits under them. A destructive verb
 * turns the right slot into its inline confirm (verb, ✓, ✗) instead of
 * opening anything. Data comes from the list command; verbs execute as
 * commands.
 *
 * `ExtensionShelf` resolves the shelf from the catalog and owns the fetch
 * loop. `ExtensionShelfView` is the same UI with state injected, which is
 * what the V8 sidebar and the test harness use.
 */

const VERB_ICONS: Record<V2ShelfVerbIcon, LucideIcon> = {
  check: Check,
  close: X,
  trash: Trash2,
  play: Play,
  add: Plus,
  open: FolderOpen,
  copy: Copy,
  keep: Check,
  undo: Undo2,
  stop: Square,
  retry: RotateCcw,
};

/**
 * The catalog glyph each bundled tool draws in the row's 18px tile, matching
 * the sidebar's own extension rows. The shelf contract carries no per-row
 * artwork, so a shelf's rows all wear its tool's glyph.
 */
const EXTENSION_GLYPHS: Record<string, LucideIcon> = {
  "auto-tag-v2": Tags,
  "sound-shelf-v2": Bookmark,
  "make-pack-v2": Package,
  "smart-collections-v2": Sparkles,
  "folder-janitor-v2": Eraser,
  "library-gatherer-v2": FolderInput,
  "drop-rules-v2": ArrowDownToLine,
};

function verbIcon(
  verb: V2ResolvedShelfVerb | undefined,
  destructive: boolean,
): LucideIcon {
  if (verb?.icon) return VERB_ICONS[verb.icon];
  return destructive ? Trash2 : Check;
}

function ShelfLine({ item }: { item: NonNullable<V2ShelfItem["lines"]>[number] }) {
  return (
    <li className="v8sh-prop" data-tone={item.tone}>
      <span className="v8sh-prop-name">{item.label}</span>
      {item.value ? (
        <span className="v8sh-prop-value" data-tone={item.tone}>
          {item.value}
        </span>
      ) : null}
    </li>
  );
}

function ShelfRow({
  shelf,
  item,
  glyph,
  onInvoke,
}: {
  shelf: V2ResolvedShelf;
  item: V2ShelfItem;
  glyph: ReactNode;
  onInvoke: (verb: V2ShelfRowVerb) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<V2ShelfRowVerb | null>(null);
  const lines = item.lines ?? [];
  const verbs = item.verbs ?? [];
  const expandable = lines.length > 0;

  const resolveVerb = (rowVerb: V2ShelfRowVerb) => {
    const declared = shelf.verbs.find(
      (verb) => verb.commandId === rowVerb.commandId,
    );
    const destructive = rowVerb.destructive ?? declared?.destructive ?? false;
    return { declared, destructive };
  };

  const run = (rowVerb: V2ShelfRowVerb) => {
    setAsking(null);
    void onInvoke(rowVerb);
  };

  return (
    <li
      className="v8sh-row"
      data-open={open ? "true" : undefined}
      data-asking={asking ? "true" : undefined}
      data-acts={verbs.length}
    >
      <button
        type="button"
        className="v8sh-row-main"
        data-nav
        tabIndex={-1}
        aria-expanded={expandable ? open : undefined}
        onClick={() => {
          if (expandable) setOpen((value) => !value);
        }}
      >
        <span className="v8sh-glyph" aria-hidden>
          {glyph}
        </span>
        <span className="v8sh-name">{item.label}</span>
        {open || asking ? null : item.status ? (
          <span className="v8sh-status" data-tone={item.status.tone}>
            {item.status.label}
          </span>
        ) : item.value ? (
          <span className="v8sh-time">{item.value}</span>
        ) : null}
      </button>

      {verbs.length > 0 || asking ? (
        <span className="v8sh-acts">
          {asking ? (
            <ConfirmInline
              verb={
                shelf.verbs.find((verb) => verb.commandId === asking.commandId)
                  ?.label ?? "Confirm"
              }
              destructive={resolveVerb(asking).destructive}
              onCancel={() => setAsking(null)}
              onConfirm={() => run(asking)}
            />
          ) : (
            verbs.map((rowVerb) => {
              const { declared, destructive } = resolveVerb(rowVerb);
              if (!declared) return null;
              const Icon = verbIcon(declared, destructive);
              return (
                <button
                  key={`${item.id}:${rowVerb.commandId}`}
                  type="button"
                  className="v8sh-act"
                  aria-label={`${declared.label} ${item.label}`}
                  title={declared.label}
                  onClick={() => {
                    if (destructive) setAsking(rowVerb);
                    else run(rowVerb);
                  }}
                >
                  <Icon aria-hidden />
                </button>
              );
            })
          )}
        </span>
      ) : null}

      {open && expandable ? (
        <div className="v8sh-detail">
          <ul className="v8sh-props">
            {lines.map((line) => (
              <ShelfLine key={line.id} item={line} />
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  );
}

function ShelfTail({
  shelf,
  onInvoke,
}: {
  shelf: V2ResolvedShelf;
  onInvoke: (verb: V2ShelfRowVerb) => Promise<unknown>;
}) {
  const [asking, setAsking] = useState(false);
  const tail = shelf.tail;
  if (!tail) return null;
  return (
    <div className="v8sh-tail" data-asking={asking ? "true" : undefined}>
      {asking ? (
        <ConfirmInline
          verb={tail.label}
          destructive={tail.destructive}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            void onInvoke({ commandId: tail.commandId });
          }}
        />
      ) : (
        <button
          type="button"
          className="v8sh-more"
          data-nav
          tabIndex={-1}
          onClick={() => {
            if (tail.destructive) setAsking(true);
            else void onInvoke({ commandId: tail.commandId });
          }}
        >
          {tail.label}
        </button>
      )}
    </div>
  );
}

export type ExtensionShelfViewProps = {
  shelf: V2ResolvedShelf;
  controller: V2ShelfController;
  /** Sidebar-owned running state; defaults to the hook's jobs rollup. */
  running?: boolean;
  /** Render the title/count head. Off when the sidebar owns the row. */
  showHeader?: boolean;
  /** Overrides the row glyph; defaults to the extension's own catalog icon. */
  glyph?: ReactNode;
  className?: string;
};

/** Presentational shelf with injected state (sidebar and test harness). */
export function ExtensionShelfView({
  shelf,
  controller,
  running,
  showHeader = true,
  glyph,
  className,
}: ExtensionShelfViewProps) {
  const [expanded, setExpanded] = useState(false);
  const page = controller.page;
  const items = page?.items ?? [];
  const isRunning = running ?? controller.jobs.running;
  const visible = expanded ? items : items.slice(0, shelf.visibleRows);
  const hidden = items.length - visible.length;
  const ExtensionGlyph = EXTENSION_GLYPHS[shelf.extensionId] ?? Shapes;
  const rowGlyph = glyph ?? <ExtensionGlyph />;

  return (
    <section
      aria-label={`${shelf.title} shelf`}
      className={cn("v8sh", className)}
    >
      {showHeader ? (
        <header className="v8sh-head">
          <h2 className="v8sh-head-label">{shelf.title}</h2>
          <span className="v8sh-rule" aria-hidden />
          {isRunning ? (
            <span className="v8sh-pip" role="img" aria-label="Running" />
          ) : null}
          {controller.count > 0 ? (
            <span className="v8sh-count">{controller.count}</span>
          ) : null}
        </header>
      ) : null}

      {controller.error ? (
        <p className="v8sh-error" role="alert">
          {controller.error}
        </p>
      ) : null}

      {items.length === 0 && !controller.loading ? (
        <p className="v8sh-empty">{shelf.emptyText ?? "Nothing here yet"}</p>
      ) : null}

      {visible.length > 0 ? (
        <ul className="v8sh-list">
          {visible.map((item) => (
            <ShelfRow
              key={item.id}
              shelf={shelf}
              item={item}
              glyph={rowGlyph}
              onInvoke={controller.invokeVerb}
            />
          ))}
        </ul>
      ) : null}

      {hidden > 0 ? (
        <button
          type="button"
          className="v8sh-more"
          data-nav
          tabIndex={-1}
          onClick={() => setExpanded(true)}
        >
          {`Show ${hidden} more`}
        </button>
      ) : items.length > 0 || !shelf.tail?.destructive ? (
        // A destructive tail ("Clear shelf") only exists while there is
        // something to act on, as in V8; a constructive one ("New pack")
        // keeps its line on an empty shelf.
        <ShelfTail shelf={shelf} onInvoke={controller.invokeVerb} />
      ) : null}
    </section>
  );
}

export type ExtensionShelfProps = {
  catalog: ExtensionV2Catalog | null;
  uiState: V2UiState;
  extensionId: string;
  context?: V2UiContext;
  /** Sidebar-owned jobs rollup; when set, the shelf skips job polling. */
  running?: boolean;
  showHeader?: boolean;
  className?: string;
  onChanged?: () => void;
};

/**
 * Connected shelf: resolves the extension's contribution, reads its
 * list command, refreshes on v2 events, and invokes declared verbs
 * through the command path. Renders nothing when the extension has no
 * available shelf.
 */
export function ExtensionShelf({
  catalog,
  uiState,
  extensionId,
  context = { fileIds: [] },
  running,
  showHeader = true,
  className,
  onChanged,
}: ExtensionShelfProps) {
  const shelf = resolveV2ShelfForExtension(catalog, uiState, extensionId, context);
  const controller = useV2Shelf(shelf, {
    pollJobs: running === undefined,
    ...(onChanged ? { onChanged } : {}),
  });
  if (!shelf) return null;
  return (
    <ExtensionShelfView
      shelf={shelf}
      controller={controller}
      {...(running !== undefined ? { running } : {})}
      showHeader={showHeader}
      {...(className ? { className } : {})}
    />
  );
}
