/**
 * EBU R128 / ITU-R BS.1770 measurement for locally decoded Library audio.
 *
 * The implementation is deliberately dependency-free so it can be unit
 * tested against synthetic reference signals: K-weighting biquads derived
 * for the actual sample rate, 400 ms gating blocks with 100 ms hop, the
 * absolute (-70 LUFS) and relative (-10 LU) gates, and a 4x oversampled
 * true-peak estimate. Audio is decoded to stereo 48 kHz by `decode.ts`
 * before this runs.
 *
 * Known approximation: true peak uses 4x cubic (Catmull-Rom) interpolation
 * rather than the longer FIR mandated for a certified BS.1770 meter. It is
 * an audition aid, not a broadcast compliance measurement.
 */

/** Bumped when the measurement algorithm changes; invalidates cached rows. */
export const ANALYZER_VERSION = 1;

/** Analysis always decodes to this rate so the standard coefficients apply. */
export const ANALYSIS_SAMPLE_RATE = 48_000;

export const R128_BLOCK_SECONDS = 0.4;
export const R128_HOP_SECONDS = 0.1;
export const R128_ABSOLUTE_GATE_LUFS = -70;
export const R128_RELATIVE_GATE_LU = 10;
export const TRUE_PEAK_OVERSAMPLE = 4;
const TRUE_PEAK_HALF_TAPS = 8;
const TRUE_PEAK_TAPS = TRUE_PEAK_HALF_TAPS * 2;

export type LoudnessMeasurement = {
  samplePeakDb: number | null;
  truePeakDb: number | null;
  integratedLufs: number | null;
  durationSeconds: number;
};

type Biquad = {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
};

function toDb(amplitude: number): number | null {
  return amplitude > 0 ? 20 * Math.log10(amplitude) : null;
}

/**
 * Stage 1 K-weighting: the high shelf from ITU-R BS.1770-4. The analog
 * prototype constants are the ones libebur128/pyloudnorm publish; deriving
 * them per rate keeps the function honest if a caller measures at 44.1 kHz.
 */
export function kWeightingShelf(sampleRate: number): Biquad {
  const f0 = 1681.974450955533;
  const gainDb = 3.999843853973347;
  const q = 0.7071752369554196;
  const k = Math.tan((Math.PI * f0) / sampleRate);
  const vh = 10 ** (gainDb / 20);
  const vb = vh ** 0.4996667741545416;
  const a0 = 1 + k / q + k * k;
  return {
    b0: (vh + (vb * k) / q + k * k) / a0,
    b1: (2 * (k * k - vh)) / a0,
    b2: (vh - (vb * k) / q + k * k) / a0,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / q + k * k) / a0,
  };
}

/** Stage 2 K-weighting: the RLB high-pass from ITU-R BS.1770-4. */
export function kWeightingHighPass(sampleRate: number): Biquad {
  const f0 = 38.13547087602444;
  const q = 0.5003270373238773;
  const k = Math.tan((Math.PI * f0) / sampleRate);
  const a0 = 1 + k / q + k * k;
  return {
    b0: 1,
    b1: -2,
    b2: 1,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / q + k * k) / a0,
  };
}

/** Direct-form-II-transposed biquad. Returns a new array; input is untouched. */
export function applyBiquad(input: Float32Array, coeffs: Biquad): Float32Array {
  const output = new Float32Array(input.length);
  let z1 = 0;
  let z2 = 0;
  for (let index = 0; index < input.length; index++) {
    const sample = input[index]!;
    const value = coeffs.b0 * sample + z1;
    z1 = coeffs.b1 * sample - coeffs.a1 * value + z2;
    z2 = coeffs.b2 * sample - coeffs.a2 * value;
    output[index] = value;
  }
  return output;
}

/** Apply both K-weighting stages. */
export function kWeight(channel: Float32Array, sampleRate: number): Float32Array {
  return applyBiquad(
    applyBiquad(channel, kWeightingShelf(sampleRate)),
    kWeightingHighPass(sampleRate),
  );
}

/**
 * Windowed-sinc phase kernels for 4x oversampling. Each phase interpolates
 * one quarter-sample step; the kernels are normalised to unity DC gain.
 */
function buildTruePeakKernels(): Float64Array[] {
  const kernels: Float64Array[] = [];
  for (let phase = 0; phase < TRUE_PEAK_OVERSAMPLE; phase++) {
    const offset = phase / TRUE_PEAK_OVERSAMPLE;
    const kernel = new Float64Array(TRUE_PEAK_TAPS);
    let sum = 0;
    for (let tap = 0; tap < TRUE_PEAK_TAPS; tap++) {
      const distance = tap - TRUE_PEAK_HALF_TAPS + 1 - offset;
      const sinc =
        distance === 0
          ? 1
          : Math.sin(Math.PI * distance) / (Math.PI * distance);
      const normalized = distance / TRUE_PEAK_HALF_TAPS;
      const window =
        Math.abs(normalized) >= 1
          ? 0
          : 0.42 +
            0.5 * Math.cos(Math.PI * normalized) +
            0.08 * Math.cos(2 * Math.PI * normalized);
      const coefficient = sinc * window;
      kernel[tap] = coefficient;
      sum += coefficient;
    }
    if (sum !== 0) {
      for (let tap = 0; tap < TRUE_PEAK_TAPS; tap++) {
        kernel[tap] = kernel[tap]! / sum;
      }
    }
    kernels.push(kernel);
  }
  return kernels;
}

