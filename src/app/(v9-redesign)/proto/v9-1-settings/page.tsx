"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`.
//
// dotlight builds its scenes around canvases it creates while a component
// renders (`document.createElement("canvas")` in a class field), so the shell
// is client-only. The route itself stays a client component so the viewer and
// its routes can still be server-rendered.
import dynamic from "next/dynamic";

const Shell = dynamic(() => import("./shell"), {
  ssr: false,
  loading: () => (
    <div className="v8d-boot" role="status">
      Loading v9.1 · settings…
    </div>
  ),
});

export default function V8DotlightPage() {
  return <Shell />;
}
