"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`: the two extension flows that run
// in dialogs, held to v8-redesign's behaviour and re-drawn with dotlight.
//
//   MakePackDialog     `ext-flows/make-pack-v2.tsx`: source (Current
//                      selection, Sound Shelf, Recently previewed), pack
//                      name, destination, Folder / Zip archive, Include
//                      manifest.json, then a background job. Choosing a
//                      destination asks for a write grant (writes travel
//                      through grant stores, never raw paths); the grant is
//                      confirmed inline, in the destination row.
//   DropRulesPreview   `drop-rules-v2.preview`: each file's output name under
//                      the rename pattern, warnings, missing; Apply copies.
//
// Both are 560px Cards: a CardHeader, a one-line summary, the controls, and a
// CardFooter with Cancel beside the one solid action.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  Checkbox,
  Divider,
  DotMeter,
  Icon,
  IconButton,
  List,
  ListItem,
  Notice,
  SegmentedControl,
  Stack,
  Stat,
  Text,
  TextField,
} from "@/components/dotlight";

import type { Asset } from "../v3-redesign/fixtures";
import { ConfirmInline } from "./confirm";

function Modal({
  title,
  onClose,
  children,
  foot,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  foot: React.ReactNode;
}) {
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // The panel takes focus, as Settings does: opening a dialog should not put a
    // ring on its own Close button before you have touched anything.
    panelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="v8d-scrim"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <Card
        ref={panelRef}
        tabIndex={-1}
        variant="raised"
        className="v8d-dlg-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <CardBody className="v8d-dlg-modalhead">
          <CardHeader
            title={title}
            action={
              <IconButton
                type="button"
                size="sm"
                variant="ghost"
                aria-label="Close"
                icon={<Icon name="x" size={13} />}
                onClick={onClose}
              />
            }
          />
        </CardBody>
        <Divider />
        <CardBody className="v8d-dlg-modalbody">{children}</CardBody>
        <CardFooter className="v8d-dlg-modalfoot">{foot}</CardFooter>
      </Card>
    </div>
  );
}

/** A row's radio: hollow when unchosen, filled when chosen. */
function RadioDot({ on }: { on: boolean }) {
  return (
    <span
      className="v8d-dlg-sourceicon"
      style={{ color: on ? "var(--dl-green)" : "var(--dl-text-4)" }}
      aria-hidden
    >
      <svg width="13" height="13" viewBox="0 0 14 14" fill="none">
        <circle cx="7" cy="7" r="5" stroke="currentColor" strokeWidth="1.3" />
        {on ? <circle cx="7" cy="7" r="2.5" fill="currentColor" /> : null}
      </svg>
    </span>
  );
}

