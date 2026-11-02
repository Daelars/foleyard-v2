import type { FileRegion } from "@yard-core";

/** Stable display order: waveform position, then creation order. */
export function sortFileRegions(regions: FileRegion[]): FileRegion[] {
  return [...regions].sort((left, right) => {
    if (left.startSeconds !== right.startSeconds) {
      return left.startSeconds - right.startSeconds;
    }
    return left.createdAt.localeCompare(right.createdAt);
  });
}

/** True when a playback time falls inside the region (inclusive start). */
export function regionContainsTime(region: FileRegion, seconds: number): boolean {
  return seconds >= region.startSeconds && seconds <= region.endSeconds;
}
