"use client";

// PROTOTYPE ONLY — the settle outcome menu, shared by the row overflow and the
// dossier action bar. Settling is a recorded human decision: it leaves the
// queue with an outcome and an in-session undo.

import {
  Bookmark,
  Check,
  Clock,
  Folder,
  Heart,
  Tag,
  Waves,
  X,
} from "lucide-react";

import { COLLECTIONS, type Outcome } from "../fixtures";
import { Menu, MenuItem, MenuLabel, SNOOZE_PRESETS } from "./ui";

export function SettleMenu({
  open,
  onClose,
  onPick,
  suggestions,
  run = false,
  align = "start",
}: {
  open: boolean;
  onClose: () => void;
  onPick: (outcome: Outcome, detail?: string) => void;
  suggestions: string[];
  run?: boolean;
  align?: "start" | "end";
}) {
  const pick = (outcome: Outcome, detail?: string) => {
    onPick(outcome, detail);
    onClose();
  };

  if (run) {
    return (
      <Menu open={open} onClose={onClose} label="Settle failed run" align={align}>
        <MenuLabel>Record a decision</MenuLabel>
        <MenuItem
          icon={<Check />}
          label="Keep"
          hint="S"
          description="Acknowledged; the next run may try again"
          onSelect={() => pick("kept")}
        />
        <MenuItem
          icon={<X />}
          label="Dismiss"
          hint="X"
          description="Ignore this failure"
          onSelect={() => pick("dismissed")}
        />
        <div className="fy-menu-note">
          Retrying re-queues the run and clears this row from Needs you. Runs
          settle as Kept or Dismissed, never silently.
        </div>
      </Menu>
    );
  }

  return (
    <Menu open={open} onClose={onClose} label="Settle sound" align={align}>
      <MenuLabel>Record a decision</MenuLabel>
      <MenuItem
        icon={<Bookmark />}
        label="Shelve"
        hint="S"
        description="Send to the Sound Shelf · the maybe pile"
        onSelect={() => pick("shelved")}
      />
      <MenuItem
        icon={<Heart />}
        label="Favorite"
        hint="F"
        description="Mark it good and keep it in the library"
        onSelect={() => pick("favorited")}
      />
      <MenuItem
        icon={<Tag />}
        label="Apply suggested tag"
        hint="T"
        description={
          suggestions.length > 0
            ? suggestions.map((tag) => `#${tag}`).join("  ")
            : "No suggestions on this row"
        }
        disabled={suggestions.length === 0}
        onSelect={() => pick("tagged")}
      />
      <div className="fy-menu-sep" />
      <MenuLabel>File to collection</MenuLabel>
      <div className="fy-collection-picks">
        {COLLECTIONS.map((collection) => (
          <button
            key={collection.id}
            type="button"
            className="fy-collection-pick"
            onClick={() => pick("filed", collection.name)}
          >
            <Folder aria-hidden />
            {collection.name}
          </button>
        ))}
      </div>
      <div className="fy-menu-sep" />
      <MenuItem
        icon={<Check />}
        label="Keep"
        description="Seen and fine as-is; stop asking"
        onSelect={() => pick("kept")}
      />
      <MenuItem
        icon={<X />}
        label="Dismiss"
        hint="X"
        description="Ignore it; no tag, no shelf"
        onSelect={() => pick("dismissed")}
      />
      <div className="fy-menu-note">
        Every outcome is recorded in Settled and undoable for five seconds.
      </div>
    </Menu>
  );
}

// The single overflow menu behind the action bar's Actions button: settle
// outcomes, filing and snoozing live here, so nothing competes with the
// transport's play control for accent colour.
export function ActionsMenu({
  open,
  onClose,
  onPick,
  onSnooze,
  onRetry,
  run = false,
  align = "start",
}: {
  open: boolean;
  onClose: () => void;
  onPick: (outcome: Outcome, detail?: string) => void;
  onSnooze: (seconds: number, label: string) => void;
  onRetry?: () => void;
  run?: boolean;
  align?: "start" | "end";
}) {
  const pick = (outcome: Outcome, detail?: string) => {
    onPick(outcome, detail);
    onClose();
  };
  const snooze = (seconds: number, label: string) => {
    onSnooze(seconds, label);
    onClose();
  };

  return (
    <Menu
      open={open}
      onClose={onClose}
      label={run ? "Run actions" : "Sound actions"}
      align={align}
    >
      <MenuLabel>Record a decision</MenuLabel>
      {run ? (
        <>
          <MenuItem
            icon={<Check />}
            label="Keep"
            hint="S"
            description="Acknowledged; the next run may try again"
            onSelect={() => pick("kept")}
          />
          <MenuItem
            icon={<X />}
            label="Dismiss"
            hint="X"
            description="Ignore this failure"
            onSelect={() => pick("dismissed")}
          />
        </>
      ) : (
        <MenuItem
          icon={<Bookmark />}
          label="Shelve"
          hint="S"
          description="Send to the Sound Shelf · the maybe pile"
          onSelect={() => pick("shelved")}
        />
      )}

      <div className="fy-menu-sep" />
      <MenuLabel>Snooze</MenuLabel>
      <div className="fy-menu-picks">
        {SNOOZE_PRESETS.map((preset) => (
          <button
            key={preset.key}
            type="button"
            className="fy-menu-chip"
            title={`Wake ${preset.label.toLowerCase()} · hidden until then`}
            onClick={() => snooze(preset.seconds, preset.label.toLowerCase())}
          >
            <Clock aria-hidden />
            {preset.label}
            <span className="mono fy-menu-chip-clock">{preset.clock}</span>
          </button>
        ))}
      </div>

      {run ? (
        <>
          <div className="fy-menu-sep" />
          <MenuItem
            icon={<Waves />}
            label="Retry run"
            description="Re-queue it now and clear this row from Needs you"
            onSelect={() => {
              onRetry?.();
              onClose();
            }}
          />
          <div className="fy-menu-note">
            Runs settle as Kept or Dismissed, never silently.
          </div>
        </>
      ) : (
        <>
          <div className="fy-menu-sep" />
          <MenuLabel>File to collection</MenuLabel>
          <div className="fy-menu-picks">
            {COLLECTIONS.map((collection) => (
              <button
                key={collection.id}
                type="button"
                className="fy-menu-chip"
                onClick={() => pick("filed", collection.name)}
              >
                <Folder aria-hidden />
                {collection.name}
              </button>
            ))}
          </div>
          <div className="fy-menu-sep" />
          <MenuItem
            icon={<Check />}
            label="Keep"
            description="Seen and fine as-is; stop asking"
            onSelect={() => pick("kept")}
          />
          <MenuItem
            icon={<X />}
            label="Dismiss"
            hint="X"
            description="Ignore it; no tag, no shelf"
            onSelect={() => pick("dismissed")}
          />
        </>
      )}
    </Menu>
  );
}
