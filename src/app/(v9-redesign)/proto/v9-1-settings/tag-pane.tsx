"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`, the Auto Tag pane.
//
// What the column leaves out: the file itself. v4's grammar — waveform hero,
// two panels, neighbours — with the proposals as the first panel, because in
// this tool the proposals are the point. Dotlight draws it:
//
//   hero      the file's peaks as `DotChart`, the position as `DotSlider`
//   proposals `TagDetail`, the same rows the column opens a file into:
//             a `DotMeter` per tag, ✓ / ✗ on the reading's own line
//   similar   a `List` of neighbours, the score in mono at the right
//
// Copy, order and keys are v4's. Nothing here adds a control v4 did not have.

import { useState } from "react";
import { Badge, Card, CardBody, DotChart, DotSlider, Icon, IconButton, List, ListItem, Text, TextField } from "@/components/dotlight";

import { assetById, formatClock, type Asset } from "../v3-redesign/fixtures";
import type { PlaybackApi } from "../v3-redesign/use-playback";
import type { TagFile, TagRunApi } from "../sidebar/auto-tag/tag-model";
import { TagDetail } from "./sidebar";
import { tagsFor, type AssetMods } from "../v3-redesign/use-inbox";
import { assetColour } from "./tag-colour";

export function TagPane({
  run,
  playback,
  onAudition,
  mods,
  tagColours,
}: {
  run: TagRunApi;
  playback: PlaybackApi;
  onAudition: (asset: Asset) => void;
  mods: Record<string, AssetMods>;
  tagColours: Map<string, string | null>;
}) {
  const [draft, setDraft] = useState("");
  const file = run.focus;

  if (!file) {
    return (
      <div className="v8d-col-pane">
        <Text as="p" size="sm" tone="muted" className="v8d-col-pane-empty">
          Nothing left to tag. The run is done.
        </Text>
      </div>
    );
  }

  const asset = file.asset;
  const proposals = [...file.proposals].sort((a, b) => a.confidence - b.confidence);
  const pending = proposals.filter((proposal) => proposal.decision === "pending");
  const playing = playback.playing && playback.id === asset.id;
  const progress =
    playback.id === asset.id && asset.durationSec > 0
      ? playback.position / asset.durationSec
      : 0;
  // The file's colour, from its tags, exactly as the table and the deck draw it.
  const colour = assetColour(tagsFor(asset, mods[asset.id]), tagColours);

  const submit = () => {
    const value = draft.trim();
    if (!value) return;
    run.addTag(file.key, value);
    setDraft("");
  };

  const seekTo = (fraction: number) => {
    if (playback.id !== asset.id) playback.load(asset.id, asset.durationSec);
    playback.seek(fraction);
  };

  return (
    <div className="v8d-col-pane">
      <div className="v8d-col-pane-scroll">
        <header className="v8d-col-pane-head">
          <div className="v8d-col-crumbs">
            <Text size="xs" tone="muted">
              Auto Tag
            </Text>
            <Text size="xs" tone="faint" as="span">
              /
            </Text>
            <Text size="xs" tone="faint" truncate className="v8d-col-crumb">
              {asset.folder}
            </Text>
            <Badge color="blue" variant="outline">
              {`${pending.length} to decide`}
            </Badge>
          </div>
          <Text as="h1" size="lg" weight="semibold" truncate>
            {asset.filename}
          </Text>
          <Text as="p" size="xs" mono numeric tone="faint">
            {`${asset.format} · ${asset.sampleRate} · ${asset.bitDepth} · ${asset.channels} · ${asset.size}`}
          </Text>
        </header>

        <Card className="v8d-col-hero">
          <CardBody className="v8d-col-hero-body">
            <div className="v8d-col-wave-head">
              <IconButton
                type="button"
                size="md"
                variant="soft"
                aria-pressed={playing}
                aria-label={playing ? "Pause" : "Play"}
                icon={<Icon name={playing ? "pause" : "play"} size={14} />}
                onClick={() => onAudition(asset)}
              />
              <span className="v8d-col-wave-text">
                <Text size="sm" tone="secondary" truncate>
                  {`${file.source} · ${proposals.length} proposals`}
                </Text>
                <Text size="xs" mono numeric tone="faint">
                  {`${formatClock(playback.id === asset.id ? playback.position : 0)} / ${formatClock(asset.durationSec)}`}
                </Text>
              </span>
            </div>

            <DotChart
              data={asset.peaks}
              color={colour}
              height={54}
              dot={2.2}
              gap={1.6}
              glow={0.8}
              aria-label={`Waveform of ${asset.filename}`}
            />

            <DotSlider
              value={Math.round(progress * 100)}
              onChange={(value) => seekTo(value / 100)}
              color={colour}
              height={18}
              aria-label="Position"
            />

            <div className="v8d-col-ruler">
              <Text size="xs" mono numeric tone="faint">
                0:00
              </Text>
              <Text size="xs" mono numeric tone="faint">
                {formatClock(asset.durationSec)}
              </Text>
            </div>
          </CardBody>
        </Card>

        <div className="v8d-col-cols">
          <Card>
            <CardBody className="v8d-col-panel-body">
              <div className="v8d-col-panel-head">
                <Text as="h2" size="xs" weight="medium" tone="muted">
                  Proposals
                </Text>
                <Text size="xs" mono numeric tone="faint">
                  {proposals.length}
                </Text>
              </div>
              <TagDetail run={run} file={file} proposals={proposals} />
              <TextField
                size="sm"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") submit();
                }}
                placeholder="Add a tag and press Enter"
                aria-label="Add a tag"
                icon={<Icon name="plus" size={13} />}
              />
            </CardBody>
          </Card>

          <Card>
            <CardBody className="v8d-col-panel-body">
              <div className="v8d-col-panel-head">
                <Text as="h2" size="xs" weight="medium" tone="muted">
                  Similar
                </Text>
                <Text size="xs" mono numeric tone="faint">
                  {asset.neighbors.length}
                </Text>
              </div>
              <List className="v8d-col-similar">
                {asset.neighbors.map((neighbor) => {
                  const other = assetById(neighbor.assetId) as TagFile["asset"] | undefined;
                  if (!other) return null;
                  return (
                    <ListItem
                      key={neighbor.assetId}
                      icon={<Icon name="music" size={14} />}
                      label={other.filename}
                      description={`${neighbor.note} · ${formatClock(other.durationSec)}`}
                      trailing={
                        <Text size="xs" mono numeric tone="faint">
                          {neighbor.score.toFixed(2)}
                        </Text>
                      }
                      onClick={() => run.setFocusKey(neighbor.assetId)}
                    />
                  );
                })}
              </List>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
