// V8 table geometry: the 44px artwork/play column, the name with its
// provenance line, the tag chips, the format pill, the length, the favourite,
// and (desktop only) the drag handle. The TAGS column folds away below `md`,
// so the narrow grid drops it and the remaining cells stay aligned.
export const FILE_TABLE_GRID_DEFAULT =
  "grid-cols-[44px_minmax(0,1fr)_72px_64px_28px] md:grid-cols-[44px_minmax(0,1fr)_200px_72px_64px_28px]";
export const FILE_TABLE_GRID_DESKTOP =
  "grid-cols-[44px_minmax(0,1fr)_72px_64px_28px_28px] md:grid-cols-[44px_minmax(0,1fr)_200px_72px_64px_28px_28px]";

export function fileTableGridClass(desktop: boolean): string {
  return desktop ? FILE_TABLE_GRID_DESKTOP : FILE_TABLE_GRID_DEFAULT;
}
