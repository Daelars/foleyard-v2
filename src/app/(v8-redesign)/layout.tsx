// Root workspace layout.
//
// Imports the variant I library stylesheet once and sets the body attribute
// that hands toasts to the V8 viewport the workspace page mounts inside its
// column (see components/toasts.tsx).
import type { ReactNode } from "react";

import "@/components/variant-i/styles.css";

import { VariantIToastHost } from "./components/toasts";

export default function AppV3Layout({ children }: { children: ReactNode }) {
  return <VariantIToastHost>{children}</VariantIToastHost>;
}