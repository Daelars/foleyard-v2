// @vitest-environment node
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createNativePeaksClient,
  type NativePeaksClient,
} from "./native-peaks";
import {
  PEAKS_FIXTURE_SPECS,
  writePeaksWav,
  type PeaksFixtureSpec,
} from "./native-peaks-golden-fixtures";
import { resolveSidecarBinary } from "./sidecar";
import {
  WAVEFORM_PEAK_COUNT,
  generateWaveformNode,
} from "@/lib/waveform-generator";

const BINARY = resolveSidecarBinary({
  overrideEnvVar: "FOLEYARD_NATIVE_PEAKS_PATH",
  fileName: "foleyard-peaks.exe",
  devRelativeDir: "native/bin/win32-x64",
});

const REQUIRED = ["1", "true"].includes(
  (process.env.FOLEYARD_NATIVE_PEAKS_REQUIRED ?? "").trim().toLowerCase(),
);

// ---------------------------------------------------------------------------
// WAV fixture builder
// ---------------------------------------------------------------------------

type SampleWriter = (frame: number, channel: number) => number;

type WavSpec = {
  format?: 1 | 3 | number;
  bits: number;
  channels: number;
  frames: number;
  sample?: SampleWriter;
  extensible?: boolean;
  subFormat?: number;
  corruptGuid?: boolean;
  cbSize?: number;
  validBits?: number;
  channelMask?: number;
  listChunk?: boolean;
  /** Override the declared data length without changing the payload. */
  dataLengthOverride?: number;
  /** Omit the trailing pad even when the data chunk length is odd. */
  omitDataPad?: boolean;
};

function sampleBytes(bits: number): number {
  return bits / 8;
}

function writeSample(
  buffer: Buffer,
  offset: number,
  value: number,
  format: number,
  bits: number,
): void {
  if (format === 3) {
    if (bits === 32) buffer.writeFloatLE(value, offset);
    else buffer.writeDoubleLE(value, offset);
    return;
  }
  if (bits === 8) {
    buffer[offset] = (Math.trunc(value) + 128) & 0xff;
    return;
  }
  if (bits === 16) {
    buffer.writeInt16LE(Math.trunc(value), offset);
    return;
  }
  if (bits === 24) {
    const raw = Math.trunc(value) & 0xffffff;
    buffer[offset] = raw & 0xff;
    buffer[offset + 1] = (raw >>> 8) & 0xff;
    buffer[offset + 2] = (raw >>> 16) & 0xff;
    return;
  }
  buffer.writeInt32LE(Math.trunc(value), offset);
}

function chunk(id: string, body: Buffer, omitPad = false): Buffer {
  const header = Buffer.alloc(8);
  header.write(id, 0, "ascii");
  header.writeUInt32LE(body.length, 4);
  const pad = !omitPad && body.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
  return Buffer.concat([header, body, pad]);
}

function formatChunk(spec: WavSpec): Buffer {
  const format = spec.extensible ? 0xfffe : (spec.format ?? 1);
  const alignment = (spec.channels * spec.bits) / 8;
  const body = Buffer.alloc(spec.extensible ? 40 : 16);
  body.writeUInt16LE(format, 0);
  body.writeUInt16LE(spec.channels, 2);
  body.writeUInt32LE(48_000, 4);
  body.writeUInt32LE(48_000 * alignment, 8);
  body.writeUInt16LE(alignment, 12);
  body.writeUInt16LE(spec.bits, 14);
  if (spec.extensible) {
    body.writeUInt16LE(spec.cbSize ?? 22, 16);
    body.writeUInt16LE(spec.validBits ?? spec.bits, 18);
    body.writeUInt32LE(spec.channelMask ?? 0, 20);
    body.writeUInt32LE(spec.subFormat ?? (spec.format ?? 1), 24);
    const guidTail = spec.corruptGuid
      ? Buffer.from("00001000800000aa00389b70", "hex")
      : Buffer.from("00001000800000aa00389b71", "hex");
    guidTail.copy(body, 28);
  }
  return chunk("fmt ", body);
}

