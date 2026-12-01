"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`, the column as an inbox.
//
// T3 Code's thread sidebar (`t3code/apps/web/src/components/Sidebar.tsx`),
// with the extension standing where T3 puts the project. v8's reading is kept
// whole; only the surface is new:
//
//   - One flat list of what the bundled extensions hand back. Each is a card
//     with v8's three lines: the source's glyph and name with the status badge,
//     then the thing itself, then one dim line of context. Hover swaps the badge
//     for the verbs in the same right-hand slot, and the card's own name keeps
//     its width — only the 11.5px source label gives the verbs room.
//   - The order is T3's fixed priority: failed, approval, then findings,
//     suggestions and new sources. A failed run hands itself back to the top;
//     an extension that is enabled but unapproved is a card, not a badge.
//   - A card is a decision, not a file. An extension with more than three
//     things to hand back gets one card that counts them ("18 files to
//     review"), carries the batch verb, and opens in place into the 40px rows
//     the rest of the column uses. Searching goes back to one card per match.
//   - A card with nothing to add under its title is one line, not two.
//   - The header is T3's one row: search, then one icon that runs what the
//     extensions can start (new pack, drop preview, review) and manages them,
//     where T3 has new thread.
//   - Working, Sound Shelf and Settled sink to the base as slim rows and count
//     only while collapsed. Settled is capped at ten.
//   - Places stay above the list (T3 has no equivalent; a library does).
//     Saved searches are places, beside the collections they behave like.
//   - The footer is the undo window, the two things the inbox can make (a pack,
//     a drop preview) and Settings.
//
// Dotlight: the column is one inset panel; every row is a `.dl-list__row`, a
// status is a `Badge`, a count is mono at `--dl-text-4`, and a live job or a
// running scan is a pulsing dot.

import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import {
  Badge,
  Button,
  Card,
  Divider,
  Icon,
  IconButton,
  Text,
  TextField,
  cx,
} from "@/components/dotlight";
import type { IconName } from "@/components/dotlight";

import { filterAssets } from "../v3-redesign/components/library-sidebar";
import { COLLECTIONS, formatClock, type Asset, type RunTool } from "../v3-redesign/fixtures";
import { tagsFor, type InboxApi } from "../v3-redesign/use-inbox";
import { acceptPending, weakestFirst } from "../v6-redesign/dropdown/column";
import { pendingCount, type TagFile, type TagRunApi } from "../sidebar/auto-tag/tag-model";
import { cap } from "../sidebar-v7/shell";
import { ConfirmInline } from "./confirm";
import { assetColour } from "./tag-colour";
import { SMART_COLLECTIONS, approved, type Extension } from "../v8-redesign/extensions";
import type { CollectionDef, OrganizeTab } from "./organize";
import {
  AssetGlyph,
  DetailLine,
  IconGlyph,
  ShelfRow,
  TONE_COLOR,
  TailRow,
  buildShelves,
  runItem,
  type Act,
  type Item,
  type Line,
  type Tone,
} from "./shelves";
import { PlaceRow, SectionHead, TagDetail, TagRow, fileStatus, type Main } from "./sidebar";

const OFF = -1;
/** Past this many hand-backs, an extension gets one card that counts them. */
const DIGEST_OVER = 3;
/** Rows an opened digest shows before "Show N more". */
const DIGEST_ROWS = 5;
/** T3's settled tail: ten, then the rest on request. */
const SETTLED_VISIBLE = 10;

/** What a card is filed under: an extension, or the library itself. */
export type Source = { id: string; name: string; icon: IconName };

const LIBRARY: Source = { id: "library", name: "Library", icon: "apps" };

/** The tool each job belongs to, so its hand-back lands under the right card. */
const TOOL_SOURCE: Record<RunTool, string> = {
  Scan: "library",
  "Auto Tag": "auto-tag",
  "Make pack": "make-pack",
  "Folder janitor": "folder-janitor",
};

/** dotlight's glyph for each bundled extension. */
export const SOURCE_GLYPH: Record<string, IconName> = {
  library: "apps",
  "auto-tag": "sparkle",
  "sound-shelf": "music",
  "smart-collections": "search",
  "make-pack": "box",
  "folder-janitor": "trash",
  "drop-rules": "upload",
  "library-gatherer": "download",
};

/** The shelf contract's tones in dotlight's five names. */
const SHELF_TONE: Record<string, Tone> = {
  info: "info",
  warn: "warn",
  danger: "danger",
  success: "success",
  muted: "muted",
};

/** The word a verb leaves behind in Settled. */
const PAST: Record<string, string> = {
  remove: "Removed",
  keep: "Kept",
  gather: "Gathered",
  dismiss: "Dismissed",
};

