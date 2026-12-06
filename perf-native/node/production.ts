// Narrow production exports for the native prototypes. Bundled with bun so
// Node 24 can load the real TypeScript modules (same approach as
// scripts/performance/production.ts).
export {
  streamAudioFileBatches,
  RealFileSystemSeam,
} from "../../src/lib/scanner/filesystem";
export { mapConcurrent, isSupportedAudioFile } from "@yard-core";
export {
  generateWaveform,
  WAVEFORM_PEAK_COUNT,
} from "../../src/lib/waveform-generator";
