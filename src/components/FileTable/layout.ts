// V9.1 table geometry, from the prototype's fixed-layout `.v8d-tbl__table`:
// the 38px audition lead, the name with its folder line, the waveform clip
// (196px, 132px while the dossier is open), the tags column (21%, floored at
// 120px), the 58px format column and the 74px length. Desktop adds the 28px
// drag handle the Electron build needs.
//
// Selecting a file opens the dossier, and the table then drops the tags
// column and narrows the clip so the name and the remaining meta keep their
// measure. The track lists stay literal so Tailwind's scanner emits their
// utilities.
export const FILE_TABLE_GRID_DEFAULT =
  "grid-cols-[38px_minmax(0,1fr)_196px_minmax(120px,21%)_58px_74px]";
export const FILE_TABLE_GRID_COMPACT =
  "grid-cols-[38px_minmax(0,1fr)_132px_58px_74px]";
export const FILE_TABLE_GRID_DESKTOP =
  "grid-cols-[38px_minmax(0,1fr)_196px_minmax(120px,21%)_58px_74px_28px]";
export const FILE_TABLE_GRID_COMPACT_DESKTOP =
  "grid-cols-[38px_minmax(0,1fr)_132px_58px_74px_28px]";

export function fileTableGridClass(desktop: boolean, compact = false): string {
  if (compact) {
    return desktop ? FILE_TABLE_GRID_COMPACT_DESKTOP : FILE_TABLE_GRID_COMPACT;
  }
  return desktop ? FILE_TABLE_GRID_DESKTOP : FILE_TABLE_GRID_DEFAULT;
}