export type Entry = {
  key: string;
  source: Source;
  name: string;
  status: { tone: Tone; label: string; icon: IconName };
  meta?: string;
  aside?: string;
  /** The first verb is the card's yes and carries its word. */
  verbs: (Act & { word?: string })[];
  lines: Line[];
  /** A digest's rows, shown in place of detail lines when the card opens. */
  body?: ReactNode;
  file?: TagFile;
  rank: number;
};

/** The card's yes is one word; the full label stays as its accessible name. */
const WORD: Record<string, string> = { remove: "Remove", gather: "Gather" };

const valueOf = (item: Item, id: string) => item.lines.find((line) => line.id === id)?.value;

const sourceOfExt = (ext: Extension): Source => ({
  id: ext.id,
  name: ext.name,
  icon: SOURCE_GLYPH[ext.id] ?? "apps",
});

// --- Rows ------------------------------------------------------------------

export function ShelfCard({
  entry,
  open,
  active,
  onOpen,
  detail,
  tabIndex = OFF,
}: {
  entry: Entry;
  open: boolean;
  active: boolean;
  onOpen: () => void;
  detail: ReactNode;
  /** The column walks its rows with the arrows; elsewhere a card is a tab stop. */
  tabIndex?: number;
}) {
  const [asking, setAsking] = useState<Act | null>(null);
  const [yes, ...rest] = entry.verbs;
  const press = (act: Act) => (act.confirm ? setAsking(act) : act.run());

  return (
    <li
      className={cx("dl-list__item", "v8d-col-card")}
      data-open={open ? "true" : undefined}
      data-active={active ? "true" : undefined}
      data-asking={asking ? "true" : undefined}
    >
      <button
        type="button"
        className="dl-list__row v8d-col-card-main"
        data-nav
        tabIndex={tabIndex}
        aria-expanded={open}
        aria-current={active ? "true" : undefined}
        onClick={onOpen}
      >
        <span className="v8d-col-card-top">
          <span className="v8d-col-slot" aria-hidden>
            <Icon name={entry.source.icon} size={14} />
          </span>
          <Text size="xs" weight="medium" truncate tone="muted" className="v8d-col-source">
            {entry.source.name}
          </Text>
          {open || asking ? null : (
            <span className="v8d-col-tail">
              <Badge
                color={TONE_COLOR[entry.status.tone]}
                variant={entry.status.tone === "muted" ? "outline" : "soft"}
              >
                <Icon name={entry.status.icon} size={11} />
                {entry.status.label}
              </Badge>
            </span>
          )}
        </span>
        <Text
          size="md"
          weight="semibold"
          truncate
          tone="primary"
          className="v8d-col-name v8d-col-card-title"
        >
          {entry.name}
        </Text>
        {entry.meta || entry.aside ? (
          <span className="v8d-col-card-aside">
            {entry.meta ? (
              <Text size="xs" tone="faint" truncate className="v8d-col-meta">
                {entry.meta}
              </Text>
            ) : null}
            {entry.aside ? (
              <Text size="xs" tone="faint" truncate>
                {entry.aside}
              </Text>
            ) : null}
          </span>
        ) : null}
      </button>

      {entry.verbs.length > 0 ? (
        <span className="v8d-col-acts v8d-col-card-acts">
          {asking ? (
            <ConfirmInline
              verb={asking.confirm ?? asking.label}
              destructive={Boolean(asking.destructive)}
              onCancel={() => setAsking(null)}
              onConfirm={() => {
                const act = asking;
                setAsking(null);
                act.run();
              }}
            />
          ) : (
            <>
              {rest.map((act) => (
                <IconButton
                  key={act.id}
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`${act.label} ${entry.name}`}
                  data-tip={act.label}
                  icon={<Icon name={act.icon} size={14} />}
                  onClick={() => press(act)}
                />
              ))}
              {yes ? (
                <Button
                  type="button"
                  size="sm"
                  variant="soft"
                  aria-label={`${yes.label} ${entry.name}`}
                  data-tip={yes.label}
                  icon={<Icon name={yes.icon} size={13} />}
                  onClick={() => press(yes)}
                >
                  {yes.word ?? WORD[yes.id] ?? yes.label}
                </Button>
              ) : null}
            </>
          )}
        </span>
      ) : null}

      {open ? <div className="v8d-col-card-body">{detail}</div> : null}
    </li>
  );
}

