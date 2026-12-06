//! `peaks`: reduce every WAV in `fixtures/peaks` to 512 normalized peaks using
//! the algorithm from `src/lib/waveform-generator.ts`.
//!
//! Parity notes:
//! * one f64 accumulator and one counter per bin, per file;
//! * accumulation order is frame ascending, channel ascending inside a frame;
//! * a frame belongs to `bin = min(511, floor(frame * 512 / frames))`;
//! * each sample contributes `min(1, |sample|)` in f64;
//! * bins are divided by their channel-sample count, then by
//!   `max(bin max, 0.001)`, and finally rounded to f32 for the hash.
//!
//! Block size does not affect the result because the loops are per frame, so we
//! read the whole file once instead of streaming in 64 KiB chunks.

use std::fs;
use std::path::Path;
use std::thread;

use crate::bench::Outcome;
use crate::harness::{measure, FixtureInfo, Res, RunResult};
use crate::{util, walk};

pub const PEAK_COUNT: usize = 512;

struct Wav {
    format: u16,
    channels: usize,
    bits: u16,
    alignment: usize,
    data_start: usize,
    frames: usize,
}

const EXTENSIBLE_GUID_TAIL: [u8; 12] = [
    0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71,
];

fn u16_at(bytes: &[u8], offset: usize) -> Option<u16> {
    bytes
        .get(offset..offset + 2)
        .map(|slice| u16::from_le_bytes([slice[0], slice[1]]))
}

fn u32_at(bytes: &[u8], offset: usize) -> Option<u32> {
    bytes.get(offset..offset + 4).map(|slice| {
        u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]])
    })
}

fn parse_wav(bytes: &[u8]) -> Option<Wav> {
    if bytes.len() < 12 {
        return None;
    }
    if &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return None;
    }
    let size = bytes.len() as u64;
    let riff_end = (u32_at(bytes, 4)? as u64 + 8).min(size);

    let mut format = 0u16;
    let mut channels = 0usize;
    let mut bits = 0u16;
    let mut alignment = 0usize;
    let mut data_start = 0usize;
    let mut data_len = 0usize;

    let mut offset = 12usize;
    while (offset as u64) + 8 <= riff_end {
        let id = bytes.get(offset..offset + 4)?;
        let length = u32_at(bytes, offset + 4)? as u64;
        let start = offset + 8;
        if (start as u64) + length > riff_end {
            return None;
        }
        if id == b"fmt " {
            if length < 16 {
                return None;
            }
            let read_len = length.min(40) as usize;
            let header = bytes.get(start..start + read_len)?;
            format = u16_at(header, 0)?;
            channels = u16_at(header, 2)? as usize;
            alignment = u16_at(header, 12)? as usize;
            bits = u16_at(header, 14)?;
            if format == 0xfffe {
                // WAVE_FORMAT_EXTENSIBLE carries the PCM/IEEE subtype in its GUID.
                if length < 40
                    || u16_at(header, 16)? < 22
                    || header.get(28..40)? != EXTENSIBLE_GUID_TAIL
                {
                    return None;
                }
                format = u32_at(header, 24)? as u16;
            }
        } else if id == b"data" && data_start == 0 {
            data_start = start;
            data_len = length as usize;
        }
        offset = start + length as usize + (length % 2) as usize;
    }

    let byte_width = bits as usize / 8;
    if byte_width == 0
        || channels == 0
        || channels > 64
        || alignment != channels * byte_width
        || data_start == 0
    {
        return None;
    }
    let supported = (format == 1 && matches!(bits, 8 | 16 | 24 | 32))
        || (format == 3 && matches!(bits, 32 | 64));
    if !supported {
        return None;
    }

    Some(Wav {
        format,
        channels,
        bits,
        alignment,
        data_start,
        frames: data_len / alignment,
    })
}

fn int_sample(bytes: &[u8], position: usize, width: usize) -> f64 {
    // Little-endian signed integer of `width` bytes, zero-extended then
    // sign-extended, matching Buffer.readIntLE.
    let mut value: i64 = 0;
    for index in 0..width {
        value |= (bytes[position + index] as i64) << (8 * index);
    }
    let shift = 64 - 8 * width as u32;
    let signed = (value << shift) >> shift;
    signed as f64
}

fn frame_boundary(bin: usize, frames: usize) -> usize {
    let numerator = bin as u128 * frames as u128;
    ((numerator + PEAK_COUNT as u128 - 1) / PEAK_COUNT as u128) as usize
}

