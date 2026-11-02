// V8 table geometry, from the prototype's fixed-layout `.fy-table`:
// the 84px artwork/audition column, the name with its provenance line, the
// tags column (30%), the 92px format column and the 84px length column.
//
// Selecting a file opens the dossier, and the prototype then passes
// `compact={Boolean(asset)}`: the tags column folds away so the name and the
// remaining meta keep their measure. Desktop adds the drag handle the
// Electron build needs; it is absent in the browser and from the prototype.
const FULL = "grid-cols-[84px_minmax(0,1fr)_30%_92px_84px]";
const COMPACT = "grid-cols-[84px_minmax(0,1fr)_92px_84px]";
const FULL_DESKTOP = "grid-cols-[84px_minmax(0,1fr)_30%_92px_84px_28px]";
const COMPACT_DESKTOP = "grid-cols-[84px_minmax(0,1fr)_92px_84px_28px]";

export function tableGridClass(desktop: boolean, compact: boolean): string {
  if (compact) return desktop ? COMPACT_DESKTOP : COMPACT;
  return desktop ? FULL_DESKTOP : FULL;
}
