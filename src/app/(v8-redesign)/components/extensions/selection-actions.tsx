"use client";

import { Puzzle } from "lucide-react";

import type { V2ResolvedContribution } from "@yard-core";

import { BulkChip } from "../bulk-bar";

/**
 * Extension selection actions as V8 pill chips: one chip per registered
 * action, disabled with the reason as its title when ineligible. No count
 * and no empty-state line — the pill already carries the count.
 */
export function V3SelectionActions({
  items,
  onInvoke,
}: {
  items: V2ResolvedContribution[];
  selectionCount: number;
  onInvoke: (item: V2ResolvedContribution) => void;
}) {
  return (
    <>
      {items.map((item) => {
        const available = item.availability.available;
        return (
          <BulkChip
            key={item.key}
            icon={<Puzzle aria-hidden />}
            disabled={!available}
            title={
              available
                ? `${item.title} · ${item.extensionName}`
                : !item.availability.available
                  ? item.availability.reason
                  : item.title
            }
            onClick={() => onInvoke(item)}
          >
            {item.title}
          </BulkChip>
        );
      })}
    </>
  );
}
