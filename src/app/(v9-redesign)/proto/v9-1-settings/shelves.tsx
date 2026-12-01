"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`, the extension shelves.
//
// v8's shelves, drawn with dotlight: a 32px head that counts only while
// collapsed, 40px rows with a 20px artwork seam and a status badge in the right
// slot, hover verbs that take that slot, and a click that opens the row in
// place into its lines beneath. The rule from v6 dropdown A holds: the row's
// yes lives in its own head line, and a destructive verb turns that slot into
// verb ✓ ✗ instead of opening anything.
//
// An extension supplies only data (`ShelfModel`): rows, statuses, lines and
// verbs. Background work is a row in the shelf of the tool that runs it, so
// there is no separate Activity list.
//
// Surface changes from v8, nothing else: the glyphs are dotlight's, the status
// word is a `Badge`, the confidence and progress readings are `DotMeter`, and a
// running job's glyph is `DotSpinner` rather than a pip.

import { useState, type ReactNode } from "react";
import { Badge, Button, DotChart, DotMeter, DotSpinner, Icon, IconButton, Text } from "@/components/dotlight";
import type { ColorValue, IconName } from "@/components/dotlight";

import { filterAssets } from "../v3-redesign/components/library-sidebar";
import { ASSETS, formatClock, type Asset } from "../v3-redesign/fixtures";
import { tagsFor, type InboxApi, type RunView } from "../v3-redesign/use-inbox";
import { ConfirmInline } from "./confirm";
import { assetColour } from "./tag-colour";
import { SMART_COLLECTIONS } from "../v8-redesign/extensions";

export type Tone = "info" | "warn" | "danger" | "success" | "muted";

/** dotlight's nine names, in the roles v8's five tones had. */
export const TONE_COLOR: Record<Tone, ColorValue> = {
  info: "blue",
  warn: "yellow",
  danger: "red",
  success: "green",
  muted: "slate",
};

export type Act = {
  id: string;
  icon: IconName;
  label: string;
  /** A verb here means the act confirms inline before it runs. */
  confirm?: string;
  destructive?: boolean;
  run: () => void;
};

export type Line = {
  id: string;
  name: string;
  value?: string;
  tone?: Tone;
  act?: Act;
  /** 0–1, drawn as a DotMeter beside the value of a reading that has one. */
  meter?: number;
};

export type Item = {
  id: string;
  glyph: ReactNode;
  name: string;
  status?: { tone: Tone; label: string };
  time?: string;
  acts: Act[];
  lines: Line[];
  onSelect?: () => void;
};

export type ShelfModel = { id: string; items: Item[]; tail?: Act };

// --- Glyphs ----------------------------------------------------------------

/** The file's peaks, thinned to what a 20px seam can hold. */
const seamOf = (asset: Asset) => asset.peaks.filter((_, index) => index % 12 === 0).slice(0, 8);

/**
 * A file's artwork slot: a seam of dots drawn from its own peaks, in the colour
 * its tags give it (the same colour the table, the pane and the deck draw).
 */
export function AssetGlyph({ asset, colour = "slate" }: { asset: Asset; colour?: ColorValue }) {
  return (
    <span className="v8d-col-art" aria-hidden>
      <DotChart data={seamOf(asset)} color={colour} height={16} dot={2} gap={1.2} glow={0.7} />
    </span>
  );
}

/** An extension or tool's own glyph, in the same 20px slot. */
export function IconGlyph({ icon }: { icon: IconName }) {
  return (
    <span className="v8d-col-slot" aria-hidden>
      <Icon name={icon} size={14} />
    </span>
  );
}

/** A job: chasing dots while it runs, dotlight's warning when it failed. */
export function RunGlyph({ failed }: { failed: boolean }) {
  return (
    <span className="v8d-col-slot" aria-hidden>
      {failed ? <Icon name="warning" size={14} color="red" /> : <DotSpinner size={12} color="yellow" />}
    </span>
  );
}

// --- Rows ------------------------------------------------------------------

