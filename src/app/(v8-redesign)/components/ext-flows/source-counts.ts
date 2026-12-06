"use client";

// Real counts for the Make Pack source picker. `selection` is the ids the
// dialog was opened with; `shelf` and `recent` are the named selection
// sources make-pack-v2 resolves for those commands, read from the same
// adapters through a read-only endpoint. A source that cannot be read is
// left undefined and its count is omitted rather than shown as zero.

export interface PackSourceCounts {
  selection: number;
  shelf?: number;
  recent?: number;
}

async function readSourceCount(source: "shelf" | "recent"): Promise<number | undefined> {
  try {
    const response = await fetch(`/api/extensions-v2/sources/${source}`);
    if (!response.ok) return undefined;
    const body = (await response.json().catch(() => null)) as {
      ok?: boolean;
      fileIds?: unknown;
    } | null;
    if (!body?.ok || !Array.isArray(body.fileIds)) return undefined;
    return body.fileIds.length;
  } catch {
    return undefined;
  }
}

export async function readPackSourceCounts(selectionCount: number): Promise<PackSourceCounts> {
  const [shelf, recent] = await Promise.all([readSourceCount("shelf"), readSourceCount("recent")]);
  return {
    selection: selectionCount,
    ...(shelf === undefined ? {} : { shelf }),
    ...(recent === undefined ? {} : { recent }),
  };
}
