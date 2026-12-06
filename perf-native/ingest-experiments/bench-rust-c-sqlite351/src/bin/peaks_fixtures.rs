//! Generates `benchmarks/fixtures/peaks/*.wav` exactly as specified in
//! `benchmarks/CONTRACT.md`, for use only when the Node fixture generator
//! (`benchmarks/bench-node/generate-fixtures.mjs`) is not available.
//!
//! ```text
//! long-5m-stereo16.wav  48 kHz, stereo, int16, 300 s
//! short-1m-stereo24.wav 48 kHz, stereo, 24-bit, 60 s
//! mono-1m-16.wav        48 kHz, mono, int16, 60 s
//!
//! left  = int16(12000*sin(2*pi*440*n/48000) + 8000*sin(2*pi*1234*n/48000))
//! right = same, with +pi/3 added to both sines
//! ```
//!
//! 24-bit files scale the same waveform by 256 so the relative amplitude is
//! identical. Canonical 44-byte headers.

use std::f64::consts::PI;
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};

const SAMPLE_RATE: u32 = 48_000;

fn wav_header(channels: u16, bits: u16, frames: usize) -> [u8; 44] {
    let bytes_per_sample = (bits / 8) as u32;
    let block_align = channels as u32 * bytes_per_sample;
    let data_bytes = frames as u32 * block_align;
    let mut header = [0u8; 44];
    header[0..4].copy_from_slice(b"RIFF");
    header[4..8].copy_from_slice(&(36 + data_bytes).to_le_bytes());
    header[8..12].copy_from_slice(b"WAVE");
    header[12..16].copy_from_slice(b"fmt ");
    header[16..20].copy_from_slice(&16u32.to_le_bytes());
    header[20..22].copy_from_slice(&1u16.to_le_bytes()); // PCM
    header[22..24].copy_from_slice(&channels.to_le_bytes());
    header[24..28].copy_from_slice(&SAMPLE_RATE.to_le_bytes());
    header[28..32].copy_from_slice(&(SAMPLE_RATE * block_align).to_le_bytes());
    header[32..34].copy_from_slice(&(block_align as u16).to_le_bytes());
    header[34..36].copy_from_slice(&bits.to_le_bytes());
    header[36..40].copy_from_slice(b"data");
    header[40..44].copy_from_slice(&data_bytes.to_le_bytes());
    header
}

fn tone(n: usize, phase: f64) -> f64 {
    let fundamental = 2.0 * PI * 440.0 * n as f64 / SAMPLE_RATE as f64;
    let overtone = 2.0 * PI * 1234.0 * n as f64 / SAMPLE_RATE as f64;
    12_000.0 * (fundamental + phase).sin() + 8_000.0 * (overtone + phase).sin()
}

fn clamp(value: f64, min: i64, max: i64) -> i64 {
    if !value.is_finite() {
        return 0;
    }
    let truncated = value.trunc() as i64;
    truncated.clamp(min, max)
}

fn write_wav(
    path: &Path,
    channels: u16,
    bits: u16,
    frames: usize,
    scale: f64,
) -> std::io::Result<()> {
    let file = File::create(path)?;
    let mut writer = BufWriter::with_capacity(1 << 20, file);
    writer.write_all(&wav_header(channels, bits, frames))?;

    let bytes_per_sample = (bits / 8) as usize;
    let block_align = channels as usize * bytes_per_sample;
    let mut block = vec![0u8; block_align * 4096];
    let phases = [0.0f64, PI / 3.0];

    let mut frame = 0usize;
    while frame < frames {
        let count = (frames - frame).min(4096);
        for offset in 0..count {
            let n = frame + offset;
            for channel in 0..channels as usize {
                let value = clamp(
                    tone(n, phases[channel % 2]) * scale,
                    -(1i64 << (bits - 1)),
                    (1i64 << (bits - 1)) - 1,
                );
                let position = (offset * block_align) + channel * bytes_per_sample;
                match bytes_per_sample {
                    2 => {
                        block[position..position + 2].copy_from_slice(&(value as i16).to_le_bytes())
                    }
                    3 => {
                        let raw = (value as i32) as u32;
                        block[position..position + 3].copy_from_slice(&raw.to_le_bytes()[0..3]);
                    }
                    _ => unreachable!("only 16- and 24-bit fixtures"),
                }
            }
        }
        writer.write_all(&block[..count * block_align])?;
        frame += count;
    }
    writer.flush()
}

fn main() -> std::io::Result<()> {
    let mut root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    root.pop();
    let peaks = root.join("fixtures").join("peaks");
    fs::create_dir_all(&peaks)?;

    let jobs: [(&str, u16, u16, usize, f64); 3] = [
        (
            "long-5m-stereo16.wav",
            2,
            16,
            300 * SAMPLE_RATE as usize,
            1.0,
        ),
        (
            "short-1m-stereo24.wav",
            2,
            24,
            60 * SAMPLE_RATE as usize,
            256.0,
        ),
        ("mono-1m-16.wav", 1, 16, 60 * SAMPLE_RATE as usize, 1.0),
    ];

    for (name, channels, bits, frames, scale) in jobs {
        let path = peaks.join(name);
        write_wav(&path, channels, bits, frames, scale)?;
        let size = fs::metadata(&path)?.len();
        println!("{name}: {frames} frames, {channels} ch, {bits}-bit, {size} bytes");
    }
    println!("wrote {}", peaks.display());
    Ok(())
}