/** A line of the opened row: a name, its reading, and the act for it. */
export function DetailLine({ line }: { line: Line }) {
  const [asking, setAsking] = useState(false);
  const act = line.act;
  return (
    <li className="v8d-col-line" data-asking={asking ? "true" : undefined}>
      <span className="v8d-col-line-text">
        <Text size="sm" truncate tone="secondary" className="v8d-col-name">
          {line.name}
        </Text>
        {line.meter !== undefined ? (
          <DotMeter
            value={line.meter}
            color={line.tone ? TONE_COLOR[line.tone] : "blue"}
            width={38}
            aria-label={`${line.name} progress`}
          />
        ) : null}
        {line.value && !asking ? (
          line.tone ? (
            <Badge color={TONE_COLOR[line.tone]} variant="outline">
              {line.value}
            </Badge>
          ) : (
            <Text size="xs" mono numeric truncate tone="faint">
              {line.value}
            </Text>
          )
        ) : null}
      </span>
      {act ? (
        asking ? (
          <ConfirmInline
            verb={act.confirm ?? act.label}
            destructive={act.destructive}
            onCancel={() => setAsking(false)}
            onConfirm={() => {
              setAsking(false);
              act.run();
            }}
          />
        ) : (
          <IconButton
            type="button"
            size="sm"
            variant="ghost"
            aria-label={`${act.label} ${line.name}`}
            data-tip={act.label}
            icon={<Icon name={act.icon} size={13} />}
            onClick={() => (act.confirm ? setAsking(true) : act.run())}
          />
        )
      ) : null}
    </li>
  );
}

/** The trailing slot a resting row shows before its verbs take it. */
export function RowTail({ item }: { item: Item }) {
  if (item.status) {
    return (
      <span className="v8d-col-status" data-tone={item.status.tone}>
        {item.status.label}
      </span>
    );
  }
  if (item.time) {
    return (
      <Text size="xs" mono numeric tone="faint">
        {item.time}
      </Text>
    );
  }
  return null;
}

