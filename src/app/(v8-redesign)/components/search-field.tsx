"use client";

import { memo, useEffect, useRef, useState, type Ref } from "react";

import { Icon, IconButton, TextField } from "@/components/dotlight";

// Search input isolated from the workspace root (#259): keystrokes stay in
// this component's own state, and only the settled value crosses into the
// view store, so typing never re-renders the virtualized table, player or
// rails. External value changes (smart collection open, navigation clears)
// resync the draft.
//
// The field itself is the kit's TextField, so it carries dotlight's inset
// edge, dot grid and focus glow.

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
    <TextField
      ref={inputRef}
      className="v8lh-search"
      size="md"
      type="search"
      value={draft}
      onChange={(event) => setDraft(event.currentTarget.value)}
      placeholder={placeholder}
      aria-label="Search sounds"
      icon={<Icon name="search" size={14} />}
      trailing={
        draft ? (
          <IconButton
            className="v8lh-search-clear"
            variant="ghost"
            size="sm"
            aria-label="Clear search"
            icon={<Icon name="x" size={12} />}
            onClick={() => {
              committedRef.current = "";
              setDraft("");
              onCommit("");
            }}
          />
        ) : undefined
      }
    />
  );
});
