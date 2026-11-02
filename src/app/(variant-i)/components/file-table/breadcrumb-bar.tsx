"use client";

// app-v3 adapter for FileTableBreadcrumbBar: same navigation contract, V8
// breadcrumb (36px line, round back button, mono crumbs, the current folder
// in full-strength text).
import { ChevronLeft, ChevronRight, ListMusic } from "lucide-react";

import {
  basename,
  navigateToRoot,
  navigateToSegment,
} from "@/lib/directory-navigation";
import type { FileTableDirectory } from "@/components/FileTable/types";

export function V3BreadcrumbBar({
  currentDirectory,
  currentCollectionName,
  onBack,
  onNavigate,
  onNavigateLibrary,
}: {
  currentDirectory: FileTableDirectory | null;
  currentCollectionName?: string | null;
  onBack: () => void;
  onNavigate: (dir: FileTableDirectory | null) => void;
  onNavigateLibrary: () => void;
}) {
  const atLibrary = !currentDirectory && !currentCollectionName;
  const segments = currentDirectory?.directory
    ? currentDirectory.directory.split(/[\\/]/)
    : [];

  return (
    <div className="v8t-crumbs">
      <button
        type="button"
        className="v8t-back"
        aria-label="Go back"
        disabled={atLibrary}
        onClick={onBack}
      >
        <ChevronLeft aria-hidden />
      </button>
      <nav aria-label="Breadcrumb">
        <span className="v8t-crumb">
          <button
            type="button"
            aria-current={atLibrary ? "location" : undefined}
            onClick={onNavigateLibrary}
          >
            Library
          </button>
        </span>
        {currentDirectory?.showRoot ? (
          <span className="v8t-crumb">
            <ChevronRight aria-hidden />
            <button
              type="button"
              aria-current={
                currentDirectory.directory === null ? "location" : undefined
              }
              onClick={() => onNavigate(navigateToRoot(currentDirectory))}
            >
              {basename(currentDirectory.libraryRoot)}
            </button>
          </span>
        ) : null}
        {segments.map((part, index) => (
          <span key={`${part}-${index}`} className="v8t-crumb">
            <ChevronRight aria-hidden />
            <button
              type="button"
              aria-current={
                index === segments.length - 1 ? "location" : undefined
              }
              onClick={() => {
                if (currentDirectory) {
                  onNavigate(navigateToSegment(currentDirectory, segments, index));
                }
              }}
            >
              {part}
            </button>
          </span>
        ))}
        {currentCollectionName ? (
          <span className="v8t-crumb">
            <ChevronRight aria-hidden />
            <span className="v8t-crumb-collection">
              <ListMusic aria-hidden />
              {currentCollectionName}
            </span>
          </span>
        ) : null}
      </nav>
    </div>
  );
}
