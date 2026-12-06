// PROTOTYPE ONLY — route layout for `/p/foleyard/v9-1-settings`.
//
// The vendored dotlight stylesheet is the whole visual language. `v8d.css` is
// the frame (the shell's grid, the floating stage, the scrim) plus the two
// shared chrome pieces in this folder; each area brings its own file.
// `settings.css` carries the rebuilt dialog and its rules.
import type { ReactNode } from "react";

import "@/components/dotlight/dotlight.css";
import "./v8d.css";
import "./column.css";
import "./table.css";
import "./dossier.css";
import "./transport.css";
import "./dialogs.css";
import "./settings.css";

export default function V91SettingsLayout({ children }: { children: ReactNode }) {
  return children;
}
