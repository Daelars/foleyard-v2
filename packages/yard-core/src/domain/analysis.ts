/**
 * Locally measured level data and saved waveform regions for one Audio
 * file (Dossier, v8). These are derived values, never embedded tags: the
 * audio file is read-only and every measurement can be recomputed.
 *
 * A `null` level means the signal was digital silence (no finite dB
 * value), not that the file failed to decode. Decode failure is a
 * separate `failed` analysis state.
 */

/** Sample peak, true peak and integrated loudness for one Audio file. */
export type FileAnalysis = {
  fileId: string;
  /** Highest absolute sample value, in dBFS. Null for digital silence. */
  samplePeakDb: number | null;
  /** 4x oversampled peak estimate, in dBTP. Null for digital silence. */
  truePeakDb: number | null;
  /** EBU R128 integrated loudness, in LUFS. Null for digital silence. */
  integratedLufs: number | null;
  /** Decoded duration in seconds. */
  durationSeconds: number;
  /** ISO timestamp of the measurement. */
  analyzedAt: string;
  /** Bumped when the measurement algorithm changes; older rows are stale. */
  analyzerVersion: number;
};

/** Wire shape for `GET`/`POST /api/analysis`. */
export type FileAnalysisState =
  | { status: "ready"; analysis: FileAnalysis }
  | { status: "pending"; analysis: null }
  | { status: "failed"; analysis: null; error: string };

/** A saved in/out region of one Audio file. */
export type FileRegion = {
  id: string;
  fileId: string;
  label: string;
  startSeconds: number;
  endSeconds: number;
  createdAt: string;
  updatedAt: string;
};

/** Create payload for a region; the label is optional and defaults. */
export type FileRegionInput = {
  label?: string;
  startSeconds: number;
  endSeconds: number;
};

/** Partial update payload for a region. */
export type FileRegionPatch = {
  label?: string;
  startSeconds?: number;
  endSeconds?: number;
};