fn compute_peaks(bytes: &[u8], wav: &Wav) -> Vec<f64> {
    let mut peaks = vec![0.0f64; PEAK_COUNT];
    let mut counts = vec![0u64; PEAK_COUNT];
    let frames = wav.frames;
    if frames == 0 {
        return peaks;
    }

    let data = &bytes[wav.data_start..];
    let frames_f = frames as f64;
    let bin_of = |frame: usize| -> usize {
        let index = ((frame as f64 * PEAK_COUNT as f64) / frames_f).floor() as usize;
        index.min(PEAK_COUNT - 1)
    };

    if wav.format == 1 && wav.bits == 16 {
        for bin in 0..PEAK_COUNT {
            let first_frame = frame_boundary(bin, frames);
            let end_frame = frame_boundary(bin + 1, frames);
            for frame in first_frame..end_frame {
                let base = frame * wav.alignment;
                for channel in 0..wav.channels {
                    let position = base + channel * 2;
                    let raw = i16::from_le_bytes([data[position], data[position + 1]]) as f64;
                    peaks[bin] += (raw / 32768.0).abs().min(1.0);
                    counts[bin] += 1;
                }
            }
        }
    } else if wav.format == 1 && wav.bits == 24 {
        for bin in 0..PEAK_COUNT {
            let first_frame = frame_boundary(bin, frames);
            let end_frame = frame_boundary(bin + 1, frames);
            for frame in first_frame..end_frame {
                let base = frame * wav.alignment;
                for channel in 0..wav.channels {
                    let position = base + channel * 3;
                    let value = (data[position] as i32)
                        | ((data[position + 1] as i32) << 8)
                        | ((data[position + 2] as i32) << 16);
                    let sample = ((value << 8) >> 8) as f64 / 8_388_608.0;
                    peaks[bin] += sample.abs().min(1.0);
                    counts[bin] += 1;
                }
            }
        }
    } else {
        let width = wav.bits as usize / 8;
        for frame in 0..frames {
            let bin = bin_of(frame);
            let base = frame * wav.alignment;
            for channel in 0..wav.channels {
                let position = base + channel * width;
                let sample = if wav.format == 3 {
                    if wav.bits == 32 {
                        let raw = f32::from_le_bytes([
                            data[position],
                            data[position + 1],
                            data[position + 2],
                            data[position + 3],
                        ]);
                        raw as f64
                    } else {
                        f64::from_le_bytes([
                            data[position],
                            data[position + 1],
                            data[position + 2],
                            data[position + 3],
                            data[position + 4],
                            data[position + 5],
                            data[position + 6],
                            data[position + 7],
                        ])
                    }
                } else if wav.bits == 8 {
                    (data[position] as f64 - 128.0) / 128.0
                } else {
                    int_sample(data, position, width) / 2f64.powi(wav.bits as i32 - 1)
                };
                peaks[bin] += if sample.is_finite() {
                    sample.abs().min(1.0)
                } else {
                    0.0
                };
                counts[bin] += 1;
            }
        }
    }

    for (index, peak) in peaks.iter_mut().enumerate() {
        *peak = if counts[index] == 0 {
            0.0
        } else {
            *peak / counts[index] as f64
        };
    }
    let maximum = peaks.iter().cloned().fold(0.0f64, f64::max).max(0.001);
    for peak in peaks.iter_mut() {
        *peak /= maximum;
    }
    peaks
}

struct FileResult {
    peaks: Vec<f64>,
    supported: bool,
}

fn peaks_for_file(path: &Path) -> Res<FileResult> {
    let bytes = fs::read(path)?;
    match parse_wav(&bytes) {
        Some(wav) => Ok(FileResult {
            peaks: compute_peaks(&bytes, &wav),
            supported: true,
        }),
        // Unsupported/corrupt files contribute the neutral all-zero waveform,
        // exactly like generateWaveform's `neutral()`.
        None => Ok(FileResult {
            peaks: vec![0.0; PEAK_COUNT],
            supported: false,
        }),
    }
}

pub fn run(fixtures: &Path, runs: usize, warmup: usize) -> Res<Outcome> {
    let root = fixtures.join("peaks");
    if !root.is_dir() {
        return Err(format!("fixture directory not found: {}", root.display()).into());
    }

    let tree = walk::collect(&root)?;
    let wavs: Vec<walk::Entry> = tree
        .files
        .into_iter()
        .filter(|entry| walk::extension(&entry.relative) == "wav")
        .collect();
    if wavs.is_empty() {
        return Err(format!("no WAV files in {}", root.display()).into());
    }
    let paths: Vec<_> = wavs
        .iter()
        .map(|entry| root.join(entry.relative.replace('/', std::path::MAIN_SEPARATOR_STR)))
        .collect();
    let labels: Vec<_> = wavs.iter().map(|entry| entry.relative.clone()).collect();

    let mut unsupported = 0usize;
    let measurement = measure(runs, warmup, "phase", || {
        let mut hash: Vec<u8> = Vec::with_capacity(paths.len() * PEAK_COUNT * 4);
        let mut sum = 0.0f64;
        let mut phases = Vec::with_capacity(paths.len());
        unsupported = 0;
        let processed = thread::scope(|scope| {
            let handles: Vec<_> = paths
                .iter()
                .map(|path| {
                    scope.spawn(move || {
                        let start = std::time::Instant::now();
                        peaks_for_file(path)
                            .map(|result| (result, start.elapsed().as_secs_f64() * 1000.0))
                            .map_err(|error| error.to_string())
                    })
                })
                .collect();
            handles
                .into_iter()
                .map(|handle| handle.join().map_err(|_| "peak worker panicked".to_string())?)
                .collect::<Result<Vec<_>, String>>()
        })?;
        for ((result, elapsed_ms), label) in processed.into_iter().zip(&labels) {
            phases.push((format!("file:{label}"), elapsed_ms));
            if !result.supported {
                unsupported += 1;
            }
            for peak in &result.peaks {
                hash.extend_from_slice(&(*peak as f32).to_le_bytes());
                sum += *peak;
            }
        }
        Ok(RunResult {
            output_hash: util::sha256_prefixed(&hash),
            checksum: format!("files={},peakSum={:.3}", paths.len(), sum),
            phases,
        })
    })?;

    let fixture = FixtureInfo {
        path: util::display_path(&root),
        files: paths.len() as u64,
        bytes: wavs.iter().map(|entry| entry.size).sum(),
    };
    let mut notes = vec![
        "peakCount=512; per-bin mean absolute amplitude, normalized by max (fallback 0.001)".to_string(),
        format!(
            "fileOrder={}",
            wavs.iter()
                .map(|entry| entry.relative.as_str())
                .collect::<Vec<_>>()
                .join(",")
        ),
    ];
    if unsupported > 0 {
        notes.push(format!("unsupportedFiles={unsupported} (all-zero peaks)"));
    }
    Ok(Outcome {
        fixture,
        measurement,
        notes,
    })
}
