// The V9.1 surface. Its stylesheet is the vendored prototype's own: the
// frame, the column, the table, the dossier, the transport, the dialogs and
// the settings dialog all live beside the shell they draw.
import type { ReactNode } from "react";

import "./proto/v9-1-settings/v8d.css";
import "./proto/v9-1-settings/column.css";
import "./proto/v9-1-settings/table.css";
import "./proto/v9-1-settings/dossier.css";
import "./proto/v9-1-settings/transport.css";
import "./proto/v9-1-settings/dialogs.css";
import "./proto/v9-1-settings/settings.css";

export default function V9Layout({ children }: { children: ReactNode }) {
  return children;
}