/** 32px: label, hairline, and the rows it hides only while it hides them. */
export function ShelfHead({
  label,
  count,
  open,
  onToggle,
  tabIndex = OFF,
}: {
  label: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  tabIndex?: number;
}) {
  return (
    <button
      type="button"
      className="dl-list__row v8d-col-head"
      data-nav
      tabIndex={tabIndex}
      aria-expanded={open}
      onClick={onToggle}
    >
      <Text size="xs" weight="medium" truncate tone="muted" className="v8d-col-head-label">
        {label}
      </Text>
      <span className="dl-divider v8d-col-rule" aria-hidden />
      {open || count === 0 ? null : (
        <Text size="xs" mono numeric tone="faint">
          {cap(count)}
        </Text>
      )}
      <Icon
        name="chevron-down"
        size={12}
        className="v8d-col-chev"
        style={{ transform: open ? undefined : "rotate(-90deg)" }}
      />
    </button>
  );
}

// --- The column ------------------------------------------------------------

export function Column({
  api,
  run,
  scope,
  main,
  extensions,
  allOpen,
  empty,
  collections,
  tagCount,
  organizeTab,
  onOrganize,
  onPlace,
  onTagFile,
  onAsset,
  onAudition,
  onSettings,
  onApprove,
  onMakePack,
  onDropPreview,
  tagColours,
}: {
  api: InboxApi;
  run: TagRunApi;
  scope: string;
  main: Main;
  extensions: Extension[];
  allOpen: boolean;
  empty: boolean;
  collections: CollectionDef[];
  tagCount: number;
  organizeTab: OrganizeTab;
  onOrganize: (tab: OrganizeTab) => void;
  onPlace: (scope: string) => void;
  onTagFile: (file: TagFile) => void;
  onAsset: (id: string) => void;
  onAudition: (asset: Asset) => void;
  onSettings: (section?: string) => void;
  onApprove: (id: string) => void;
  onMakePack: () => void;
  onDropPreview: () => void;
  /** Each tag's colour, from Organize; a sound's colour comes from it. */
  tagColours: Map<string, string | null>;
}) {
  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [moreTag, setMoreTag] = useState(false);
  const [collectionsOpen, setCollectionsOpen] = useState(allOpen);
  const [workingOpen, setWorkingOpen] = useState(true);
  const [shelfOpen, setShelfOpen] = useState(allOpen);
  const [settledOpen, setSettledOpen] = useState(allOpen);
  const [settledAll, setSettledAll] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [gone, setGone] = useState<string[]>([]);
  const [log, setLog] = useState<{ key: string; source: Source; name: string; label: string }[]>(
    [],
  );

  const columnRef = useRef<HTMLDivElement>(null);

  const shelves = useMemo(
    () =>
      buildShelves({
        api,
        colours: tagColours,
        gone: (key) => gone.includes(key),
        drop: (...keys) => setGone((current) => [...current, ...keys]),
        onAsset,
        onPlace,
        onAudition,
        onMakePack,
        onDropPreview,
      }),
    [api, gone, onAsset, onPlace, onAudition, onMakePack, onDropPreview],
  );

  // A menu with no backdrop: anything outside the header closes it.
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: PointerEvent) => {
      if ((event.target as HTMLElement | null)?.closest(".v8d-col-head-band")) return;
      setMenuOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menuOpen]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const rows = Array.from(columnRef.current?.querySelectorAll<HTMLElement>("[data-nav]") ?? []);
    const index = rows.indexOf(event.target as HTMLElement);
    if (index === -1) return;
    const next = rows[index + (event.key === "ArrowDown" ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  const isPlace = (key: string) => main === "library" && scope === key;
  const flip = (key: string) => setOpenKey((current) => (current === key ? null : key));
  const flipRow = (key: string) => setOpenRow((current) => (current === key ? null : key));
  const searching = query.trim().length > 0;
  // A folder route is not a queue: its inbox is empty by nature, not pending.
  const browsing =
    typeof window !== "undefined" && new URLSearchParams(window.location.search).has("browse");

  const slim = (prefix: string, item: Item) => {
    const key = `${prefix}:${item.id}`;
    return <ShelfRow key={key} item={item} open={openRow === key} onOpen={() => flipRow(key)} />;
  };

  // --- What the extensions hand back ---------------------------------------
  // Enabled and approved, as the host requires before anything renders.
  const sources: Source[] = [
    LIBRARY,
    ...extensions.filter((ext) => ext.enabled && approved(ext)).map(sourceOfExt),
  ];
  const sourceOf = (id: string) => sources.find((source) => source.id === id);

  /** Acting on a card settles it: the row leaves and its outcome is kept. */
  const settling = (source: Source, item: Item): Act[] =>
    item.acts.map((act) => ({
      ...act,
      run: () => {
        act.run();
        setLog((current) => [
          {
            key: `${source.id}:${item.id}`,
            source,
            name: item.name,
            label: PAST[act.id] ?? act.label,
          },
          ...current,
        ]);
      },
    }));

  const needs: Entry[] = [];
  const working: { source: Source; item: Item }[] = [];
  const live = api.liveVersion > 0;

  // Real v2 jobs, in the same shape the fixture runs used. Working shows the
  // live ones; Settled shows the terminal ones, newest first.
  const jobSource = (job: (typeof api.liveJobs)[number]): Source => {
    const extId = job.extensionId.replace(/-v2$/, "");
    const ext = extensions.find((candidate) => candidate.id === extId);
    return ext ? sourceOfExt(ext) : LIBRARY;
  };
  const jobItem = (job: (typeof api.liveJobs)[number], terminal: boolean): Item => {
    const extId = job.extensionId.replace(/-v2$/, "");
    const source = jobSource(job);
    const total = job.progress?.total ?? 0;
    const done = job.progress?.completed ?? 0;
    const status = terminal
      ? job.state === "succeeded"
        ? { tone: "success" as const, label: "Done" }
        : job.state === "failed"
          ? { tone: "danger" as const, label: "Failed" }
          : { tone: "muted" as const, label: "Stopped" }
      : { tone: "info" as const, label: "Running" };
    return {
      id: `job:${job.jobId}`,
      glyph: <IconGlyph icon={SOURCE_GLYPH[extId] ?? "apps"} />,
      name: job.commandId.split(".").pop()?.replace(/-/g, " ") ?? "job",
      time: total > 0 ? `${done} / ${total}` : undefined,
      status,
      acts: [],
      lines: [
        { id: "extension", name: source.name },
        { id: "command", name: job.commandId },
      ],
    };
  };
  const liveWorking = live
    ? api.liveJobs
        .filter((job) => job.state === "running" || job.state === "queued")
        .map((job) => ({ source: jobSource(job), item: jobItem(job, false) }))
    : [];
  const liveSettled = live
    ? api.liveJobs
        .filter((job) => job.state !== "running" && job.state !== "queued")
        .map((job) => ({ source: jobSource(job), item: jobItem(job, true) }))
    : [];

  if (!live) {
    for (const view of api.runs) {
      const source = sourceOf(TOOL_SOURCE[view.seed.tool]);
      const item = source ? runItem(api, view, [{ id: "what", name: view.seed.detail }]) : null;
      if (!source || !item) continue;
      if (view.state !== "failed") {
        working.push({ source, item: { ...item, name: view.seed.label } });
        continue;
      }
      needs.push({
        key: `${source.id}:${item.id}`,
        source,
        name: item.name,
        status: { tone: "danger", label: "Failed", icon: "warning" },
        meta: view.seed.failReason,
        aside: `${Math.round((view.progress / 100) * view.seed.total)} / ${view.seed.total}`,
        verbs: item.acts,
        lines: item.lines,
        rank: 0,
      });
    }
  }

  for (const ext of extensions) {
    if (!ext.enabled || approved(ext)) continue;
    const missing = ext.permissions.filter((permission) => !ext.granted.includes(permission));
    needs.push({
      key: `${ext.id}:approval`,
      source: sourceOfExt(ext),
      name: missing.length === 1 ? "1 permission to approve" : `${missing.length} permissions to approve`,
      status: { tone: "warn", label: "Approval", icon: "lock" },
      meta: missing.join(", "),
      verbs: [
        {
          id: "approve",
          icon: "check",
          label: "Approve",
          confirm: "Approve all",
          destructive: false,
          run: () => onApprove(ext.id),
        },
        {
          id: "manage",
          icon: "gear",
          label: "Open in Settings",
          run: () => onSettings("extensions"),
        },
      ],
      lines: missing.map((permission) => ({ id: permission, name: permission })),
      rank: 1,
    });
  }

  // The real shelves, one digest card each: the same anatomy the fixture
  // cards use, with every row coming from the extension that owns it.
  if (live) {
    const order = [
      ["make-pack", "packs", "muted", "Packs", 0],
      ["folder-janitor", "findings", "warn", "Review", 2],
      ["auto-tag", "tags to review", "muted", "Suggested", 3],
      ["library-gatherer", "sources", "muted", "New", 4],
      ["drop-rules", "drop rules", "muted", "Rules", 4],
    ] as const;
    for (const [id, noun, tone, label, rank] of order) {
      const ext = extensions.find((candidate) => candidate.id === id);
      if (!ext || !ext.enabled || !approved(ext)) continue;
      const shelf = api.liveShelves[`${id}-v2`];
      if (!shelf || shelf.items.length === 0) continue;
      const shelfItems = shelf.items;
      const source = sourceOfExt(ext);
      const rows = shelfItems.map((shelfItem): Item => {
        const status = shelfItem.status;
        return {
          id: shelfItem.id,
          glyph: <IconGlyph icon={SOURCE_GLYPH[id] ?? "apps"} />,
          name: shelfItem.label,
          status:
            status?.tone && status.label
              ? { tone: SHELF_TONE[status.tone] ?? "muted", label: status.label }
              : undefined,
          time: shelfItem.value,
          acts: [],
          lines: (shelfItem.lines ?? []).map((line) => ({
            id: line.id,
            name: line.label,
            value: line.value,
          })),
        };
      });
      const kinds = new Map<string, number>();
      for (const row of rows) {
        const kind = row.status?.label ?? "Other";
        kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      }
      const meta =
        id === "auto-tag"
          ? rows
              .slice(0, 3)
              .map((row) => row.name)
              .join(" · ")
          : [...kinds]
              .slice(0, 3)
              .map(([kind, count]) => `${count} ${kind.toLowerCase()}`)
              .join(" · ");
      needs.push({
        key: `${source.id}:shelf`,
        source,
        name: `${shelf.total} ${noun}`,
        status: { tone, label, icon: SOURCE_GLYPH[id] ?? "apps" },
        meta,
        verbs: [],
        lines: [],
        rank,
        body: (
          <div className="v8d-col-nest">
            <ul className="dl-list v8d-col-list">
              {rows.map((row) => slim(`${source.id}:shelf`, row))}
            </ul>
          </div>
        ),
      });
    }
  }

  const janitor = live ? undefined : sourceOf("folder-janitor");
  if (janitor) {
    const model = shelves["folder-janitor"];
    const findings = model.items.map((item) => ({ ...item, acts: settling(janitor, item) }));
    if (findings.length > DIGEST_OVER && !searching) {
      const kinds = new Map<string, number>();
      for (const item of findings) {
        const kind = item.status?.label ?? "Other";
        kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      }
      needs.push({
        key: `${janitor.id}:digest`,
        source: janitor,
        name: `${findings.length} findings`,
        status: { tone: "warn", label: "Review", icon: "warning" },
        meta: [...kinds].map(([kind, count]) => `${count} ${kind.toLowerCase()}`).join(" · "),
        verbs: model.tail ? [{ ...model.tail, word: "Remove all" }] : [],
        lines: [],
        rank: 2,
        body: (
          <div className="v8d-col-nest">
            <ul className="dl-list v8d-col-list">{findings.map((item) => slim(janitor.id, item))}</ul>
          </div>
        ),
      });
    } else {
      for (const item of findings) {
        const size = valueOf(item, "size");
        needs.push({
          key: `${janitor.id}:${item.id}`,
          source: janitor,
          name: item.name,
          status: { tone: "warn", label: item.status?.label ?? "Finding", icon: "warning" },
          meta: valueOf(item, "where"),
          aside: size && size !== "—" ? size : undefined,
          verbs: item.acts,
          lines: item.lines,
          rank: 2,
        });
      }
    }
  }

  const autoTag = live ? undefined : sourceOf("auto-tag");
  const digestTag = run.review.length > DIGEST_OVER && !searching;
  if (autoTag && digestTag) {
    const { confident, unsure, none } = run.tierCounts;
    const files = moreTag ? run.review : run.review.slice(0, DIGEST_ROWS);
    needs.push({
      key: `${autoTag.id}:digest`,
      source: autoTag,
      name: `${run.review.length} files to review`,
      status: { tone: "muted", label: "Suggested", icon: "sparkle" },
      meta: [
        confident > 0 ? `${confident} confident` : "",
        unsure > 0 ? `${unsure} unsure` : "",
        none > 0 ? `${none} no signal` : "",
      ]
        .filter(Boolean)
        .join(" · "),
      verbs:
        confident > 0
          ? [
              {
                id: "accept-confident",
                icon: "check",
                label: `Accept the ${confident} confident files`,
                word: `Accept ${confident}`,
                run: run.acceptAllConfident,
              },
            ]
          : [],
      lines: [],
      rank: 3,
      body: (
        <div className="v8d-col-nest">
          <ul className="dl-list v8d-col-list">
            {files.map((file) => (
              <TagRow
                key={file.key}
                run={run}
                file={file}
                open={openRow === `auto-tag:${file.key}`}
                colour={assetColour(tagsFor(file.asset, api.mods[file.asset.id]), tagColours)}
                onOpen={() => {
                  onTagFile(file);
                  flipRow(`auto-tag:${file.key}`);
                }}
              />
            ))}
          </ul>
          {run.review.length > files.length ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="v8d-col-more"
              data-nav
              tabIndex={OFF}
              onClick={() => setMoreTag(true)}
            >
              {`Show ${run.review.length - files.length} more`}
            </Button>
          ) : null}
        </div>
      ),
    });
  }
  if (autoTag && !digestTag) {
    for (const file of run.review) {
      const status = fileStatus(file);
      const pending = file.proposals.filter((proposal) => proposal.decision === "pending");
      needs.push({
        key: `${autoTag.id}:${file.key}`,
        source: autoTag,
        name: file.asset.filename,
        status: {
          // `Suggested` is never the selection; it reads in the quiet tone.
          tone: !status || status.tone === "info" ? "muted" : status.tone,
          label: status?.label ?? "Review",
          icon: file.asset.duplicateOf ? "document" : pending.length > 0 ? "sparkle" : "info",
        },
        meta: pending.map((proposal) => proposal.name).join(", ") || "No proposals",
        aside: formatClock(file.asset.durationSec),
        verbs: [
          ...(pendingCount(file) > 0 || file.proposals.length === 0
            ? [{ id: "accept", icon: "check" as const, label: "Accept", run: () => acceptPending(run, file) }]
            : []),
          { id: "reject", icon: "x" as const, label: "Reject", run: () => run.skipFile(file.key) },
        ],
        lines: [],
        file,
        rank: 3,
      });
    }
  }

  const gatherer = live ? undefined : sourceOf("library-gatherer");
  if (gatherer) {
    for (const item of shelves["library-gatherer"].items) {
      const dupes = valueOf(item, "dupes");
      needs.push({
        key: `${gatherer.id}:${item.id}`,
        source: gatherer,
        name: item.name,
        status: { tone: "muted", label: item.status?.label ?? "New", icon: "download" },
        meta: `Into ${valueOf(item, "into") ?? "the library"}`,
        aside: dupes && dupes !== "none" ? `${dupes.split(" ")[0]} dupes` : undefined,
        verbs: settling(gatherer, item),
        lines: item.lines,
        rank: 4,
      });
    }
  }

  // Priority, then the order each extension handed its rows back in. Nothing
  // re-sorts on its own, so settling a card never moves another under the pointer.
  needs.sort((a, b) => a.rank - b.rank);

  // --- Settled: outcomes, newest first -------------------------------------
  const settled: { source: Source; item: Item }[] = log.map((entry) => ({
    source: entry.source,
    item: {
      id: `log:${entry.key}`,
      glyph: <IconGlyph icon={entry.source.icon} />,
      name: entry.name,
      status: { tone: "muted", label: entry.label },
      acts: [],
      lines: [],
    },
  }));
  if (autoTag) {
    for (const file of [...run.accepted, ...run.skipped]) {
      settled.push({
        source: autoTag,
        item: {
          id: `tag:${file.key}`,
          glyph: (
            <AssetGlyph
              asset={file.asset}
              colour={assetColour(tagsFor(file.asset, api.mods[file.asset.id]), tagColours)}
            />
          ),
          name: file.asset.filename,
          status: { tone: "muted", label: file.state === "skipped" ? "Skipped" : "Accepted" },
          acts: [{ id: "reopen", icon: "rescan", label: "Reopen", run: () => run.reopenFile(file.key) }],
          lines: [],
          onSelect: () => onAsset(file.asset.id),
        },
      });
    }
  }
  for (const id of ["make-pack", "drop-rules"]) {
    const source = sourceOf(id);
    if (!source) continue;
    for (const item of shelves[id].items) {
      if (!item.id.startsWith("run:")) settled.push({ source, item });
    }
  }

  const soundShelf = live
    ? {
        id: "sound-shelf",
        items: (api.liveShelves["sound-shelf-v2"]?.items ?? []).map((shelfItem): Item => {
          const status = shelfItem.status;
          return {
            id: shelfItem.id,
            glyph: <IconGlyph icon={SOURCE_GLYPH["sound-shelf"] ?? "music"} />,
            name: shelfItem.label,
            status:
              status?.tone && status.label
                ? { tone: SHELF_TONE[status.tone] ?? "muted", label: status.label }
                : undefined,
            time: shelfItem.value,
            acts: [],
            lines: (shelfItem.lines ?? []).map((line) => ({
              id: line.id,
              name: line.label,
              value: line.value,
            })),
          };
        }),
      }
    : sourceOf("sound-shelf")
      ? shelves["sound-shelf"]
      : null;

  // --- Scope and search ------------------------------------------------------
  const needle = query.trim().toLowerCase();
  const matches = (...parts: (string | undefined)[]) =>
    !needle || parts.some((part) => part?.toLowerCase().includes(needle));

  const shownNeeds = needs.filter((entry) =>
    matches(entry.name, entry.source.name, entry.meta),
  );
  const shownWorking = (live ? liveWorking : working).filter((row) =>
    matches(row.item.name, row.source.name),
  );
  const shownShelf = soundShelf ? soundShelf.items.filter((item) => matches(item.name)) : [];
  const shownSettled = (live ? liveSettled : settled).filter((row) =>
    matches(row.item.name, row.source.name),
  );
  const settledRows = settledAll ? shownSettled : shownSettled.slice(0, SETTLED_VISIBLE);


  // What an extension can start, where T3 keeps "new thread".
  const makePack = sourceOf("make-pack");
  const dropRules = sourceOf("drop-rules");
  const starts: { id: string; icon: IconName; label: string; run: () => void }[] = [
    ...(makePack ? [{ id: "pack", icon: makePack.icon, label: "New pack…", run: onMakePack }] : []),
    ...(dropRules
      ? [{ id: "drop", icon: dropRules.icon, label: "Preview drop rules", run: onDropPreview }]
      : []),
    ...(autoTag && run.review.length > 0
      ? [
          {
            id: "review",
            icon: autoTag.icon,
            label: "Review Auto Tag",
            run: () => onTagFile(run.review[0]),
          },
        ]
      : []),
  ];

  const smart = live
    ? []
    : sourceOf("smart-collections")
      ? SMART_COLLECTIONS
      : [];

  return (
    <div className="v8d-col" ref={columnRef} onKeyDown={onKeyDown}>
      {empty ? null : (
        <header
          className="v8d-col-head-band"
          onKeyDown={(event) => {
            if (event.key === "Escape") setMenuOpen(false);
          }}
        >
          <TextField
            type="search"
            size="sm"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter inbox"
            aria-label="Filter the inbox"
            icon={<Icon name="search" size={13} />}
            className="v8d-col-search"
          />
          <IconButton
            type="button"
            size="sm"
            variant="ghost"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Extensions"
            data-tip="Extensions"
            icon={<Icon name="plus" size={15} />}
            onClick={() => setMenuOpen((open) => !open)}
          />

          {menuOpen ? (
            <Card variant="raised" className="v8d-col-menu">
              <div role="menu" aria-label="Extensions">
                {starts.map((start) => (
                  <button
                    key={start.id}
                    type="button"
                    role="menuitem"
                    className="dl-list__row v8d-col-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      start.run();
                    }}
                  >
                    <Icon name={start.icon} size={14} />
                    <span>{start.label}</span>
                  </button>
                ))}
                {starts.length > 0 ? <Divider /> : null}
                <button
                  type="button"
                  role="menuitem"
                  className="dl-list__row v8d-col-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onSettings("extensions");
                  }}
                >
                  <Icon name="gear" size={14} />
                  <span>Manage extensions</span>
                </button>
              </div>
            </Card>
          ) : null}
        </header>
      )}

      <div className="v8d-col-places" data-empty={empty ? "true" : undefined}>
        <ul className="dl-list v8d-col-list">
          <PlaceRow
            label="All files"
            icon="apps"
            count={empty ? 0 : api.liveTotal || api.assets.length}
            active={isPlace("all")}
            onSelect={() => onPlace("all")}
            tabIndex={0}
          />
          <PlaceRow
            label="Favorites"
            icon="heart"
            count={empty ? 0 : filterAssets(api.assets, api.mods, "favorites").length}
            active={isPlace("favorites")}
            onSelect={() => onPlace("favorites")}
          />
          {empty ? null : (
            <PlaceRow
              label="Tags"
              icon="tag"
              count={tagCount}
              active={main === "organize" && organizeTab === "tags"}
              onSelect={() => onOrganize("tags")}
            />
          )}
        </ul>

        {empty ? null : (
          <>
            <SectionHead
              label="Collections"
              open={collectionsOpen}
              onToggle={() => setCollectionsOpen((open) => !open)}
              onAdd={() => onOrganize("collections")}
              addLabel="Manage collections"
              addIcon="gear"
            />
            {collectionsOpen ? (
              <ul className="dl-list v8d-col-list">
                {collections
                  .filter((collection) => !collection.smart)
                  .map((collection) => {
                    const key = `collection:${collection.id}`;
                    const known = COLLECTIONS.some((item) => item.id === collection.id);
                    return (
                      <PlaceRow
                        key={key}
                        label={collection.name}
                        icon="folder"
                        tint={collection.color}
                        count={
                          known ? filterAssets(api.assets, api.mods, key).length : collection.count
                        }
                        active={isPlace(key)}
                        onSelect={() => onPlace(key)}
                      />
                    );
                  })}
                {smart.map((saved) => (
                  <PlaceRow
                    key={saved.id}
                    label={saved.name}
                    icon="sparkle"
                    count={api.assets.filter((asset) => asset.filename.includes(saved.query)).length}
                    active={isPlace(`smart:${saved.id}`)}
                    onSelect={() => onPlace(`smart:${saved.id}`)}
                  />
                ))}
              </ul>
            ) : null}
          </>
        )}
      </div>

      {empty ? null : (
        <>
          <Divider />
          <div className="v8d-col-inbox">
            <ul className="v8d-col-cards" aria-label="Inbox">
              {shownNeeds.map((entry) => {
                const file = entry.file;
                return (
                  <ShelfCard
                    key={entry.key}
                    entry={entry}
                    open={openKey === entry.key}
                    active={
                      main === "tag" &&
                      (file ? run.focusKey === file.key : entry.key === "auto-tag:digest")
                    }
                    onOpen={() => {
                      if (file) onTagFile(file);
                      flip(entry.key);
                    }}
                    detail={
                      entry.body ? (
                        entry.body
                      ) : file ? (
                        <TagDetail run={run} file={file} proposals={weakestFirst(file)} />
                      ) : (
                        <ul className="v8d-col-lines">
                          {entry.lines.map((line) => (
                            <DetailLine key={line.id} line={line} />
                          ))}
                        </ul>
                      )
                    }
                  />
                );
              })}
            </ul>
            {shownNeeds.length === 0 ? (
              <Text as="p" size="sm" tone="muted" className="v8d-col-empty">
                {needle ? "Nothing matches." : browsing ? "Nothing waiting." : "Nothing to review."}
              </Text>
            ) : null}
          </div>

          <div className="v8d-col-shelves">
            {shownWorking.length > 0 ? (
              <section>
                <ShelfHead
                  label="Working"
                  count={shownWorking.length}
                  open={workingOpen}
                  onToggle={() => setWorkingOpen((open) => !open)}
                />
                {workingOpen ? (
                  <ul className="dl-list v8d-col-list">
                    {shownWorking.map((row) => slim(`working:${row.source.id}`, row.item))}
                  </ul>
                ) : null}
              </section>
            ) : null}

            {shownShelf.length > 0 ? (
              <section>
                <ShelfHead
                  label="Sound Shelf"
                  count={shownShelf.length}
                  open={shelfOpen}
                  onToggle={() => setShelfOpen((open) => !open)}
                />
                {shelfOpen ? (
                  <>
                    <ul className="dl-list v8d-col-list">
                      {shownShelf.map((item) => slim("sound-shelf", item))}
                    </ul>
                    {soundShelf?.tail ? <TailRow act={soundShelf.tail} /> : null}
                  </>
                ) : null}
              </section>
            ) : null}

            {shownSettled.length > 0 ? (
              <section className="v8d-col-settled">
                <ShelfHead
                  label="Settled"
                  count={shownSettled.length}
                  open={settledOpen}
                  onToggle={() => setSettledOpen((open) => !open)}
                />
                {settledOpen ? (
                  <>
                    <ul className="dl-list v8d-col-list">
                      {settledRows.map((row) => slim(`settled:${row.source.id}`, row.item))}
                    </ul>
                    {shownSettled.length > settledRows.length ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="v8d-col-more"
                        data-nav
                        tabIndex={OFF}
                        onClick={() => setSettledAll(true)}
                      >
                        {`Show ${shownSettled.length - settledRows.length} more`}
                      </Button>
                    ) : null}
                  </>
                ) : null}
              </section>
            ) : null}

          </div>

          <Divider />
        </>
      )}

      <footer className="v8d-col-foot">
        {api.toast?.undoable ? (
          <span className="v8d-col-undo" role="status">
            <Text size="xs" truncate tone="faint" className="v8d-col-undo-text">
              {api.toast.text}
            </Text>
            <Button type="button" size="sm" variant="ghost" onClick={api.undoLast}>
              Undo
            </Button>
          </span>
        ) : run.canUndo ? (
          <Button type="button" size="sm" variant="ghost" onClick={run.undoLast}>
            Undo
          </Button>
        ) : null}
        <span className="v8d-col-grow" aria-hidden />
        {empty ? null : (
          <>
            {makePack ? (
              <IconButton
                type="button"
                size="sm"
                variant="ghost"
                aria-label="New pack…"
                data-tip="New pack…"
                icon={<Icon name={makePack.icon} size={15} />}
                onClick={onMakePack}
              />
            ) : null}
            {dropRules ? (
              <IconButton
                type="button"
                size="sm"
                variant="ghost"
                aria-label="Preview drop rules"
                data-tip="Preview drop rules"
                icon={<Icon name={dropRules.icon} size={15} />}
                onClick={onDropPreview}
              />
            ) : null}
          </>
        )}
        <IconButton
          type="button"
          size="sm"
          variant="ghost"
          aria-label="Settings"
          data-tip="Settings  Ctrl+,"
          icon={<Icon name="gear" size={15} />}
          onClick={() => onSettings()}
        />
      </footer>
    </div>
  );
}
