// V8 table geometry: the 84px artwork/audition column, the name with its
// folder line, the tags column (26%, floored at 160px), the 76px length that
// stacks the duration over the extension, and (desktop only) the drag handle.
//
// Selecting a file opens the dossier, and the table then drops the tags
// column so the name and the remaining meta keep their measure. This is the
// single source of the track list; the route-local table adapter re-exports
// it as `tableGridClass`.
//
// The track lists stay literal so Tailwind's scanner emits their utilities.
export const FILE_TABLE_GRID_DEFAULT =
  "grid-cols-[84px_minmax(0,1fr)_minmax(160px,26%)_76px]";
export const FILE_TABLE_GRID_COMPACT =
  "grid-cols-[84px_minmax(0,1fr)_76px]";
export const FILE_TABLE_GRID_DESKTOP =
  "grid-cols-[84px_minmax(0,1fr)_minmax(160px,26%)_76px_28px]";
export const FILE_TABLE_GRID_COMPACT_DESKTOP =
  "grid-cols-[84px_minmax(0,1fr)_76px_28px]";

export function fileTableGridClass(desktop: boolean, compact = false): string {
  if (compact) {
    return desktop ? FILE_TABLE_GRID_COMPACT_DESKTOP : FILE_TABLE_GRID_COMPACT;
  }
  return desktop ? FILE_TABLE_GRID_DESKTOP : FILE_TABLE_GRID_DEFAULT;
}
