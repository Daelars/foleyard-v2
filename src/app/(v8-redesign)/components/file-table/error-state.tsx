"use client";

// app-v3 adapter for the failed-load treatment: a failed `/api/files` read is
// an error, not an empty library. The header drops its count and this occupies
// the empty state's slot with a Retry that re-issues the request.
export function V3LoadError({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="v8t-error" role="alert">
      <p className="v8t-error-title">{message}</p>
      <p className="v8t-error-hint">
        The library server did not answer. Your files are still where they
        were.
      </p>
      {onRetry ? (
        <button type="button" onClick={onRetry}>
          Retry
        </button>
      ) : null}
    </div>
  );
}