/** One choice in the source list: a radio row, marked by its dot. */
function Source({
  value,
  current,
  label,
  count,
  disabled,
  onChange,
}: {
  value: string;
  current: string;
  label: string;
  count?: number;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const selected = current === value;
  return (
    <Button
      type="button"
      role="radio"
      aria-checked={selected}
      variant={selected ? "soft" : "ghost"}
      className="v8d-dlg-source"
      disabled={disabled}
      onClick={() => onChange(value)}
    >
      <RadioDot on={selected} />
      <Text as="span" size="md" tone={selected ? "primary" : "secondary"} className="v8d-dlg-grow">
        {label}
      </Text>
      {count === undefined ? null : (
        <Text as="span" mono numeric size="xs" tone="muted">
          {count}
        </Text>
      )}
    </Button>
  );
}

export type PackSource = "selection" | "shelf" | "recent";

export function MakePackDialog({
  selectionCount,
  shelfCount,
  recentCount,
  initialSource,
  defaultFormat,
  defaultManifest,
  defaultName,
  onClose,
  onStart,
}: {
  selectionCount: number;
  shelfCount: number;
  recentCount: number;
  initialSource: PackSource;
  defaultFormat: string;
  defaultManifest: boolean;
  defaultName: string;
  onClose: () => void;
  onStart: (pack: { name: string; count: number; format: string }) => void;
}) {
  const [source, setSource] = useState<PackSource>(initialSource);
  const [name, setName] = useState(defaultName);
  const [format, setFormat] = useState(defaultFormat);
  const [manifest, setManifest] = useState(defaultManifest);
  const [dest, setDest] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const count = source === "selection" ? selectionCount : source === "shelf" ? shelfCount : recentCount;

  return (
    <Modal
      title="Make Pack"
      onClose={onClose}
      foot={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="solid"
            disabled={!dest || count === 0}
            {...(dest ? {} : { "data-tip": "Choose a destination first" })}
            onClick={() => {
              onStart({ name: name.trim() || "My Sound Pack", count, format });
              onClose();
            }}
          >
            Create pack
          </Button>
        </>
      }
    >
      <Text as="p" size="sm" tone="secondary" className="v8d-dlg-summary" style={{ margin: 0 }}>
        <Text as="span" mono numeric tone="primary">
          {count}
        </Text>{" "}
        sounds · {format === "zip" ? "Zip archive" : "Folder"} · {dest ?? "No destination"}
        {manifest ? " · manifest.json" : null}
      </Text>

      <Stack gap={7}>
        <Text as="span" size="sm" weight="medium">
          Source
        </Text>
        <Stack gap={2} role="radiogroup" aria-label="Source">
          <Source
            value="selection"
            current={source}
            label="Current selection"
            count={selectionCount || undefined}
            disabled={selectionCount === 0}
            onChange={(value) => setSource(value as PackSource)}
          />
          <Source
            value="shelf"
            current={source}
            label="Sound Shelf"
            count={shelfCount}
            onChange={(value) => setSource(value as PackSource)}
          />
          <Source
            value="recent"
            current={source}
            label="Recently previewed"
            count={recentCount}
            onChange={(value) => setSource(value as PackSource)}
          />
        </Stack>
      </Stack>

      <TextField
        label="Pack name"
        value={name}
        placeholder="My Sound Pack"
        onChange={(event) => setName(event.target.value)}
      />

      <div className="v8d-dlg-formrow">
        <Text as="span" size="sm" weight="medium">
          Destination
        </Text>
        <Stack direction="row" gap={8} align="center">
          <TextField
            className="v8d-dlg-grow"
            mono
            readOnly
            value={dest ?? ""}
            placeholder="/path/to/output/folder"
            aria-label="Destination"
          />
          {asking ? (
            <ConfirmInline
              verb="Allow writing to D:/Packs"
              destructive={false}
              onCancel={() => setAsking(false)}
              onConfirm={() => {
                setDest("D:/Packs");
                setAsking(false);
              }}
            />
          ) : (
            <Button onClick={() => setAsking(true)}>Choose…</Button>
          )}
        </Stack>
      </div>

      <div className="v8d-dlg-formrow">
        <Text as="span" size="sm" weight="medium">
          Format
        </Text>
        <SegmentedControl
          aria-label="Format"
          value={format}
          onChange={setFormat}
          options={[
            { value: "folder", label: "Folder" },
            { value: "zip", label: "Zip archive" },
          ]}
        />
      </div>

      <Checkbox
        checked={manifest}
        onChange={setManifest}
        label="Include manifest.json"
      />
    </Modal>
  );
}

/** `{index}-{name}{ext}` and friends, applied the way prepare-drag would. */
function rename(pattern: string, asset: Asset, index: number): string {
  const dot = asset.filename.lastIndexOf(".");
  const base = dot > 0 ? asset.filename.slice(0, dot) : asset.filename;
  const ext = dot > 0 ? asset.filename.slice(dot) : "";
  return pattern
    .replaceAll("{index}", String(index + 1).padStart(2, "0"))
    .replaceAll("{name}", base)
    .replaceAll("{ext}", ext)
    .replaceAll("{format}", asset.format.toLowerCase())
    .replaceAll("{date}", "2026-11-02")
    .replaceAll("{time}", "1420");
}

export function DropRulesPreview({
  assets,
  missing,
  pattern,
  renameOnDrop,
  copyOnDrop,
  stagingName,
  onClose,
  onApply,
}: {
  assets: Asset[];
  missing: string[];
  pattern: string;
  renameOnDrop: boolean;
  copyOnDrop: boolean;
  stagingName: string;
  onClose: () => void;
  onApply: (copied: number) => void;
}) {
  const rows = useMemo(
    () =>
      assets.map((asset, index) => ({
        asset,
        gone: missing.includes(asset.id),
        out: renameOnDrop ? rename(pattern, asset, index) : asset.filename,
      })),
    [assets, missing, pattern, renameOnDrop],
  );
  const ok = rows.filter((row) => !row.gone).length;
  const example = rows.find((row) => !row.gone)?.out ?? rows[0]?.out;
  const gone = rows.filter((row) => row.gone).length;
  const warnings = [
    ...(copyOnDrop && !stagingName ? ["No drag folder set — copies go to D:/Drops."] : []),
    ...(gone > 0
      ? [`${gone} ${gone === 1 ? "file is" : "files are"} missing on disk and will be skipped.`]
      : []),
  ];

  return (
    <Modal
      title="Drop Rules"
      onClose={onClose}
      foot={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="solid"
            disabled={ok === 0}
            onClick={() => {
              onApply(ok);
              onClose();
            }}
          >
            {copyOnDrop ? `Copy ${ok}` : `Apply to ${ok}`}
          </Button>
        </>
      }
    >
      <Stack gap={8}>
        {renameOnDrop ? (
          <Stack gap={3}>
            <Text as="span" size="sm" weight="medium">
              Renamed as{" "}
              <Text as="span" mono weight="regular" tone="secondary">
                {pattern}
              </Text>
            </Text>
            {example ? (
              <Text as="span" mono size="xs" tone="muted" truncate>
                e.g. {example}
              </Text>
            ) : null}
          </Stack>
        ) : (
          <Text as="span" size="sm" weight="medium">
            Names unchanged
          </Text>
        )}
        <Stack direction="row" gap={14} align="center" wrap>
          <Stat value={ok} label={`of ${rows.length} ready`} size="md" />
          <DotMeter
            value={ok / Math.max(1, rows.length)}
            color="green"
            width={160}
            aria-label={`${ok} of ${rows.length} files ready`}
          />
        </Stack>
      </Stack>

      <List className="v8d-dlg-drop" aria-label="Files">
        {rows.map((row) => (
          <ListItem
            key={row.asset.id}
            icon={
              row.gone ? (
                <Badge color="red" variant="outline">
                  <Icon name="x" size={11} />
                </Badge>
              ) : (
                <Badge color="green" variant="outline">
                  <Icon name="check" size={11} />
                </Badge>
              )
            }
            label={
              <Text as="span" size="md" tone="primary" truncate>
                {row.asset.filename}
              </Text>
            }
            trailing={
              <Text as="span" mono size="xs" tone={row.gone ? "faint" : "secondary"} truncate>
                {row.gone ? "Missing" : row.out}
              </Text>
            }
          />
        ))}
      </List>

      {warnings.map((warning) => (
        <Notice
          key={warning}
          messageKey={warning}
          icon={<Icon name="warning" />}
          color="yellow"
        >
          {warning}
        </Notice>
      ))}
    </Modal>
  );
}
