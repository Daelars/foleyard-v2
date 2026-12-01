"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`: the audition deck.
//
// v8's deck, re-drawn on dotlight. It is one raised, textured Card floating at
// the foot of the library, in three columns:
//
//   identity   the folder's accent as a dot clip, the filename, the path, tags
//   transport  previous, audition, next; the waveform as WaveClip, measured to
//              fill the strip, with the playhead and the scrub as DotSlider
//              under it; the clock
//   actions    loop, speed, gain, output and send as their values; the keeps
//              (favourite, shelf, more) and v8's fold chevron
//
// Behaviour is v8's: the same verbs, the same copies, the same layers (now
// dotlight Cards over a List), the pane's in/out handles on the waveform, the
// same double-click to fold, and Escape closing a layer without also dropping
// the file behind it. The accent is the file's, drawn only from the three
// colours the kit gives artwork: teal, violet, pink.

import { useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import {
  Badge,
  Button,
  Card,
  CardBody,
  Divider,
  DotChart,
  DotSlider,
  Icon,
  IconButton,
  Kbd,
  List,
  ListItem,
  Path,
  SegmentedControl,
  Stat,
  Switch,
  Text,
  type IconName,
} from "@/components/dotlight";

import { formatClock, type Asset } from "../v3-redesign/fixtures";
import { isFavorite, isOnShelf, tagsFor } from "../v3-redesign/use-inbox";
import {
  DEVICES,
  EXPORTS,
  GAINS,
  LOOPS,
  RATES,
  TARGETS,
  deviceName,
  gainLabel,
  targetName,
  type Audition,
  type StageProps,
} from "../v6-redesign/transport/kit";
import { BookmarkGlyph, Popover, StarGlyph } from "./bulk";
import { WaveClip } from "./wave";
import { assetColour } from "./tag-colour";

/** Twelve bars for a tile too small to hold the file's ninety-six peaks. */
function sparse(peaks: readonly number[], bars: number): number[] {
  if (peaks.length === 0) return [0.05];
  return Array.from({ length: bars }, (_, index) => {
    const at = Math.round((index / (bars - 1)) * (peaks.length - 1));
    return peaks[at] ?? 0;
  });
}

/** No skip, star, bookmark or ellipsis in the kit: 14px strokes of our own. */
function SkipGlyph({ back }: { back?: boolean }) {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden
      style={{ transform: back ? "rotate(180deg)" : undefined }}
    >
      <path d="M3.6 3.2v9.6l7-4.8Z" />
      <rect x="11.6" y="3.2" width="1.6" height="9.6" rx="0.7" />
    </svg>
  );
}

function EllipsisGlyph() {
  return (
    <svg width={14} height={14} viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <circle cx="3.4" cy="8" r="1.15" />
      <circle cx="8" cy="8" r="1.15" />
      <circle cx="12.6" cy="8" r="1.15" />
    </svg>
  );
}

const DEVICE_ICON: Record<string, IconName> = {
  studio: "cpu",
  headphones: "music",
  system: "memory",
};

const TARGET_ICON: Record<string, IconName> = {
  reaper: "apps",
  protools: "terminal",
  premiere: "film",
  finder: "folder",
};

function MenuLabel({ children }: { children: string }) {
  return (
    <Text as="p" tone="faint" size="xs" weight="medium" className="v8d-tr-menu__label">
      {children}
    </Text>
  );
}

/** A row in a layer: the kit's list item with a check where the value is set. */
function Choice({
  label,
  description,
  selected,
  kbd,
  icon,
  color,
  onClick,
}: {
  label: string;
  description?: string;
  selected?: boolean;
  kbd?: string;
  icon?: IconName;
  color?: "blue" | "slate";
  onClick: () => void;
}) {
  return (
    <ListItem
      label={label}
      description={description}
      icon={icon ? <Icon name={icon} size={14} /> : undefined}
      color={icon ? color : undefined}
      onClick={onClick}
      trailing={
        selected ? <Icon name="check" size={13} color="blue" /> : kbd ? <Kbd>{kbd}</Kbd> : undefined
      }
    />
  );
}

function SpeedMenu({ audition, onDone }: { audition: Audition; onDone: () => void }) {
  return (
    <>
      <MenuLabel>Speed</MenuLabel>
      <List>
        {RATES.map((entry, index) => (
          <Choice
            key={entry.value}
            label={entry.name}
            description={entry.sub}
            kbd={`Ctrl+${index + 1}`}
            selected={audition.rate === entry.value}
            onClick={() => {
              audition.setRate(entry.value);
              onDone();
            }}
          />
        ))}
      </List>
    </>
  );
}

