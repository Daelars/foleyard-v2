"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  FolderOpen,
  Play,
  Plus,
  RotateCcw,
  Square,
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
  V2ShelfTone,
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

/**
 * V8 extension shelf (Application context).
 *
 * One self-contained renderer for the shelf contract: a header badge
 * (running pip, else count), rows capped at the contribution's
 * `visibleRows`, click-to-expand detail lines, declared hover verbs, an
 * inline-confirmed destructive verb via the shared `ConfirmInline`, and
 * an optional tail verb. Data comes from the list command; verbs execute
 * as commands. Nothing in this component is extension-specific, so the
 * V8 sidebar can mount it for any tool that contributes a shelf.
 *
 * `ExtensionShelf` resolves the shelf from the catalog and owns the
 * fetch loop. `ExtensionShelfView` is the same UI with state injected,
 * which is what the sidebar and the test harness use.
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

const TONE_CLASS: Record<V2ShelfTone, string> = {
  info: "text-[var(--fy-accent)]",
  warn: "text-[var(--fy-warn)]",
  danger: "text-[var(--fy-danger)]",
  success: "text-[var(--fy-success)]",
  muted: "text-[var(--fy-text-3)]",
};

function verbIcon(
  verb: V2ResolvedShelfVerb | undefined,
  destructive: boolean,
): LucideIcon {
  if (verb?.icon) return VERB_ICONS[verb.icon];
  return destructive ? Trash2 : Check;
}

const ACTION_CLASS =
  "grid size-6 shrink-0 place-items-center rounded text-[var(--fy-text-3)] outline-none transition-colors hover:bg-white/[0.09] hover:text-[var(--fy-text-1)] focus-visible:ring-2 focus-visible:ring-[var(--fy-focus)] [&_svg]:size-[13px] [&_svg]:stroke-[1.7]";

function VerbButton({
  label,
  icon: Icon,
  destructive,
  itemLabel,
  onClick,
}: {
  label: string;
  icon: LucideIcon;
  destructive: boolean;
  itemLabel: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={`${label} ${itemLabel}`}
      title={label}
      onClick={onClick}
      className={cn(
        ACTION_CLASS,
        destructive &&
          "hover:bg-[color-mix(in_oklab,var(--fy-danger)_14%,transparent)] hover:text-[var(--fy-danger)]",
      )}
    >
      <Icon aria-hidden />
    </button>
  );
}

function ShelfLine({ item }: { item: NonNullable<V2ShelfItem["lines"]>[number] }) {
  return (
    <li className="flex min-w-0 items-baseline gap-2 py-0.5 text-xs">
      <span className="shrink-0 text-[var(--fy-text-3)]">{item.label}</span>
      {item.value ? (
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-right font-mono text-[11px] text-[var(--fy-text-2)]",
            item.tone ? TONE_CLASS[item.tone] : null,
          )}
        >
          {item.value}
        </span>
      ) : null}
    </li>
  );
}

function ShelfRow({
  shelf,
  item,
  onInvoke,
}: {
  shelf: V2ResolvedShelf;
  item: V2ShelfItem;
  onInvoke: (verb: V2ShelfRowVerb) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<V2ShelfRowVerb | null>(null);
  const lines = item.lines ?? [];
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
      className="group min-w-0 border-b border-[var(--fy-line)] last:border-b-0"
      data-open={open ? "true" : undefined}
    >
      <div className="flex min-h-9 min-w-0 items-center gap-2 px-1">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 rounded py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--fy-focus)]"
          data-nav
          tabIndex={-1}
          aria-expanded={expandable ? open : undefined}
          onClick={() => {
            if (expandable) setOpen((value) => !value);
          }}
        >
          <span
            className="size-1.5 shrink-0 rounded-full bg-[var(--fy-text-4)]"
            aria-hidden
          />
          <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--fy-text-1)]">
            {item.label}
          </span>
          {open || asking ? null : item.status ? (
            <span
              className={cn(
                "shrink-0 text-[11px]",
                TONE_CLASS[item.status.tone],
              )}
            >
              {item.status.label}
            </span>
          ) : item.value ? (
            <span className="shrink-0 font-mono text-[11px] text-[var(--fy-text-3)]">
              {item.value}
            </span>
          ) : null}
        </button>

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
        ) : (item.verbs?.length ?? 0) > 0 ? (
          <span className="flex shrink-0 items-center gap-px opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 max-sm:opacity-100">
            {item.verbs!.map((rowVerb) => {
              const { declared, destructive } = resolveVerb(rowVerb);
              if (!declared) return null;
              return (
                <VerbButton
                  key={`${item.id}:${rowVerb.commandId}`}
                  label={declared.label}
                  icon={verbIcon(declared, destructive)}
                  destructive={destructive}
                  itemLabel={item.label}
                  onClick={() => {
                    if (destructive) setAsking(rowVerb);
                    else run(rowVerb);
                  }}
                />
              );
            })}
          </span>
        ) : null}
      </div>

      {open && expandable ? (
        <ul className="m-0 list-none py-1 pl-5 pr-2">
          {lines.map((line) => (
            <ShelfLine key={line.id} item={line} />
          ))}
        </ul>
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
    <div className="flex min-h-9 items-center px-1">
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
          className="rounded px-1.5 py-1 text-left text-xs text-[var(--fy-text-3)] outline-none transition-colors hover:text-[var(--fy-text-1)] focus-visible:ring-2 focus-visible:ring-[var(--fy-focus)]"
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
  className?: string;
};

/** Presentational shelf with injected state (sidebar and test harness). */
export function ExtensionShelfView({
  shelf,
  controller,
  running,
  showHeader = true,
  className,
}: ExtensionShelfViewProps) {
  const [expanded, setExpanded] = useState(false);
  const page = controller.page;
  const items = page?.items ?? [];
  const isRunning = running ?? controller.jobs.running;
  const visible = expanded ? items : items.slice(0, shelf.visibleRows);
  const hidden = items.length - visible.length;

  return (
    <section
      aria-label={`${shelf.title} shelf`}
      className={cn("min-w-0 text-[var(--fy-text-1)]", className)}
    >
      {showHeader ? (
        <header className="flex min-h-8 items-center gap-2 px-1">
          <h2 className="min-w-0 flex-1 truncate font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--fy-text-3)]">
            {shelf.title}
          </h2>
          {isRunning ? (
            <span
              className="size-1.5 shrink-0 rounded-full bg-[var(--fy-accent)] shadow-[0_0_8px_color-mix(in_oklab,var(--fy-accent)_50%,transparent)] motion-safe:animate-pulse"
              role="img"
              aria-label="Running"
            />
          ) : null}
          {controller.count > 0 ? (
            <span className="shrink-0 font-mono text-[11px] text-[var(--fy-text-3)]">
              {controller.count}
            </span>
          ) : null}
        </header>
      ) : null}

      {controller.error ? (
        <p className="px-1 py-1 text-xs text-[var(--fy-danger)]" role="alert">
          {controller.error}
        </p>
      ) : null}

      {items.length === 0 && !controller.loading ? (
        <p className="px-1 py-1 text-xs text-[var(--fy-text-3)]">
          {shelf.emptyText ?? "Nothing here yet"}
        </p>
      ) : null}

      {visible.length > 0 ? (
        <ul className="m-0 list-none">
          {visible.map((item) => (
            <ShelfRow
              key={item.id}
              shelf={shelf}
              item={item}
              onInvoke={controller.invokeVerb}
            />
          ))}
        </ul>
      ) : null}

      {hidden > 0 ? (
        <button
          type="button"
          className="w-full rounded px-1.5 py-1 text-left text-xs text-[var(--fy-text-3)] outline-none transition-colors hover:text-[var(--fy-text-1)] focus-visible:ring-2 focus-visible:ring-[var(--fy-focus)]"
          data-nav
          tabIndex={-1}
          onClick={() => setExpanded(true)}
        >
          {`Show ${hidden} more`}
        </button>
      ) : (
        <ShelfTail shelf={shelf} onInvoke={controller.invokeVerb} />
      )}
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
