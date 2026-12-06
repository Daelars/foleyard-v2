//! `metadata`: read at most the first 32 KiB of every file in
//! `fixtures/metadata/` and extract `[durationMs, sampleRate, channels,
//! bitDepth, codec]`.
//!
//! This is a line-by-line port of `bench-node/lib/audio-metadata.mjs`, which is
//! the reference for the pinned vocabulary and the completeness rules:
//!
//! * a container whose declared chunk/box extent runs past EOF fails;
//! * a frame/box chain that does not end exactly at EOF fails;
//! * `durationMs = round(samples / sampleRate * 1000)`;
//! * `bitDepth` is null for MP3 and AAC.
//!
//! A failed file contributes `[null,null,null,null,null]`; nothing is thrown.

use std::fmt::Write as FmtWrite;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::thread;

use crate::bench::Outcome;
use crate::harness::{measure, FixtureInfo, Res, RunResult};
use crate::{util, walk};

const METADATA_WINDOW: usize = 32 * 1024;

#[derive(Clone, Copy)]
struct Meta {
    duration_ms: i64,
    sample_rate: u32,
    channels: u32,
    bit_depth: Option<u32>,
    codec: &'static str,
}

impl Meta {
    fn append_json(&self, output: &mut String) {
        let _ = write!(
            output,
            "[{},{},{},",
            self.duration_ms, self.sample_rate, self.channels
        );
        match self.bit_depth {
            Some(bits) => {
                let _ = write!(output, "{bits}");
            }
            None => output.push_str("null"),
        }
        output.push_str(",\"");
        output.push_str(self.codec);
        output.push_str("\"]");
    }
}

fn u16le(bytes: &[u8], offset: usize) -> Option<u16> {
    bytes
        .get(offset..offset + 2)
        .map(|slice| u16::from_le_bytes([slice[0], slice[1]]))
}

