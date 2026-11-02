import type {
  FileAnalysisState,
  FileRegion,
  FileRegionInput,
  FileRegionPatch,
} from "@yard-core";

/**
 * Renderer client for the Dossier data routes. Framework-free so hooks,
 * command handlers, and tests share one envelope parser; paths are
 * relative because the renderer talks to its own Next server.
 */

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as
    | { error?: unknown }
    | T
    | null;
  if (!response.ok) {
    const message =
      body && typeof body === "object" && "error" in body && typeof body.error === "string"
        ? body.error
        : `Request failed with status ${response.status}`;
    throw new Error(message);
  }
  return body as T;
}

export async function fetchFileAnalysis(
  fileId: string,
  signal?: AbortSignal,
): Promise<FileAnalysisState> {
  const response = await fetch(
    `/api/analysis?id=${encodeURIComponent(fileId)}`,
    { cache: "no-store", signal },
  );
  return readJson<FileAnalysisState>(response);
}

export async function postFileAnalysis(
  fileId: string,
  options: { force?: boolean } = {},
): Promise<FileAnalysisState> {
  const response = await fetch("/api/analysis", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileId, force: options.force === true }),
  });
  return readJson<FileAnalysisState>(response);
}

export async function fetchFileRegions(
  fileId: string,
  signal?: AbortSignal,
): Promise<FileRegion[]> {
  const response = await fetch(
    `/api/regions?fileId=${encodeURIComponent(fileId)}`,
    { cache: "no-store", signal },
  );
  const body = await readJson<{ regions: FileRegion[] }>(response);
  return body.regions;
}

export async function createFileRegionRequest(
  fileId: string,
  input: FileRegionInput,
): Promise<FileRegion> {
  const response = await fetch("/api/regions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileId, ...input }),
  });
  const body = await readJson<{ region: FileRegion }>(response);
  return body.region;
}

export async function updateFileRegionRequest(
  id: string,
  patch: FileRegionPatch,
): Promise<FileRegion> {
  const response = await fetch("/api/regions", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, ...patch }),
  });
  const body = await readJson<{ region: FileRegion }>(response);
  return body.region;
}

export async function deleteFileRegionRequest(id: string): Promise<void> {
  const response = await fetch("/api/regions", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
  await readJson<{ success: true }>(response);
}
