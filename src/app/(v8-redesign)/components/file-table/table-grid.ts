// V8 table geometry, from the prototype's fixed-layout `.fy-table`:
// the 84px artwork/audition column, the name with its folder line, the tags
// column (26%, at least 160px), and the 76px length column that stacks the
// duration over the extension.
//
// Selecting a file opens the dossier, and the prototype then passes
// `compact={Boolean(asset)}`: the tags column folds away so the name and the
// remaining meta keep their measure. Desktop adds the drag handle the
// Electron build needs; it is absent in the browser and from the prototype.
import { fileTableGridClass } from "@/components/FileTable/layout";

export function tableGridClass(desktop: boolean, compact: boolean): string {
  return fileTableGridClass(desktop, compact);
}
