"use client";

import { memo, useEffect, useRef, useState, type Ref } from "react";
import { Search, X } from "lucide-react";

// Search input isolated from the workspace root (#259): keystrokes stay in
// this component's own state, and only the settled value crosses into the
// view store, so typing never re-renders the virtualized table, player or
// rails. External value changes (smart collection open, navigation clears)
// resync the draft.
//
// Markup is the V8 library header's scoped search (`.fy-filter--library`):
// a 44px panel-toned well with the search glyph, the placeholder value and a
// round clear affordance.

const COMMIT_DELAY_MS = 180;

export const V3SearchField = memo(function V3SearchField({
  value,
  onCommit,
  placeholder = "Search this scope",
  inputRef,
}: {
  value: string;
  onCommit: (value: string) => void;
  placeholder?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const [draft, setDraft] = useState(value);
  const committedRef = useRef(value);

  useEffect(() => {
    if (value === committedRef.current) return;
    committedRef.current = value;
    setDraft(value);
  }, [value]);

  useEffect(() => {
    if (draft === committedRef.current) return;
    const timer = window.setTimeout(() => {
      committedRef.current = draft;
      onCommit(draft);
    }, COMMIT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draft, onCommit]);

  return (
    <label className="v8lh-search">
      <Search aria-hidden />
      <input
        ref={inputRef}
        type="search"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder={placeholder}
        aria-label="Search sounds"
      />
      {draft ? (
        <button
          type="button"
          aria-label="Clear"
          className="v8lh-search-clear"
          onClick={() => {
            committedRef.current = "";
            setDraft("");
            onCommit("");
          }}
        >
          <X aria-hidden />
        </button>
      ) : null}
    </label>
  );
});