const TRUE_PEAK_KERNELS = buildTruePeakKernels();

/**
 * 4x oversampled peak estimate per channel. A windowed-sinc interpolator
 * recovers the inter-sample crest; the raw samples are always included, so
 * the result can never read below sample peak.
 */
export function truePeakOfChannel(channel: Float32Array): number {
  let maximum = 0;
  const length = channel.length;
  for (let index = 0; index < length; index++) {
    const sample = Math.abs(channel[index]!);
    if (sample > maximum) maximum = sample;
  }
  if (length < 2) return maximum;

  for (let index = 0; index < length; index++) {
    for (let phase = 1; phase < TRUE_PEAK_OVERSAMPLE; phase++) {
      const kernel = TRUE_PEAK_KERNELS[phase]!;
      let value = 0;
      for (let tap = 0; tap < TRUE_PEAK_TAPS; tap++) {
        const source = index + tap - TRUE_PEAK_HALF_TAPS + 1;
        if (source >= 0 && source < length) {
          value += channel[source]! * kernel[tap]!;
        }
      }
      const absolute = Math.abs(value);
      if (absolute > maximum) maximum = absolute;
    }
  }
  return maximum;
}

function meanSquareOfBlock(
  channels: Float32Array[],
  start: number,
  length: number,
): number {
  let energy = 0;
  for (const channel of channels) {
    let sum = 0;
    const end = Math.min(channel.length, start + length);
    for (let index = start; index < end; index++) {
      const value = channel[index]!;
      sum += value * value;
    }
    energy += sum;
  }
  return energy / length;
}

/**
 * Measure sample peak, true peak and gated integrated loudness from decoded
 * channels. Mono input is measured as one channel; callers that decode to
 * stereo get the standard stereo summation.
 */
export function measureLoudness(
  channels: Float32Array[],
  sampleRate: number,
): LoudnessMeasurement {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error("Sample rate must be a positive number");
  }
  if (channels.length === 0) {
    throw new Error("At least one channel is required");
  }

  let durationSamples = 0;
  let samplePeak = 0;
  let truePeak = 0;
  for (const channel of channels) {
    durationSamples = Math.max(durationSamples, channel.length);
    for (let index = 0; index < channel.length; index++) {
      const absolute = Math.abs(channel[index]!);
      if (absolute > samplePeak) samplePeak = absolute;
    }
    const channelTruePeak = truePeakOfChannel(channel);
    if (channelTruePeak > truePeak) truePeak = channelTruePeak;
  }

  const weighted = channels.map((channel) => kWeight(channel, sampleRate));
  const blockSamples = Math.max(1, Math.round(R128_BLOCK_SECONDS * sampleRate));
  const hopSamples = Math.max(1, Math.round(R128_HOP_SECONDS * sampleRate));

  const blockEnergies: number[] = [];
  const blockLevels: number[] = [];
  if (durationSamples <= blockSamples) {
    // SFX shorter than one gating block: measure the whole signal rather
    // than padding it with silence, so a 200 ms one-shot keeps its level.
    const length = Math.max(1, durationSamples);
    const energy = meanSquareOfBlock(weighted, 0, length);
    if (energy > 0) {
      blockEnergies.push(energy);
      blockLevels.push(-0.691 + 10 * Math.log10(energy));
    }
  } else {
    for (let start = 0; start + blockSamples <= durationSamples; start += hopSamples) {
      const energy = meanSquareOfBlock(weighted, start, blockSamples);
      // Gating blocks in digital silence carry no loudness and are dropped
      // before the absolute gate; keeping -Infinity would poison the mean.
      if (energy > 0) {
        blockEnergies.push(energy);
        blockLevels.push(-0.691 + 10 * Math.log10(energy));
      }
    }
  }

  let integratedLufs: number | null = null;
  if (blockEnergies.length > 0) {
    let absoluteEnergy = 0;
    let absoluteCount = 0;
    for (let index = 0; index < blockLevels.length; index++) {
      if (blockLevels[index]! >= R128_ABSOLUTE_GATE_LUFS) {
        absoluteEnergy += blockEnergies[index]!;
        absoluteCount++;
      }
    }
    if (absoluteCount > 0) {
      const absoluteMean = absoluteEnergy / absoluteCount;
      const relativeGate =
        -0.691 + 10 * Math.log10(absoluteMean) - R128_RELATIVE_GATE_LU;
      let gatedEnergy = 0;
      let gatedCount = 0;
      for (let index = 0; index < blockLevels.length; index++) {
        if (
          blockLevels[index]! >= R128_ABSOLUTE_GATE_LUFS &&
          blockLevels[index]! >= relativeGate
        ) {
          gatedEnergy += blockEnergies[index]!;
          gatedCount++;
        }
      }
      if (gatedCount > 0) {
        integratedLufs = -0.691 + 10 * Math.log10(gatedEnergy / gatedCount);
      }
    }
  }

  return {
    samplePeakDb: toDb(samplePeak),
    truePeakDb: toDb(truePeak),
    integratedLufs,
    durationSeconds: durationSamples / sampleRate,
  };
}