function LoopMenu({
  audition,
  allowRegion,
  onDone,
}: {
  audition: Audition;
  allowRegion: boolean;
  onDone: () => void;
}) {
  return (
    <>
      <MenuLabel>Loop</MenuLabel>
      <List>
        {LOOPS.filter((entry) => allowRegion || entry.value !== "region").map((entry) => (
          <Choice
            key={entry.value}
            label={entry.name}
            description={entry.value === "region" ? "keep the trimmed range" : entry.sub}
            kbd={entry.value === "file" ? "L" : entry.value === "region" ? "⇧L" : undefined}
            selected={audition.loop === entry.value}
            onClick={() => {
              audition.setLoop(entry.value);
              onDone();
            }}
          />
        ))}
      </List>
    </>
  );
}

function GainMenu({ audition, onDone }: { audition: Audition; onDone: () => void }) {
  return (
    <>
      <MenuLabel>Gain</MenuLabel>
      <List>
        {GAINS.map((entry) => (
          <Choice
            key={entry.value}
            label={entry.name}
            description={entry.sub}
            selected={!audition.normalised && audition.gainDb === entry.value}
            onClick={() => {
              audition.setGain(entry.value);
              onDone();
            }}
          />
        ))}
        <Choice
          label="Normalise"
          description="−23 LUFS · peak −1.2 dB"
          selected={audition.normalised}
          onClick={() => {
            audition.setNormalised(true);
            onDone();
          }}
        />
      </List>
    </>
  );
}

function OutputMenu({ audition, onDone }: { audition: Audition; onDone: () => void }) {
  return (
    <>
      <MenuLabel>Output</MenuLabel>
      <List>
        {DEVICES.map((entry) => (
          <Choice
            key={entry.id}
            label={entry.name}
            description={entry.sub}
            icon={DEVICE_ICON[entry.id]}
            color="slate"
            selected={audition.device === entry.id}
            onClick={() => {
              audition.setDevice(entry.id);
              onDone();
            }}
          />
        ))}
      </List>
    </>
  );
}

function SendMenu({ audition, onDone }: { audition: Audition; onDone: () => void }) {
  return (
    <>
      <MenuLabel>Send to</MenuLabel>
      <List>
        {TARGETS.map((entry) => (
          <Choice
            key={entry.id}
            label={entry.name}
            description={entry.sub}
            icon={TARGET_ICON[entry.id]}
            color="slate"
            selected={audition.target === entry.id}
            onClick={() => audition.setTarget(entry.id)}
          />
        ))}
      </List>
      <Divider />
      <MenuLabel>Deliver</MenuLabel>
      <List>
        <ListItem
          icon={<Icon name="arrow-up-right" size={14} />}
          color="blue"
          label="Send now"
          description={`${targetName(audition.target)} · ${audition.exportAs}`}
          trailing={<Kbd>⏎</Kbd>}
          onClick={() => {
            audition.send();
            onDone();
          }}
        />
      </List>
      <div className="v8d-tr-menu__foot">
        <SegmentedControl
          size="sm"
          aria-label="Format"
          value={audition.exportAs}
          onChange={audition.setExportAs}
          options={EXPORTS.map((format) => ({ value: format, label: format }))}
        />
      </div>
    </>
  );
}

function MoreMenu({
  volume,
  onVolume,
  autoplay,
  onAutoplay,
  keeps,
}: {
  volume: number;
  onVolume: (next: number) => void;
  autoplay: boolean;
  onAutoplay: () => void;
  /** The folded player has no keeps on its line, so they live here. */
  keeps?: {
    shelved: boolean;
    favorite: boolean;
    onShelve: () => void;
    onFavorite: () => void;
  };
}) {
  return (
    <>
      <div className="v8d-tr-menu__volume">
        <div className="v8d-tr-menu__volumehead">
          <Text size="sm" tone="secondary">
            Volume
          </Text>
          <Stat value={volume} size="sm" />
        </div>
        <DotSlider value={volume} onChange={onVolume} color="slate" height={18} aria-label="Volume" />
      </div>
      <Divider />
      <div className="v8d-tr-menu__toggle">
        <Switch
          checked={autoplay}
          onChange={onAutoplay}
          label="Autoplay"
          description="next sound when one ends"
          color="blue"
        />
      </div>
      {keeps ? (
        <>
          <Divider />
          <List role="none">
            <ListItem
              label={keeps.favorite ? "Unfavourite" : "Favourite"}
              icon={<StarGlyph on={keeps.favorite} />}
              trailing={<Kbd>F</Kbd>}
              onClick={keeps.onFavorite}
            />
            <ListItem
              label={keeps.shelved ? "Remove from shelf" : "Add to shelf"}
              icon={<BookmarkGlyph on={keeps.shelved} />}
              trailing={<Kbd>S</Kbd>}
              onClick={keeps.onShelve}
            />
          </List>
        </>
      ) : null}
    </>
  );
}

