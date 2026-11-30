"use client";

// app-v3 adapter for FileTableEmptyState: V8's quiet empty line inside the
// table, with the search clear affordance the field also carries.
export function V3EmptyState({
  searchQuery,
  onClearSearch,
}: {
  searchQuery?: string;
  onClearSearch?: () => void;
}) {
  return (
    <p className="v8t-empty">
      {searchQuery ? "Nothing matches that search." : "Nothing here yet."}
      {searchQuery && onClearSearch ? (
        <button type="button" onClick={onClearSearch}>
          Clear search
        </button>
      ) : null}
    </p>
  );
}