/** Auto Tag's row, with the extension's own glyph, status, verbs and lines. */
export function ShelfRow({
  item,
  open,
  onOpen,
}: {
  item: Item;
  open: boolean;
  onOpen: () => void;
}) {
  const [asking, setAsking] = useState<Act | null>(null);
  const expandable = item.lines.length > 0;
  const hasActs = item.acts.length > 0 || Boolean(asking);

  return (
    <li
      className="dl-list__item v8d-col-item"
      data-open={open ? "true" : undefined}
      data-asking={asking ? "true" : undefined}
    >
      <button
        type="button"
        className="dl-list__row v8d-col-row"
        data-nav
        tabIndex={-1}
        aria-expanded={expandable ? open : undefined}
        onClick={() => {
          item.onSelect?.();
          if (expandable) onOpen();
        }}
      >
        {item.glyph}
        <Text size="md" truncate tone={open ? "primary" : "secondary"}>
          {item.name}
        </Text>
        {open || asking ? null : (
          <span className="v8d-col-tail">
            <RowTail item={item} />
          </span>
        )}
      </button>

      {hasActs ? (
        <span className="v8d-col-acts">
          {asking ? (
            <ConfirmInline
              verb={asking.confirm ?? asking.label}
              destructive={asking.destructive}
              onCancel={() => setAsking(null)}
              onConfirm={() => {
                const act = asking;
                setAsking(null);
                act.run();
              }}
            />
          ) : (
            item.acts.map((act) => (
              <IconButton
                key={act.id}
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`${act.label} ${item.name}`}
                data-tip={act.label}
                icon={<Icon name={act.icon} size={14} />}
                onClick={() => (act.confirm ? setAsking(act) : act.run())}
              />
            ))
          )}
        </span>
      ) : null}

      {open && expandable ? (
        <ul className="v8d-col-lines">
          {item.lines.map((line) => (
            <DetailLine key={line.id} line={line} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** The shelf's last row when it has a verb for everything in it. */
export function TailRow({ act }: { act: Act }) {
  const [asking, setAsking] = useState(false);
  return (
    <div className="v8d-col-tail-row">
      {asking ? (
        <ConfirmInline
          verb={act.confirm ?? act.label}
          destructive={act.destructive}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            act.run();
          }}
        />
      ) : (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          data-nav
          tabIndex={-1}
          icon={<Icon name={act.icon} size={13} />}
          className="v8d-col-tail-btn"
          onClick={() => (act.confirm ? setAsking(true) : act.run())}
        >
          {act.label}
        </Button>
      )}
    </div>
  );
}

// --- Data ------------------------------------------------------------------

export type ShelfContext = {
  api: InboxApi;
  /** Each tag's colour, from Organize. */
  colours: Map<string, string | null>;
  gone: (key: string) => boolean;
  drop: (...keys: string[]) => void;
  onAsset: (id: string) => void;
  onPlace: (scope: string) => void;
  onAudition: (asset: Asset) => void;
  onMakePack: () => void;
  onDropPreview: () => void;
};

const byName = (name: string) => ASSETS.find((asset) => asset.filename === name) ?? ASSETS[0];

/** A tool's background job, as a row in its own shelf. */
export function runItem(api: InboxApi, run: RunView | undefined, lines: Line[]): Item | null {
  if (!run || run.state === "finished" || run.state === "cancelled") return null;
  const failed = run.state === "failed";
  const [, target] = run.seed.label.split(" · ");
  return {
    id: `run:${run.seed.id}`,
    glyph: <RunGlyph failed={failed} />,
    name: target ?? run.seed.label,
    status: failed ? { tone: "danger", label: "Failed" } : undefined,
    time: failed ? undefined : formatClock(run.elapsed),
    acts: failed
      ? [{ id: "retry", icon: "rescan", label: "Retry", run: () => api.retryRun(run.seed.id) }]
      : [
          {
            id: "stop",
            icon: "pause",
            label: "Stop",
            confirm: "Stop",
            destructive: true,
            run: () => api.cancelRun(run.seed.id),
          },
        ],
    lines: [
      ...lines,
      {
        id: "progress",
        name: failed ? "Stopped at" : "Progress",
        value: `${Math.round((run.progress / 100) * run.seed.total)} / ${run.seed.total}`,
        meter: run.progress / 100,
      },
      ...(failed && run.seed.failReason
        ? [{ id: "why", name: run.seed.failReason, tone: "danger" as const }]
        : []),
    ],
  };
}

export function buildShelves(ctx: ShelfContext): Record<string, ShelfModel> {
  const { api, colours, gone, drop, onAsset, onPlace, onAudition, onMakePack, onDropPreview } = ctx;
  /** One colour per sound, from its tags. */
  const colourOf = (asset: Asset | undefined) =>
    asset ? assetColour(tagsFor(asset, api.mods[asset.id]), colours) : "slate";
  const run = (id: string) => api.runs.find((candidate) => candidate.seed.id === id);
  const keep = (shelf: string) => (item: Item) => !gone(`${shelf}:${item.id}`);

  // Sound Shelf — the files you set aside: audition, unshelve, clear.
  const shelved = filterAssets(api.assets, api.mods, "shelf");
  const soundShelf: ShelfModel = {
    id: "sound-shelf",
    items: shelved.map((asset): Item => ({
      id: asset.id,
      glyph: <AssetGlyph asset={asset} colour={colourOf(asset)} />,
      name: asset.filename,
      time: formatClock(asset.durationSec),
      onSelect: () => onAsset(asset.id),
      acts: [
        { id: "play", icon: "play", label: "Audition", run: () => onAudition(asset) },
        {
          id: "remove",
          icon: "x",
          label: "Remove from shelf",
          run: () => api.patchAsset(asset.id, { onShelf: false }),
        },
      ],
      lines: [
        { id: "folder", name: "Folder", value: asset.folder.split("/").slice(1).join("/") },
        { id: "format", name: "Format", value: `${asset.format} · ${asset.sampleRate}` },
        {
          id: "tags",
          name: "Tags",
          value: tagsFor(asset, api.mods[asset.id]).map((tag) => tag.name).join(", ") || "none",
        },
      ],
    })),
    tail:
      shelved.length > 0
        ? {
            id: "clear",
            icon: "trash",
            label: "Clear shelf",
            confirm: `Clear ${shelved.length}`,
            destructive: true,
            run: () => shelved.forEach((asset) => api.patchAsset(asset.id, { onShelf: false })),
          }
        : undefined,
  };

  // Smart Collections — saved searches; deleting one is destructive.
  const smart: ShelfModel = {
    id: "smart-collections",
    items: SMART_COLLECTIONS.map((saved): Item => ({
      id: saved.id,
      glyph: <IconGlyph icon="search" />,
      name: saved.name,
      time: String(api.assets.filter((asset) => asset.filename.includes(saved.query)).length),
      onSelect: () => onPlace(`smart:${saved.id}`),
      acts: [
        {
          id: "delete",
          icon: "trash",
          label: "Delete search",
          confirm: "Delete",
          destructive: true,
          run: () => drop(`smart-collections:${saved.id}`),
        },
      ],
      lines: [{ id: "q", name: "Name contains", value: saved.query }],
    })).filter(keep("smart-collections")),
  };

  // Make Pack — packs built and the one building; delete is destructive.
  const packRun = runItem(api, run("pack-foley"), [
    { id: "dest", name: "Destination", value: "D:/Packs/foley-spring" },
    { id: "fmt", name: "Format", value: "zip + manifest" },
  ]);
  const packs: Item[] = [
    { id: "trailer-hits-v2", files: "42", fmt: "folder", when: "2d" },
    { id: "night-beds-delivery", files: "18", fmt: "zip", when: "last week" },
  ].map((pack): Item => ({
    id: pack.id,
    glyph: <IconGlyph icon="folder" />,
    name: pack.id,
    status: { tone: "muted" as Tone, label: pack.when },
    acts: [
      { id: "reveal", icon: "folder", label: "Show in folder", run: () => undefined },
      {
        id: "delete",
        icon: "trash",
        label: "Delete pack",
        confirm: "Delete",
        destructive: true,
        run: () => drop(`make-pack:${pack.id}`),
      },
    ],
    lines: [
      { id: "files", name: "Files", value: pack.files },
      { id: "fmt", name: "Format", value: pack.fmt },
      { id: "dest", name: "Destination", value: `D:/Packs/${pack.id}` },
    ],
  }));
  const makePack: ShelfModel = {
    id: "make-pack",
    items: [...(packRun ? [packRun] : []), ...packs].filter(keep("make-pack")),
    tail: { id: "new", icon: "box", label: "New pack", run: onMakePack },
  };

  // Folder Janitor — findings from the last scan; removal confirms inline.
  const findings = [
    { id: "j1", name: "rain_tail_cut.wav", kind: "Tiny", path: "Ingest/field-may", size: "2 KB", file: true },
    { id: "j2", name: "tmp_bounce_03.wav", kind: "Tiny", path: "Ingest", size: "0 KB", file: true },
    { id: "j3", name: "old-renders", kind: "Empty", path: "Archive/SFX", size: "—", file: false },
    { id: "j4", name: "door_slam_copy.aif", kind: "Wrong format", path: "Library/doors", size: "1.1 MB", file: true },
  ].filter((finding) => !gone(`folder-janitor:${finding.id}`));
  const janitor: ShelfModel = {
    id: "folder-janitor",
    items: findings.map((finding): Item => ({
      id: finding.id,
      glyph: <IconGlyph icon={finding.file ? "document" : "folder"} />,
      name: finding.name,
      status: { tone: "warn" as Tone, label: finding.kind },
      acts: [
        {
          id: "remove",
          icon: "trash",
          label: finding.file ? "Remove file" : "Delete folder",
          confirm: "Remove",
          destructive: true,
          run: () => drop(`folder-janitor:${finding.id}`),
        },
        {
          id: "keep",
          icon: "check",
          label: "Keep",
          run: () => drop(`folder-janitor:${finding.id}`),
        },
      ],
      lines: [
        { id: "where", name: "In", value: finding.path },
        { id: "size", name: "Size", value: finding.size },
        {
          id: "why",
          name:
            finding.kind === "Tiny"
              ? "Below 4 KB"
              : finding.kind === "Empty"
                ? "No files inside"
                : "Not wav, flac or mp3",
          tone: "warn",
        },
      ],
    })),
    tail:
      findings.length > 1
        ? {
            id: "all",
            icon: "trash",
            label: `Remove all ${findings.length}`,
            confirm: `Remove ${findings.length}`,
            destructive: true,
            run: () => drop(...findings.map((finding) => `folder-janitor:${finding.id}`)),
          }
        : undefined,
  };

  // Drop Rules — recent drags out; undoing one deletes the copy it made.
  const drops = [
    { id: "d1", asset: byName("rain_gutter_drip_night_01.flac"), into: "Reaper · ep104", did: "Copied", tone: "muted" as Tone },
    { id: "d2", asset: byName("door_oak_creak_long_01.wav"), into: "Pro Tools · ep104", did: "Renamed", tone: "muted" as Tone },
  ].filter(
    (entry): entry is { id: string; asset: Asset; into: string; did: string; tone: Tone } =>
      Boolean(entry.asset),
  );
  const dropRules: ShelfModel = {
    id: "drop-rules",
    items: drops
      .map((entry): Item => ({
        id: entry.id,
        glyph: <AssetGlyph asset={entry.asset} colour={colourOf(entry.asset)} />,
        name: entry.asset.filename,
        status: { tone: entry.tone, label: entry.did },
        onSelect: () => onAsset(entry.asset.id),
        acts: [
          {
            id: "undo",
            icon: "rescan",
            label: "Undo drop",
            confirm: "Delete copy",
            destructive: true,
            run: () => drop(`drop-rules:${entry.id}`),
          },
        ],
        lines: [
          { id: "into", name: "Into", value: entry.into },
          {
            id: "as",
            name: "As",
            value:
              entry.did === "Renamed"
                ? `ep104_${entry.asset.filename}`
                : `D:/Drops/${entry.asset.filename}`,
          },
          { id: "used", name: "Marked used", value: "yes" },
        ],
      }))
      .filter(keep("drop-rules")),
    tail: { id: "preview", icon: "download", label: "Preview", run: onDropPreview },
  };

  // Library Gatherer — folders outside the library holding new audio.
  const gatherer: ShelfModel = {
    id: "library-gatherer",
    items: [
      { id: "g1", path: "D:/Downloads", count: 12, dupes: 3 },
      { id: "g2", path: "E:/Recorder/2026-10", count: 26, dupes: 0 },
    ]
      .map((source): Item => ({
        id: source.id,
        glyph: <IconGlyph icon="folder" />,
        name: source.path,
        status: { tone: "muted" as Tone, label: `${source.count} new` },
        acts: [
          {
            id: "gather",
            icon: "download",
            label: "Gather",
            confirm: `Copy ${source.count}`,
            run: () => drop(`library-gatherer:${source.id}`),
          },
          { id: "dismiss", icon: "x", label: "Dismiss", run: () => drop(`library-gatherer:${source.id}`) },
        ],
        lines: [
          { id: "into", name: "Into", value: "Library/Gathered" },
          { id: "names", name: "Folder names", value: "kept" },
          {
            id: "dupes",
            name: "Duplicates",
            value: source.dupes ? `${source.dupes} skipped` : "none",
          },
        ],
      }))
      .filter(keep("library-gatherer")),
  };

  return Object.fromEntries(
    [soundShelf, smart, makePack, janitor, dropRules, gatherer].map(
      (shelf) => [shelf.id, shelf],
    ),
  );
}