/**
 * The pane's in and out points on the deck's waveform. Drag, or arrow keys for
 * a tenth of a second (a second with Shift). The same handles as v8, so the
 * region set in the pane is the region here.
 */
function Region({
  duration,
  inPoint,
  outPoint,
  looping,
  onRegion,
}: {
  duration: number;
  inPoint: number;
  outPoint: number;
  looping: boolean;
  onRegion: (next: { inPoint: number; outPoint: number }) => void;
}) {
  const [drag, setDrag] = useState<{ edge: "in" | "out"; other: number } | null>(null);
  const box = useRef<HTMLSpanElement>(null);

  const secondsAt = (clientX: number) => {
    const rect = box.current?.parentElement?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * duration;
  };

  const start = (edge: "in" | "out", other: number) => {
    setDrag({ edge, other });
    const move = (event: PointerEvent) => {
      const seconds = secondsAt(event.clientX);
      onRegion(
        edge === "in"
          ? { inPoint: Math.min(seconds, other - 0.1), outPoint: other }
          : { inPoint: other, outPoint: Math.max(seconds, other + 0.1) },
      );
    };
    const stop = () => {
      setDrag(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };

  const inPct = Math.min(100, Math.max(0, (inPoint / duration) * 100));
  const outPct = Math.min(100, Math.max(inPct, (outPoint / duration) * 100));

  const handle = (edge: "in" | "out") => ({
    className: "v8d-tr-handle",
    "data-edge": edge,
    "data-drag": drag?.edge === edge ? "true" : undefined,
    style: { left: `${edge === "in" ? inPct : outPct}%` },
    role: "slider",
    tabIndex: 0,
    "aria-label": edge === "in" ? "In point" : "Out point",
    "aria-orientation": "horizontal" as const,
    "aria-valuemin": 0,
    "aria-valuemax": duration,
    "aria-valuenow": Math.round((edge === "in" ? inPoint : outPoint) * 10) / 10,
    "aria-valuetext": formatClock(edge === "in" ? inPoint : outPoint),
    onPointerDown: (event: ReactPointerEvent<HTMLSpanElement>) => {
      event.preventDefault();
      event.currentTarget.focus();
      start(edge, edge === "in" ? outPoint : inPoint);
    },
    onDoubleClick: (event: { stopPropagation: () => void }) => event.stopPropagation(),
    onKeyDown: (event: ReactKeyboardEvent<HTMLSpanElement>) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const step = (event.shiftKey ? 1 : 0.1) * (event.key === "ArrowLeft" ? -1 : 1);
      onRegion(
        edge === "in" ? { inPoint: inPoint + step, outPoint } : { inPoint, outPoint: outPoint + step },
      );
    },
  });

  return (
    <>
      <span ref={box} className="v8d-tr-shade" style={{ left: 0, width: `${inPct}%` }} aria-hidden />
      <span
        className="v8d-tr-shade"
        style={{ left: `${outPct}%`, right: 0 }}
        aria-hidden
      />
      {looping ? (
        <span
          className="v8d-tr-looprange"
          style={{ left: `${inPct}%`, width: `${outPct - inPct}%` }}
          aria-hidden
        />
      ) : null}
      <span {...handle("in")} />
      <span {...handle("out")} />
    </>
  );
}

export function Transport({
  asset,
  playback,
  audition,
  api,
  mode,
  onMode,
  onToggle,
  onSeek,
  onOpen,
  work,
  workId,
  onStep,
  tagColours,
  // The dock, sled, sleeve and cassette decks are v8's own history; page.tsx
  // never asks for them here, so every deck is this one.
}: StageProps & {
  /** The file `work` holds the region of; the deck draws it only for that file. */
  workId?: string;
  /** The colour each tag was given in Organize; a sound's colour comes from it. */
  tagColours: Map<string, string | null>;
  /** Previous or next in the list being shown. */
  onStep?: (delta: 1 | -1) => void;
  /** One fixed deck, no state-dependent resizing. */
  variant?: "deck" | "dock" | "sled" | "cassette" | "sleeve";
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [autoplay, setAutoplay] = useState(false);
  const [volume, setVolume] = useState(72);
  const close = () => setOpen(null);
  const flip = (id: string) => setOpen((current) => (current === id ? null : id));

  const mods = api.mods[asset?.id ?? ""];
  const attached = asset ? tagsFor(asset, mods).map((tag) => tag.name) : [];
  const favorite = asset ? isFavorite(asset, mods) : false;
  const shelved = asset ? isOnShelf(asset, mods) : false;

  const isThis = Boolean(asset && playback.id === asset.id);
  const playing = isThis && playback.playing;
  const position = isThis ? playback.position : 0;
  const duration = asset?.durationSec ?? 0;
  const progress = duration > 0 ? Math.min(1, position / duration) : 0;
  const accent = asset ? assetColour(tagsFor(asset, mods), tagColours) : "slate";
  const loopOn = audition.loop !== "off";
  const loopName = LOOPS.find((entry) => entry.value === audition.loop)?.name ?? "Loop";
  const rate = RATES.find((entry) => entry.value === audition.rate)?.name ?? "1.00×";
  const regional = Boolean(asset && workId === asset.id);
  const trimmed = regional && (work.inPoint > 0.01 || work.outPoint < work.duration - 0.01);

  const tile = useMemo(() => sparse(asset?.peaks ?? [], 12), [asset]);

  const shelve = () => asset && api.patchAsset(asset.id, { onShelf: !shelved });
  const favourite = () => asset && api.patchAsset(asset.id, { favorite: !favorite });

  const play = (
    <IconButton
      size="md"
      variant="solid"
      aria-label={playing ? "Pause" : "Audition"}
      data-tip={playing ? "Pause" : "Audition"}
      disabled={!asset}
      icon={<Icon name={playing ? "pause" : "play"} size={14} />}
      onClick={onToggle}
    />
  );

  const clock = (
    <span className="v8d-tr-clock">
      {asset ? (
        <>
          <Text mono numeric size="xs" weight="medium">
            {formatClock(position)}
          </Text>
          <Text mono size="xs" tone="faint">
            /
          </Text>
          <Text mono numeric size="xs" tone="muted">
            {formatClock(duration)}
          </Text>
        </>
      ) : (
        <Text mono size="xs" tone="muted">
          —
        </Text>
      )}
    </span>
  );

  const ident = (
    <button
      type="button"
      className="v8d-tr-open"
      data-tip={asset ? `Open ${asset.filename}` : undefined}
      disabled={!asset}
      onClick={() => asset && onOpen(asset.id)}
    >
      <Text as="span" size="md" weight="semibold" truncate className="v8d-tr-name">
        {asset?.displayName ?? asset?.filename ?? "No sound selected"}
      </Text>
      <Path>{asset ? asset.folderLabel ?? asset.folder : "—"}</Path>
      {attached.length > 0 ? (
        <span className="v8d-tr-tags">
          {attached.slice(0, 2).map((tag) => (
            <Badge key={tag} variant="outline">
              {`#${tag}`}
            </Badge>
          ))}
          {attached.length > 2 ? (
            <Text tone="faint" size="xs" numeric>
              {`+${attached.length - 2}`}
            </Text>
          ) : null}
        </span>
      ) : null}
    </button>
  );

  const favourites = (
    <IconButton
      size="md"
      variant={favorite ? "soft" : "ghost"}
      aria-label={favorite ? "Unfavourite" : "Favourite"}
      data-tip={favorite ? "Unfavourite" : "Favourite"}
      aria-pressed={favorite}
      disabled={!asset}
      icon={<StarGlyph on={favorite} />}
      onClick={favourite}
    />
  );

  const shelf = (
    <IconButton
      size="md"
      variant={shelved ? "soft" : "ghost"}
      aria-label={shelved ? "Remove from shelf" : "Add to shelf"}
      data-tip={shelved ? "Remove from shelf" : "Add to shelf"}
      aria-pressed={shelved}
      disabled={!asset}
      icon={<BookmarkGlyph on={shelved} />}
      onClick={shelve}
    />
  );

  const more = (label: string) => (
    <span className="v8d-tr-anchor" data-v8d-trigger="true">
      <IconButton
        size="md"
        variant="ghost"
        aria-label={label}
        data-tip={label}
        aria-haspopup="dialog"
        aria-expanded={open === "more"}
        icon={<EllipsisGlyph />}
        onClick={() => flip("more")}
      />
      {open === "more" ? (
        <Popover label={label} align="end" width={252} onClose={close}>
          <MoreMenu
            volume={volume}
            onVolume={setVolume}
            autoplay={autoplay}
            onAutoplay={() => setAutoplay((on) => !on)}
            keeps={
              mode === "small"
                ? { shelved, favorite, onShelve: shelve, onFavorite: favourite }
                : undefined
            }
          />
        </Popover>
      ) : null}
    </span>
  );

  const send = (
    <span className="v8d-tr-anchor" data-v8d-trigger="true">
      <IconButton
        size="md"
        variant={audition.sentAt ? "soft" : "ghost"}
        aria-label={audition.sentAt ? "Sent" : `Send to ${targetName(audition.target)}`}
        data-tip={audition.sentAt ? "Sent" : `Send to ${targetName(audition.target)}`}
        aria-haspopup="dialog"
        aria-expanded={open === "send"}
        disabled={!asset}
        icon={<Icon name={audition.sentAt ? "check" : "arrow-up-right"} size={14} />}
        onClick={() => flip("send")}
      />
      {open === "send" && asset ? (
        <Popover label="Send" align="end" width={288} onClose={close}>
          <SendMenu audition={audition} onDone={close} />
        </Popover>
      ) : null}
    </span>
  );

  const fold = (
    <IconButton
      size="md"
      variant="ghost"
      aria-label={mode === "full" ? "Fold the player" : "Unfold the player"}
      data-tip={mode === "full" ? "Fold" : "Unfold"}
      icon={
        <Icon
          name="chevron-down"
          size={14}
          style={{ transform: mode === "full" ? undefined : "rotate(180deg)" }}
        />
      }
      onClick={() => onMode(mode === "full" ? "small" : "full")}
    />
  );

  if (mode === "small") {
    return (
      <Card
        variant="raised"
        textured
        className="v8d-tr-deck"
        data-mode="small"
        data-empty={asset ? undefined : "true"}
        onDoubleClick={() => onMode("full")}
      >
        <CardBody className="v8d-tr-pill">
          <span className="v8d-tr-tile" data-small="true" aria-hidden>
            {asset ? (
              <DotChart
                data={tile}
                max={1}
                color={accent}
                height={22}
                dot={2}
                gap={1.5}
                glow={0.6}
              />
            ) : null}
          </span>
          {ident}
          {clock}
          {send}
          {more("Player settings")}
          {fold}
          {play}
        </CardBody>
      </Card>
    );
  }

  return (
    <Card
      variant="raised"
      textured
      className="v8d-tr-deck"
      data-mode="full"
      data-playing={playing ? "true" : undefined}
      data-empty={asset ? undefined : "true"}
      onDoubleClick={() => onMode("small")}
    >
            <CardBody className="v8d-tr-deck__body">
        <div className="v8d-tr-deck__top">
          <div className="v8d-tr-deck__keys">
            <IconButton
              size="md"
              variant="ghost"
              aria-label="Previous sound"
              data-tip="Previous"
              disabled={!asset || !onStep}
              icon={<SkipGlyph back />}
              onClick={() => onStep?.(-1)}
            />
            {play}
            <IconButton
              size="md"
              variant="ghost"
              aria-label="Next sound"
              data-tip="Next"
              disabled={!asset || !onStep}
              icon={<SkipGlyph />}
              onClick={() => onStep?.(1)}
            />
          </div>

          {ident}

          <div className="v8d-tr-deck__verbs">
            <span className="v8d-tr-anchor" data-v8d-trigger="true">
              <Button
                size="sm"
                variant={loopOn ? "soft" : "ghost"}
                icon={<Icon name="rescan" size={13} />}
                iconRight={<Icon name="chevron-down" size={10} />}
                aria-pressed={loopOn}
                aria-haspopup="dialog"
                aria-expanded={open === "loop"}
                disabled={!asset}
                onClick={() => flip("loop")}
              >
                {loopOn ? loopName : "Loop"}
              </Button>
              {open === "loop" ? (
                <Popover label="Loop" align="end" width={240} onClose={close}>
                  <LoopMenu audition={audition} allowRegion={regional} onDone={close} />
                </Popover>
              ) : null}
            </span>

            <span className="v8d-tr-anchor" data-v8d-trigger="true">
              <Button
                size="sm"
                variant={audition.rate !== 1 ? "soft" : "ghost"}
                icon={<Icon name="clock" size={13} />}
                iconRight={<Icon name="chevron-down" size={10} />}
                aria-haspopup="dialog"
                aria-expanded={open === "speed"}
                disabled={!asset}
                onClick={() => flip("speed")}
              >
                {rate}
              </Button>
              {open === "speed" ? (
                <Popover label="Speed" align="end" width={240} onClose={close}>
                  <SpeedMenu audition={audition} onDone={close} />
                </Popover>
              ) : null}
            </span>

            <span className="v8d-tr-anchor" data-v8d-trigger="true">
              <Button
                size="sm"
                variant={audition.normalised || audition.gainDb !== 0 ? "soft" : "ghost"}
                icon={<Icon name="bolt" size={13} />}
                iconRight={<Icon name="chevron-down" size={10} />}
                aria-haspopup="dialog"
                aria-expanded={open === "gain"}
                disabled={!asset}
                onClick={() => flip("gain")}
              >
                {gainLabel(audition)}
              </Button>
              {open === "gain" ? (
                <Popover label="Gain" align="end" width={256} onClose={close}>
                  <GainMenu audition={audition} onDone={close} />
                </Popover>
              ) : null}
            </span>

            <span className="v8d-tr-anchor" data-v8d-trigger="true">
              <Button
                size="sm"
                variant="ghost"
                icon={<Icon name={DEVICE_ICON[audition.device] ?? "cpu"} size={13} />}
                iconRight={<Icon name="chevron-down" size={10} />}
                aria-haspopup="dialog"
                aria-expanded={open === "output"}
                onClick={() => flip("output")}
              >
                {deviceName(audition.device)}
              </Button>
              {open === "output" ? (
                <Popover label="Output" align="end" width={272} onClose={close}>
                  <OutputMenu audition={audition} onDone={close} />
                </Popover>
              ) : null}
            </span>

            <span className="v8d-tr-rule" aria-hidden />

            <span className="v8d-tr-anchor" data-v8d-trigger="true">
              <Button
                size="sm"
                variant={audition.sentAt ? "soft" : "ghost"}
                icon={<Icon name={audition.sentAt ? "check" : "arrow-up-right"} size={13} />}
                iconRight={<Icon name="chevron-down" size={10} />}
                aria-haspopup="dialog"
                aria-expanded={open === "send"}
                disabled={!asset}
                onClick={() => flip("send")}
              >
                {targetName(audition.target)}
              </Button>
              {open === "send" && asset ? (
                <Popover label="Send" align="end" width={288} onClose={close}>
                  <SendMenu audition={audition} onDone={close} />
                </Popover>
              ) : null}
            </span>
          </div>

          <span className="v8d-tr-deck__pins">
            {favourites}
            {shelf}
          </span>

          {more("More")}
          {fold}
        </div>

        <div className="v8d-tr-strip" data-accent={accent}>
          <div className="v8d-tr-strip__plot">
            {asset ? (
              <>
                <WaveClip
                  peaks={asset.peaks}
                  color={accent}
                  height={36}
                  glow={0.9}
                  label="Waveform"
                  tip={(at) => formatClock(at * duration)}
                />
                {regional ? (
                  <Region
                    duration={work.duration}
                    inPoint={work.inPoint}
                    outPoint={work.outPoint}
                    looping={trimmed && (audition.loop === "region" || work.loop)}
                    onRegion={work.setRegion}
                  />
                ) : null}
              </>
            ) : null}
            <DotSlider
              min={0}
              max={1000}
              step={4}
              height={10}
              color={accent}
              disabled={!asset}
              value={Math.round(progress * 1000)}
              onChange={(next) => onSeek(next / 1000)}
              aria-label="Scrub the player"
            />
          </div>
          {clock}
        </div>
      </CardBody>
    </Card>
  );
}