function buildWav(spec: WavSpec): Buffer {
  const format = spec.format ?? 1;
  const bytesPerSample = sampleBytes(spec.bits);
  const data = Buffer.alloc(spec.frames * spec.channels * bytesPerSample);
  const writer = spec.sample ?? (() => 0);
  let offset = 0;
  for (let frame = 0; frame < spec.frames; frame++) {
    for (let channel = 0; channel < spec.channels; channel++) {
      writeSample(data, offset, writer(frame, channel), format, spec.bits);
      offset += bytesPerSample;
    }
  }

  const dataHeader = Buffer.alloc(8);
  dataHeader.write("data", 0, "ascii");
  dataHeader.writeUInt32LE(spec.dataLengthOverride ?? data.length, 4);

  const parts: Buffer[] = [Buffer.from("WAVE", "ascii"), formatChunk(spec)];
  if (spec.listChunk) parts.push(chunk("LIST", Buffer.from("INFO!", "ascii")));
  parts.push(dataHeader, data);
  if (!spec.omitDataPad && data.length % 2 === 1) parts.push(Buffer.from([0]));
  const body = Buffer.concat(parts);

  const header = Buffer.alloc(8);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

function intMax(bits: number): number {
  return 2 ** (bits - 1) - 1;
}

function wave(bits: number, channels: number): SampleWriter {
  // Shape depends on channels through the per-call channel argument; the count
  // itself is only documentation for the fixture table.
  void channels;
  const max = intMax(bits);
  return (frame, channel) =>
    Math.trunc(
      max *
        0.9 *
        Math.sin((frame + channel * 13) / 11) *
        Math.cos((frame * 3 + channel) / 97),
    );
}

function clipped(bits: number): SampleWriter {
  const max = intMax(bits);
  return (frame, channel) => ((frame + channel) % 2 === 0 ? max : -max - 1);
}

type Fixture = { name: string; bytes: Buffer; supported: boolean };

const FIXTURES: Fixture[] = [];

function add(name: string, spec: WavSpec, supported: boolean): void {
  FIXTURES.push({ name, bytes: buildWav(spec), supported });
}

// Integer PCM, every supported width, mono/stereo/6ch and edge frame counts.
add("pcm8-mono-0", { bits: 8, channels: 1, frames: 0 }, true);
add("pcm8-mono-1", { bits: 8, channels: 1, frames: 1, sample: clipped(8) }, true);
add("pcm8-mono-7-odd", { bits: 8, channels: 1, frames: 7, sample: wave(8, 1) }, true);
add("pcm8-stereo-999", { bits: 8, channels: 2, frames: 999, sample: wave(8, 2) }, true);
add("pcm8-6ch-999", { bits: 8, channels: 6, frames: 999, sample: wave(8, 6) }, true);

add("pcm16-mono-1", { bits: 16, channels: 1, frames: 1, sample: () => 32_767 }, true);
add("pcm16-mono-7", { bits: 16, channels: 1, frames: 7, sample: wave(16, 1) }, true);
add("pcm16-stereo-999-clipped", { bits: 16, channels: 2, frames: 999, sample: clipped(16) }, true);
add("pcm16-stereo-999-silence", { bits: 16, channels: 2, frames: 999 }, true);
add("pcm16-6ch-999", { bits: 16, channels: 6, frames: 999, sample: wave(16, 6) }, true);

// 24-bit is the main bottleneck: pin mono, stereo, clipping and odd lengths.
add("pcm24-mono-1-max", { bits: 24, channels: 1, frames: 1, sample: () => 8_388_607 }, true);
add("pcm24-mono-7-min", { bits: 24, channels: 1, frames: 7, sample: () => -8_388_608 }, true);
add("pcm24-mono-999", { bits: 24, channels: 1, frames: 999, sample: wave(24, 1) }, true);
add("pcm24-stereo-999", { bits: 24, channels: 2, frames: 999, sample: wave(24, 2) }, true);
add("pcm24-stereo-7-clipped", { bits: 24, channels: 2, frames: 7, sample: clipped(24) }, true);
add("pcm24-6ch-999", { bits: 24, channels: 6, frames: 999, sample: wave(24, 6) }, true);

add("pcm32-mono-7-clipped", { bits: 32, channels: 1, frames: 7, sample: clipped(32) }, true);
add("pcm32-stereo-999", { bits: 32, channels: 2, frames: 999, sample: wave(32, 2) }, true);
add("pcm32-6ch-999", { bits: 32, channels: 6, frames: 999, sample: wave(32, 6) }, true);

// IEEE float, including clipped magnitudes and non-finite samples.
add("f32-mono-7", {
  bits: 32,
  format: 3,
  channels: 1,
  frames: 7,
  sample: (frame) => [0.25, -0.5, 4, -4, 1, -1, 0][frame] ?? 0,
}, true);
add("f32-stereo-999", {
  bits: 32,
  format: 3,
  channels: 2,
  frames: 999,
  sample: (frame, channel) => Math.sin((frame + channel * 7) / 13) * 1.5,
}, true);
add("f64-mono-999-non-finite", {
  bits: 64,
  format: 3,
  channels: 1,
  frames: 999,
  sample: (frame) => (frame % 97 === 0 ? Number.NaN : frame % 89 === 0 ? Number.POSITIVE_INFINITY : Math.sin(frame / 17) * 2),
}, true);
add("f64-stereo-7", {
  bits: 64,
  format: 3,
  channels: 2,
  frames: 7,
  sample: (frame, channel) => ((frame + channel) % 3 - 1) / 4,
}, true);

// WAVE_FORMAT_EXTENSIBLE with the PCM / IEEE_FLOAT subtype GUIDs.
add("extensible-pcm16-mono-7", {
  bits: 16,
  channels: 1,
  frames: 7,
  sample: wave(16, 1),
  extensible: true,
  subFormat: 1,
  validBits: 16,
  channelMask: 0x4,
}, true);
add("extensible-pcm24-stereo-999", {
  bits: 24,
  channels: 2,
  frames: 999,
  sample: wave(24, 2),
  extensible: true,
  subFormat: 1,
  validBits: 24,
  channelMask: 0x3,
}, true);
add("extensible-f32-mono-7", {
  bits: 32,
  format: 3,
  channels: 1,
  frames: 7,
  sample: (frame) => frame / 10,
  extensible: true,
  subFormat: 3,
  validBits: 32,
}, true);
add("extensible-f64-stereo-999", {
  bits: 64,
  format: 3,
  channels: 2,
  frames: 999,
  sample: (frame, channel) => Math.sin((frame + channel) / 23),
  extensible: true,
  subFormat: 3,
  validBits: 64,
}, true);
add("extensible-broken-guid", {
  bits: 16,
  channels: 1,
  frames: 7,
  sample: wave(16, 1),
  extensible: true,
  subFormat: 1,
  corruptGuid: true,
}, false);

// Chunk layout variations that production accepts.
add("list-before-data-pcm16-stereo-999", {
  bits: 16,
  channels: 2,
  frames: 999,
  sample: wave(16, 2),
  listChunk: true,
}, true);
add("odd-list-and-odd-data-pcm8-mono-7", {
  bits: 8,
  channels: 1,
  frames: 7,
  sample: wave(8, 1),
  listChunk: true,
}, true);

// Unsupported / corrupt input: production returns its neutral shape.
add("partial-frame-pcm16-mono", {
  bits: 16,
  channels: 1,
  frames: 1,
  dataLengthOverride: 1,
}, true);
add("adpcm-format-2", {
  bits: 16,
  format: 2,
  channels: 1,
  frames: 7,
}, false);
add("bad-alignment", {
  bits: 16,
  channels: 2,
  frames: 7,
  sample: wave(16, 2),
  dataLengthOverride: 4,
}, false);
add("non-riff", { bits: 16, channels: 1, frames: 4 }, false);
add("truncated-header", { bits: 16, channels: 1, frames: 0 }, false);
add("truncated-fmt", { bits: 16, channels: 1, frames: 0 }, false);
add("truncated-data", {
  bits: 16,
  channels: 1,
  frames: 999,
  sample: wave(16, 1),
}, false);
add("huge-data-length", {
  bits: 16,
  channels: 1,
  frames: 7,
  dataLengthOverride: 0xfffffff0,
}, false);
add("empty", { bits: 16, channels: 1, frames: 0 }, false);

/** Apply corruptions that cannot be expressed as a clean WAV build. */
function corrupt(name: string, mutate: (bytes: Buffer) => Buffer): void {
  const fixture = FIXTURES.find((entry) => entry.name === name);
  if (!fixture) throw new Error(`Unknown fixture ${name}`);
  fixture.bytes = mutate(Buffer.from(fixture.bytes));
}

corrupt("non-riff", (bytes) => {
  bytes.write("RIFX", 0, "ascii");
  return bytes;
});
corrupt("truncated-header", (bytes) => bytes.subarray(0, 11));
corrupt("truncated-fmt", (bytes) => {
  // Declare a 1000-byte fmt chunk, then cut the file short.
  bytes.writeUInt32LE(1_000, 16);
  return bytes.subarray(0, 28);
});
corrupt("truncated-data", (bytes) => {
  const data = bytes.indexOf("data", 12, "ascii");
  if (data < 0) throw new Error("fixture has no data chunk");
  return bytes.subarray(0, data + 8 + 100);
});
corrupt("bad-alignment", (bytes) => {
  // Declared data length does not divide evenly by the block alignment.
  bytes.writeUInt16LE(3, 32);
  return bytes;
});
corrupt("empty", () => Buffer.alloc(0));

// ---------------------------------------------------------------------------
// Golden benchmark fixtures
// ---------------------------------------------------------------------------

/**
 * The cross-language contract hashes 512 f32 peaks per file, with the files in
 * sorted filename order (see the `outputHash` note in the benchmark results).
 * The fixture set is about 77 MB, so it is regenerated here rather than
 * committed; `native-peaks-golden-fixtures.ts` writes the contract's exact bytes.
 */
const BENCHMARK_FILES = [
  "long-5m-stereo16.wav",
  "mono-1m-16.wav",
  "short-1m-stereo24.wav",
];
const EXPECTED_HASH =
  "sha256:86546006c014dbbe84fb7531b7feefba67c9dccb5811a9e3ca8b024e02f395f0";

function goldenSpec(name: string): PeaksFixtureSpec {
  const spec = PEAKS_FIXTURE_SPECS.find((entry) => entry.name === name);
  if (!spec) throw new Error(`Unknown golden fixture ${name}`);
  return spec;
}

/** The perf harness hashes every peak, as f32 LE, in file order. */
function peaksSha256(sets: number[][]): string {
  const hash = createHash("sha256");
  for (const peaks of sets) {
    const buffer = Buffer.alloc(peaks.length * 4);
    for (let index = 0; index < peaks.length; index++) {
      buffer.writeFloatLE(peaks[index] ?? 0, index * 4);
    }
    hash.update(buffer);
  }
  return `sha256:${hash.digest("hex")}`;
}

// ---------------------------------------------------------------------------
// Parity suite
// ---------------------------------------------------------------------------

if (!BINARY && REQUIRED) {
  describe("native peaks parity", () => {
    it("requires a staged foleyard-peaks binary", () => {
      throw new Error(
        "FOLEYARD_NATIVE_PEAKS_REQUIRED is set but no foleyard-peaks.exe was found. " +
          "Run `npm run native:peaks:build` or point FOLEYARD_NATIVE_PEAKS_PATH at the binary.",
      );
    });
  });
} else if (!BINARY) {
  describe.skip("native peaks parity (no foleyard-peaks binary staged)", () => {
    it("skips", () => {});
  });
} else {
  const binaryPath = BINARY.path;
  let root = "";
  let goldenDir = "";
  let goldenBytes = 0;
  let client: NativePeaksClient;

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "foleyard-peaks-parity-"));
    await mkdir(root, { recursive: true });
    client = createNativePeaksClient({ binaryPath });
    for (const fixture of FIXTURES) {
      await writeFile(path.join(root, `${fixture.name}.wav`), fixture.bytes);
    }
    // Regenerate the shared benchmark fixtures instead of committing 77 MB.
    goldenDir = path.join(root, "golden-peaks");
    await mkdir(goldenDir, { recursive: true });
    for (const name of BENCHMARK_FILES) {
      const spec = goldenSpec(name);
      goldenBytes += await writePeaksWav(path.join(goldenDir, name), spec);
    }
  });

  afterAll(async () => {
    client?.close();
    if (root) await rm(root, { recursive: true, force: true });
  });

  describe("native peaks parity", () => {
    it.each(FIXTURES)("matches the Node reader exactly for $name", async (fixture) => {
      const filePath = path.join(root, `${fixture.name}.wav`);
      const node = await generateWaveformNode(filePath);
      const native = await client.request(filePath);

      expect(node.supported).toBe(fixture.supported);
      // Deep, exact equality: supported plus every one of the 512 peaks.
      expect(native).toEqual(node);
    });

    it("returns the neutral shape for a missing file instead of throwing", async () => {
      const missing = path.join(root, "does-not-exist.wav");
      await expect(generateWaveformNode(missing)).rejects.toThrow();
      await expect(client.request(missing)).resolves.toEqual({
        peaks: Array<number>(WAVEFORM_PEAK_COUNT).fill(0),
        supported: false,
      });
    });
  });

  describe("golden benchmark fixture peak hashes", () => {
    it("matches the golden f32 peak hash for Node and native", async () => {
      const nodePeaks: number[][] = [];
      const nativePeaks: number[][] = [];
      for (const name of BENCHMARK_FILES) {
        const filePath = path.join(goldenDir, name);
        const node = await generateWaveformNode(filePath);
        const native = await client.request(filePath);
        // Per-file parity: supported plus every one of the 512 peaks.
        expect(native).toEqual(node);
        expect(node.peaks).toHaveLength(WAVEFORM_PEAK_COUNT);
        nodePeaks.push(node.peaks);
        nativePeaks.push(native.peaks);
      }
      const nodeHash = peaksSha256(nodePeaks);
      const nativeHash = peaksSha256(nativePeaks);
      // Node and native must agree before either is compared to the contract.
      expect(nodeHash).toBe(nativeHash);
      expect(nodeHash).toBe(EXPECTED_HASH);
      console.log(
        `[native-peaks parity] golden fixtures generated (${goldenBytes} bytes); ` +
          `nodeHash=${nodeHash}; nativeHash=${nativeHash}`,
      );
    });
  });
}
