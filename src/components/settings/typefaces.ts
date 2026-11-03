import type { TypefaceId } from "./types";

/** The UI typefaces bundled in public/fonts. One variable file each. */
export const TYPEFACES: ReadonlyArray<{
  id: TypefaceId;
  label: string;
  stack: string;
}> = [
  { id: "tessera", label: "Tessera", stack: '"Tessera", system-ui, sans-serif' },
  { id: "halden", label: "Halden", stack: '"Halden", system-ui, sans-serif' },
  { id: "beacon", label: "Beacon", stack: '"Beacon", system-ui, sans-serif' },
];
