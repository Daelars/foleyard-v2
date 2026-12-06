"use client";

// The V9.1 prototype's shell, vendored whole. The fixture data layer behind
// it is the next adapter; the surface itself is the approved design.
import dynamic from "next/dynamic";

const Shell = dynamic(() => import("./proto/v9-1-settings/shell"), {
  ssr: false,
  loading: () => (
    <div className="v8d-boot" role="status">
      Loading v9.1…
    </div>
  ),
});

export default function V9Page() {
  return <Shell />;
}
