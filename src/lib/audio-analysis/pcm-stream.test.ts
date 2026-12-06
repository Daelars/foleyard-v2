import { describe, expect, it } from "vitest";

import { createPcmCollector } from "./pcm-stream";

/**
 * The collector consumes a byte stream of interleaved `f32le` samples, so a
 * chunk boundary can fall anywhere: mid-sample, mid-frame, or at either end of
 * a pooled `Buffer`. These tests feed the same signal through deliberately
 * awkward chunk sizes and hold the result to the interleaved truth.
 */

function interleave(channels: Float32Array[]): Buffer {
  const frames = channels[0]!.length;
  const buffer = Buffer.alloc(frames * channels.length * 4);
  let offset = 0;
  for (let frame = 0; frame < frames; frame++) {
    for (const channel of channels) {
      buffer.writeFloatLE(channel[frame]!, offset);
      offset += 4;
    }
  }
  return buffer;
}

function ramp(channels: number, frames: number): Float32Array[] {
  return Array.from({ length: channels }, (_, channel) => {
    const samples = new Float32Array(frames);
    for (let frame = 0; frame < frames; frame++) {
      samples[frame] = Math.sin((frame + channel * 7) / 13);
    }
    return samples;
  });
}

function collect(bytes: Buffer, channelCount: number, chunkSizes: number[]): Float32Array[] {
  const collector = createPcmCollector(channelCount);
  let offset = 0;
  let index = 0;
  while (offset < bytes.length) {
    const size = chunkSizes[index++ % chunkSizes.length]!;
    collector.push(bytes.subarray(offset, offset + size));
    offset += size;
  }
  return collector.toChannels();
}

function expectSameChannels(actual: Float32Array[], expected: Float32Array[]) {
  expect(actual).toHaveLength(expected.length);
  for (let channel = 0; channel < expected.length; channel++) {
    expect(actual[channel]!.length).toBe(expected[channel]!.length);
    expect(Array.from(actual[channel]!)).toEqual(Array.from(expected[channel]!));
  }
}

describe("pcm collector", () => {
  it("de-interleaves mono from one chunk", () => {
    const channels = ramp(1, 1_000);
    const actual = collect(interleave(channels), 1, [1_000_000]);
    expectSameChannels(actual, channels);
    expect(actual[0]!.length).toBe(1_000);
  });

  it("keeps stereo channels separate", () => {
    const channels = ramp(2, 4_096);
    expectSameChannels(collect(interleave(channels), 2, [1_000_000]), channels);
  });

  it("carries samples split across awkward chunk sizes", () => {
    // 1, 2, 3 and 7 byte pushes split samples and frames at every offset.
    const channels = ramp(2, 257);
    expectSameChannels(collect(interleave(channels), 2, [1, 2, 3, 7]), channels);
  });

  it("carries fragments across pipe-sized chunks", () => {
    const channels = ramp(2, 70_000);
    expectSameChannels(collect(interleave(channels), 2, [65_536, 8_191]), channels);
  });

  it("drops a trailing partial frame but keeps the samples it saw", () => {
    const collector = createPcmCollector(2);
    const bytes = interleave(ramp(2, 5));
    collector.push(bytes);
    expect(collector.frameCount).toBe(5);
    collector.push(bytes.subarray(0, 12));
    expect(collector.sampleCount).toBe(13);
    expect(collector.frameCount).toBe(6);
  });

  it("returns nothing before any sample arrived", () => {
    const collector = createPcmCollector(2);
    expect(collector.toChannels()).toEqual([]);
    collector.push(Buffer.alloc(2));
    expect(collector.frameCount).toBe(0);
    expect(collector.toChannels()).toEqual([]);
  });

  it("returns exactly sized arrays instead of views over growth slack", () => {
    const channels = ramp(1, 10);
    const [mono] = collect(interleave(channels), 1, [1_000_000]);
    expect(mono!.length).toBe(10);
    expect(mono!.buffer.byteLength).toBe(10 * 4);
  });

  it("realigns a chunk that does not start on a four-byte boundary", () => {
    const channels = ramp(2, 129);
    const data = interleave(channels);
    // One spare byte in front shifts the view off the float grid without
    // changing the bytes the collector receives.
    const backing = Buffer.alloc(data.length + 4);
    data.copy(backing, 1);
    const shifted = backing.subarray(1, 1 + data.length);
    const collector = createPcmCollector(2);
    collector.push(shifted);
    expectSameChannels(collector.toChannels(), channels);
  });
});
