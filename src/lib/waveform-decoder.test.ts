import { expect, it } from "vitest";
import { createSampleReader } from "./waveform-decoder";

/** Little-endian float32 bytes for the given values, including NaN/±Infinity. */
function floatBytes(values: number[]) {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => buffer.writeFloatLE(value, index * 4));
  return buffer;
}

function collect(chunks: Buffer[], tail?: number) {
  const samples: number[] = [];
  const reader = createSampleReader((view) => {
    for (let index = 0; index < view.length; index++) samples.push(view[index]!);
  });
  for (const chunk of chunks) reader.push(chunk);
  return { samples, remainder: reader.remainder, tail };
}

const values = [
  0, 1, -1, 0.5, -0.25, 1e-30, Number.NaN, Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY, 3.4028234663852886e38, 1.401298464324817e-45, -0.000030517578125,
];
const whole = floatBytes(values);

it("reads a single whole chunk as one view", () => {
  const { samples, remainder } = collect([whole]);
  expect(remainder).toBe(0);
  expect(samples).toEqual(values.map((value) => Math.fround(value)));
});

it("survives every two-chunk split", () => {
  for (let split = 0; split <= whole.length; split++) {
    const { samples, remainder } = collect([whole.subarray(0, split), whole.subarray(split)]);
    expect(remainder, `split at ${split}`).toBe(whole.length % 4 === 0 ? 0 : (whole.length - split) % 4);
    expect(samples, `split at ${split}`).toEqual(values.map((value) => Math.fround(value)));
  }
});

it("survives one-byte chunks", () => {
  const chunks = Array.from(whole, (_byte, index) => whole.subarray(index, index + 1));
  const { samples, remainder } = collect(chunks);
  expect(remainder).toBe(0);
  expect(samples).toEqual(values.map((value) => Math.fround(value)));
});

it("survives chunk lengths from 1 to 9 bytes", () => {
  for (let size = 1; size <= 9; size++) {
    const chunks: Buffer[] = [];
    for (let offset = 0; offset < whole.length; offset += size) {
      chunks.push(whole.subarray(offset, offset + size));
    }
    const { samples } = collect(chunks);
    expect(samples, `chunk size ${size}`).toEqual(values.map((value) => Math.fround(value)));
  }
});

it("copies along chunks that start at an odd byte offset", () => {
  // A pooled buffer can hand a chunk an address that is not 4-aligned; the
  // reader must still read the words, not the raw memory.
  for (const start of [1, 2, 3]) {
    const padded = Buffer.concat([Buffer.alloc(start, 0xab), whole, Buffer.alloc(1, 0xcd)]);
    const shifted = padded.subarray(start, start + whole.length);
    const { samples } = collect([shifted]);
    expect(samples, `offset ${start}`).toEqual(values.map((value) => Math.fround(value)));
  }
  const padded = Buffer.concat([Buffer.alloc(1, 0xab), whole]);
  const odd = padded.subarray(1, 1 + whole.length);
  const { samples } = collect([odd.subarray(0, 5), odd.subarray(5)]);
  expect(samples).toEqual(values.map((value) => Math.fround(value)));
});

it("reports a truncated stream instead of inventing samples", () => {
  const { samples, remainder } = collect([whole.subarray(0, whole.length - 2)]);
  expect(remainder).toBe(2);
  expect(samples).toEqual(values.slice(0, -1).map((value) => Math.fround(value)));
});
