/**
 * Monotonic Library revision shared by the file write paths and embedding
 * similarity cache invalidation.
 *
 * Cached similarity snapshots combine vectors with the live index. Embedding
 * writes get their own counter in the app ports; this counter covers the other
 * half: scans and removals that change liveness, and moves that copy or delete
 * embedding rows. It lives on `globalThis` for the same reason enablement and
 * the job manager do: Next can compile separate route bundles, and an
 * invalidation in one bundle must be visible to the cache in another.
 */

const LIBRARY_REVISION_KEY = "__foleyardLibraryRevision" as const;

type RevisionScope = Record<string, unknown>;

function revisionScope(): RevisionScope {
  return globalThis as RevisionScope;
}

/** Current revision; starts at zero when no write has bumped it yet. */
export function getLibraryRevision(): number {
  const value = revisionScope()[LIBRARY_REVISION_KEY];
  return typeof value === "number" ? value : 0;
}

/**
 * Record a Library write that can change liveness or vector ownership. Call
 * after the write commits so readers that observe the new revision also see
 * the persisted state.
 */
export function bumpLibraryRevision(): void {
  const scope = revisionScope();
  const value = scope[LIBRARY_REVISION_KEY];
  scope[LIBRARY_REVISION_KEY] = (typeof value === "number" ? value : 0) + 1;
}