fn u32le(bytes: &[u8], offset: usize) -> Option<u32> {
    bytes
        .get(offset..offset + 4)
        .map(|slice| u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn u16be(bytes: &[u8], offset: usize) -> Option<u16> {
    bytes
        .get(offset..offset + 2)
        .map(|slice| u16::from_be_bytes([slice[0], slice[1]]))
}

fn u32be(bytes: &[u8], offset: usize) -> Option<u32> {
    bytes
        .get(offset..offset + 4)
        .map(|slice| u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn round_ms(samples: f64, sample_rate: f64) -> i64 {
    (samples / sample_rate * 1000.0).round() as i64
}

fn pcm_codec(bits: u16, big_endian: bool) -> Option<&'static str> {
    if big_endian {
        return Some(match bits {
            8 => "pcm_s8",
            16 => "pcm_s16be",
            24 => "pcm_s24be",
            _ => "pcm_s32be",
        });
    }
    Some(match bits {
        8 => "pcm_u8",
        16 => "pcm_s16le",
        24 => "pcm_s24le",
        32 => "pcm_s32le",
        _ => return None,
    })
}

fn float_codec(bits: u16) -> Option<&'static str> {
    match bits {
        32 => Some("pcm_f32le"),
        64 => Some("pcm_f64le"),
        _ => None,
    }
}

fn parse_wav(buf: &[u8], size: u64, complete: bool) -> Option<Meta> {
    if buf.len() < 12 {
        return None;
    }
    if &buf[0..4] != b"RIFF" || &buf[8..12] != b"WAVE" {
        return None;
    }
    let riff_end = u32le(buf, 4)? as u64 + 8;
    if complete && riff_end != size {
        return None;
    }
    // Declared extents are validated against the whole file; a chunk body that
    // extends past the read window simply ends the walk, because only the
    // header fields matter.
    let limit = (buf.len() as u64).min(riff_end);

    let mut sample_rate = 0u32;
    let mut channels = 0u16;
    let mut bits = 0u16;
    let mut alignment = 0u16;
    let mut format = 0u16;
    let mut data_length: Option<u32> = None;

    let mut offset = 12usize;
    while (offset as u64) + 8 <= limit {
        let id = buf.get(offset..offset + 4)?;
        let length = u32le(buf, offset + 4)? as u64;
        let start = offset as u64 + 8;
        if start + length > size {
            return None;
        }
        if id == b"data" && data_length.is_none() {
            data_length = Some(length as u32);
        }
        if start + length > limit {
            break;
        }
        if id == b"fmt " {
            if length < 16 {
                return None;
            }
            let base = start as usize;
            format = u16le(buf, base)?;
            channels = u16le(buf, base + 2)?;
            sample_rate = u32le(buf, base + 4)?;
            alignment = u16le(buf, base + 12)?;
            bits = u16le(buf, base + 14)?;
            if format == 0xfffe {
                if length < 40 {
                    return None;
                }
                format = u16le(buf, base + 24)?;
            }
        }
        offset = (start + length + (length % 2)) as usize;
    }

    let data_length = data_length?;
    if sample_rate == 0 || channels == 0 || bits == 0 || alignment == 0 {
        return None;
    }
    if alignment as u32 != channels as u32 * (bits as u32 / 8) {
        return None;
    }
    let codec = if format == 3 {
        float_codec(bits)?
    } else if format == 1 {
        pcm_codec(bits, false)?
    } else {
        return None;
    };
    let frames = (data_length / alignment as u32) as f64;
    Some(Meta {
        duration_ms: round_ms(frames, sample_rate as f64),
        sample_rate,
        channels: channels as u32,
        bit_depth: Some(bits as u32),
        codec,
    })
}

fn read_extended_float(bytes: &[u8], offset: usize) -> Option<f64> {
    let head = bytes.get(offset..offset + 10)?;
    let sign = if head[0] & 0x80 != 0 { -1.0 } else { 1.0 };
    let exponent = (((head[0] & 0x7f) as i32) << 8) | head[1] as i32;
    let mantissa = u64::from_be_bytes([
        head[2], head[3], head[4], head[5], head[6], head[7], head[8], head[9],
    ]);
    if exponent == 0 && mantissa == 0 {
        return Some(0.0);
    }
    Some(sign * (mantissa as f64) * 2f64.powi(exponent - 16383 - 63))
}

fn parse_aiff(buf: &[u8], size: u64, complete: bool) -> Option<Meta> {
    if buf.len() < 12 {
        return None;
    }
    if &buf[0..4] != b"FORM" {
        return None;
    }
    let form_type = buf.get(8..12)?;
    if form_type != b"AIFF" && form_type != b"AIFC" {
        return None;
    }
    let form_end = u32be(buf, 4)? as u64 + 8;
    if complete && form_end != size {
        return None;
    }
    let limit = (buf.len() as u64).min(form_end);

    let mut channels = 0u16;
    let mut frames = 0u32;
    let mut bits = 0u16;
    let mut sample_rate = 0.0f64;
    let mut compression: [u8; 4] = *b"NONE";
    let mut saw_sound = false;

    let mut offset = 12usize;
    while (offset as u64) + 8 <= limit {
        let id = buf.get(offset..offset + 4)?;
        let length = u32be(buf, offset + 4)? as u64;
        let start = offset as u64 + 8;
        if start + length > size {
            return None;
        }
        if id == b"SSND" {
            saw_sound = true;
        }
        if start + length > limit {
            break;
        }
        if id == b"COMM" {
            if length < 18 {
                return None;
            }
            let base = start as usize;
            channels = u16be(buf, base)?;
            frames = u32be(buf, base + 2)?;
            bits = u16be(buf, base + 6)?;
            sample_rate = read_extended_float(buf, base + 8)?;
            if form_type == b"AIFC" && length >= 22 {
                if let Some(slice) = buf.get(base + 18..base + 22) {
                    compression.copy_from_slice(slice);
                }
            }
        }
        offset = (start + length + (length % 2)) as usize;
    }

    if !saw_sound || channels == 0 || sample_rate == 0.0 {
        return None;
    }
    let codec = if &compression == b"sowt" {
        pcm_codec(bits, false)?
    } else if &compression == b"fl32" {
        "pcm_f32be"
    } else if &compression == b"fl64" {
        "pcm_f64be"
    } else {
        pcm_codec(bits, true)?
    };
    Some(Meta {
        duration_ms: round_ms(frames as f64, sample_rate),
        sample_rate: sample_rate.round() as u32,
        channels: channels as u32,
        bit_depth: Some(bits as u32),
        codec,
    })
}

const MP3_BITRATES_V1L3: [u32; 16] = [
    0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
];
const MP3_RATES_V1: [u32; 3] = [44_100, 48_000, 32_000];

fn parse_mp3(buf: &[u8], size: u64, complete: bool) -> Option<Meta> {
    let mut offset = 0usize;
    if buf.len() >= 10 && &buf[0..3] == b"ID3" {
        let tag_size = (((buf[6] & 0x7f) as usize) << 21)
            | (((buf[7] & 0x7f) as usize) << 14)
            | (((buf[8] & 0x7f) as usize) << 7)
            | (buf[9] & 0x7f) as usize;
        offset = 10 + tag_size + if buf[5] & 0x10 != 0 { 10 } else { 0 };
    }

    let mut samples = 0u64;
    let mut sample_rate = 0u32;
    let mut channels = 0u32;
    let mut frames = 0u64;

    while offset + 4 <= buf.len() {
        if buf[offset] != 0xff || (buf[offset + 1] & 0xe0) != 0xe0 {
            return None;
        }
        let version = (buf[offset + 1] >> 3) & 3;
        let layer = (buf[offset + 1] >> 1) & 3;
        let bitrate_index = ((buf[offset + 2] >> 4) & 0x0f) as usize;
        let rate_index = ((buf[offset + 2] >> 2) & 3) as usize;
        let padding = ((buf[offset + 2] >> 1) & 1) as usize;
        if version != 3 || layer != 1 {
            return None;
        }
        let bitrate = MP3_BITRATES_V1L3[bitrate_index] * 1000;
        let rate = match MP3_RATES_V1.get(rate_index) {
            Some(rate) => *rate,
            None => return None,
        };
        if bitrate == 0 {
            return None;
        }
        let frame_length = (144 * bitrate / rate) as usize + padding;
        if (offset + frame_length) as u64 > size {
            return None;
        }
        if offset + frame_length > buf.len() {
            // Window ends mid-frame; everything we need is already counted.
            break;
        }
        if frames == 0 {
            sample_rate = rate;
            channels = if (buf[offset + 3] >> 6) & 3 == 3 { 1 } else { 2 };
        }
        samples += 1152;
        frames += 1;
        offset += frame_length;
    }

    if frames == 0 {
        return None;
    }
    if complete && offset as u64 != size {
        return None;
    }
    Some(Meta {
        duration_ms: round_ms(samples as f64, sample_rate as f64),
        sample_rate,
        channels,
        bit_depth: None,
        codec: "mp3",
    })
}

fn parse_flac(buf: &[u8], size: u64, complete: bool) -> Option<Meta> {
    if buf.len() < 42 || &buf[0..4] != b"fLaC" {
        return None;
    }
    let mut offset = 4usize;
    let mut info: Option<(u32, u32, u32, u64)> = None;
    loop {
        if offset + 4 > buf.len() {
            if complete {
                return None;
            }
            break;
        }
        let header = buf[offset];
        let last = header & 0x80 != 0;
        let kind = header & 0x7f;
        let length = ((buf[offset + 1] as usize) << 16)
            | ((buf[offset + 2] as usize) << 8)
            | buf[offset + 3] as usize;
        if (offset + 4 + length) as u64 > size {
            return None;
        }
        if kind == 0 {
            if length < 34 {
                return None;
            }
            if offset + 4 + 34 > buf.len() {
                return None;
            }
            let base = offset + 4;
            let sample_rate = ((buf[base + 10] as u32) << 12)
                | ((buf[base + 11] as u32) << 4)
                | ((buf[base + 12] as u32) >> 4);
            let channels = (((buf[base + 12] >> 1) & 0x07) as u32) + 1;
            let bits = ((((buf[base + 12] & 0x01) as u32) << 4) | ((buf[base + 13] >> 4) as u32)) + 1;
            let total_samples = ((buf[base + 13] & 0x0f) as u64) * (1u64 << 32)
                + u32be(buf, base + 14)? as u64;
            info = Some((sample_rate, channels, bits, total_samples));
        }
        offset += 4 + length;
        if last {
            break;
        }
        if offset >= buf.len() {
            if complete {
                return None;
            }
            break;
        }
    }
    let (sample_rate, channels, bits, total_samples) = info?;
    if sample_rate == 0 {
        return None;
    }
    Some(Meta {
        duration_ms: round_ms(total_samples as f64, sample_rate as f64),
        sample_rate,
        channels,
        bit_depth: Some(bits),
        codec: "flac",
    })
}

#[derive(Clone, Copy)]
struct BoxRef {
    kind: [u8; 4],
    payload_start: usize,
    payload_end: usize,
}

fn boxes(buf: &[u8], start: usize, end: usize) -> Option<Vec<BoxRef>> {
    let mut out = Vec::new();
    let mut offset = start;
    while offset + 8 <= end {
        let mut size = u32be(buf, offset)? as u64;
        let mut header_size = 8u64;
        let mut kind = [0u8; 4];
        kind.copy_from_slice(buf.get(offset + 4..offset + 8)?);
        if size == 1 {
            if offset + 16 > end {
                return Some(out);
            }
            let high = u32be(buf, offset + 8)? as u64;
            let low = u32be(buf, offset + 12)? as u64;
            size = high * (1u64 << 32) + low;
            header_size = 16;
        } else if size == 0 {
            size = (end - offset) as u64;
        }
        if size < header_size || offset as u64 + size > end as u64 {
            return None;
        }
        out.push(BoxRef {
            kind,
            payload_start: offset + header_size as usize,
            payload_end: offset + size as usize,
        });
        offset += size as usize;
    }
    Some(out)
}

fn find_box(buf: &[u8], start: usize, end: usize, kind: &[u8; 4]) -> Option<BoxRef> {
    boxes(buf, start, end)?
        .into_iter()
        .find(|box_ref| &box_ref.kind == kind)
}

fn find_path(buf: &[u8], start: usize, end: usize, kinds: &[&[u8; 4]]) -> Option<BoxRef> {
    let mut cursor = start;
    let mut limit = end;
    let mut found = None;
    for kind in kinds {
        let box_ref = find_box(buf, cursor, limit, kind)?;
        cursor = box_ref.payload_start;
        limit = box_ref.payload_end;
        found = Some(box_ref);
    }
    found
}

fn parse_m4a(buf: &[u8], size: u64, complete: bool) -> Option<Meta> {
    // Top-level boxes are validated against `size`, which requires the whole
    // file to be inside the read window.
    if !complete || size as usize != buf.len() {
        return None;
    }
    find_box(buf, 0, buf.len(), b"ftyp")?;
    let moov = find_box(buf, 0, buf.len(), b"moov")?;

    for trak in boxes(buf, moov.payload_start, moov.payload_end)? {
        if &trak.kind != b"trak" {
            continue;
        }
        let handler = find_path(buf, trak.payload_start, trak.payload_end, &[b"mdia", b"hdlr"])?;
        let handler_kind = buf.get(handler.payload_start + 8..handler.payload_start + 12)?;
        if handler_kind != b"soun" {
            continue;
        }
        let mdhd = find_path(buf, trak.payload_start, trak.payload_end, &[b"mdia", b"mdhd"])?;
        let stsd = find_path(
            buf,
            trak.payload_start,
            trak.payload_end,
            &[b"mdia", b"minf", b"stbl", b"stsd"],
        )?;

        let version = *buf.get(mdhd.payload_start)?;
        let (timescale, duration) = if version == 1 {
            (
                u32be(buf, mdhd.payload_start + 20)?,
                u32be(buf, mdhd.payload_start + 24)? as u64 * (1u64 << 32)
                    + u32be(buf, mdhd.payload_start + 28)? as u64,
            )
        } else {
            (
                u32be(buf, mdhd.payload_start + 12)?,
                u32be(buf, mdhd.payload_start + 16)? as u64,
            )
        };
        if timescale == 0 {
            continue;
        }
        let entry_count = u32be(buf, stsd.payload_start + 4)?;
        if entry_count == 0 {
            continue;
        }
        let entry_start = stsd.payload_start + 8;
        let entry_type = buf.get(entry_start + 4..entry_start + 8)?;
        if entry_type != b"mp4a" {
            return None;
        }
        let channels = u16be(buf, entry_start + 24)?;
        let sample_rate = u32be(buf, entry_start + 32)? as f64 / 65536.0;
        return Some(Meta {
            duration_ms: round_ms(duration as f64, timescale as f64),
            sample_rate: sample_rate.round() as u32,
            channels: channels as u32,
            bit_depth: None,
            codec: "aac",
        });
    }
    None
}
fn parse(extension: &str, buf: &[u8], size: u64, complete: bool) -> Option<Meta> {
    if extension.eq_ignore_ascii_case("wav") {
        parse_wav(buf, size, complete)
    } else if extension.eq_ignore_ascii_case("aiff") || extension.eq_ignore_ascii_case("aif") {
        parse_aiff(buf, size, complete)
    } else if extension.eq_ignore_ascii_case("mp3") {
        parse_mp3(buf, size, complete)
    } else if extension.eq_ignore_ascii_case("flac") {
        parse_flac(buf, size, complete)
    } else if extension.eq_ignore_ascii_case("m4a") {
        parse_m4a(buf, size, complete)
    } else {
        None
    }
}

fn extension_of(name: &str) -> &str {
    match name.rfind('.') {
        Some(index) if index > 0 => &name[index + 1..],
        _ => "",
    }
}

fn read_window(path: &Path, size: u64, buffer: &mut Vec<u8>) -> std::io::Result<()> {
    let mut file = fs::File::open(path)?;
    let wanted = size.min(METADATA_WINDOW as u64) as usize;
    buffer.clear();
    file.by_ref().take(wanted as u64).read_to_end(buffer)?;
    Ok(())
}

fn probe(path: &Path, name: &str, size: u64, buffer: &mut Vec<u8>) -> Option<Meta> {
    read_window(path, size, buffer).ok()?;
    let complete = size <= buffer.len() as u64;
    parse(extension_of(name), buffer, size, complete)
}

pub fn run(fixtures: &Path, runs: usize, warmup: usize) -> Res<Outcome> {
    let root = fixtures.join("metadata");
    if !root.is_dir() {
        return Err(format!("fixture directory not found: {}", root.display()).into());
    }

    let tree = walk::collect(&root)?;
    if tree.files.is_empty() {
        return Err(format!("no files in {}", root.display()).into());
    }
    let entries: Vec<(PathBuf, String, u64)> = tree
        .files
        .iter()
        .map(|entry| {
            let name = entry
                .relative
                .rsplit('/')
                .next()
                .unwrap_or(entry.relative.as_str())
                .to_string();
            (
                root.join(entry.relative.replace('/', std::path::MAIN_SEPARATOR_STR)),
                name,
                entry.size,
            )
        })
        .collect();

    let mut failed = 0usize;
    let measurement = measure(runs, warmup, "phase", || {
        let mut json = String::with_capacity(entries.len() * 64);
        json.push('[');
        failed = 0;
        let worker_count = thread::available_parallelism()
            .map(|count| count.get())
            .unwrap_or(1)
            .min(entries.len());
        let chunk_size = entries.len().div_ceil(worker_count);
        let parsed = thread::scope(|scope| -> Result<Vec<Option<Meta>>, String> {
            let handles: Vec<_> = entries
                .chunks(chunk_size)
                .map(|chunk| {
                    scope.spawn(move || {
                        let mut buffer = Vec::with_capacity(METADATA_WINDOW);
                        chunk
                            .iter()
                            .map(|(path, name, size)| probe(path, name, *size, &mut buffer))
                            .collect::<Vec<_>>()
                    })
                })
                .collect();
            let mut ordered = Vec::with_capacity(entries.len());
            for handle in handles {
                ordered.extend(
                    handle
                        .join()
                        .map_err(|_| "metadata worker panicked".to_string())?,
                );
            }
            Ok(ordered)
        })?;
        for (index, meta) in parsed.iter().enumerate() {
            if meta.is_none() {
                failed += 1;
            }
            if index > 0 {
                json.push(',');
            }
            match meta {
                Some(meta) => meta.append_json(&mut json),
                None => json.push_str("[null,null,null,null,null]"),
            }
        }
        json.push(']');
        Ok(RunResult {
            output_hash: util::sha256_prefixed(json.as_bytes()),
            checksum: format!("files={},failed={}", entries.len(), failed),
            phases: Vec::new(),
        })
    })?;

    let fixture = FixtureInfo {
        path: util::display_path(&root),
        files: entries.len() as u64,
        bytes: tree.total_bytes,
    };
    Ok(Outcome {
        fixture,
        measurement,
        notes: vec![
            format!("reads at most the first {METADATA_WINDOW} bytes per file"),
            "tuples are [durationMs, sampleRate, channels, bitDepth, codec]; a failed parse hashes as [null,null,null,null,null]".to_string(),
            "durationMs is round(samples/sampleRate*1000); bitDepth null for mp3 and aac".to_string(),
            format!("parsed={} failed={failed}", entries.len() - failed),
        ],
    })
}
