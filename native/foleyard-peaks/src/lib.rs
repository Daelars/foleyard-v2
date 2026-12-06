//! Native peaks worker for Foleyard.
//!
//! Reduces a WAV file to [`PEAK_COUNT`] normalized peaks and holds the pieces
//! of the NDJSON request/response protocol so they can be unit-tested.
//! `src/main.rs` wires them to a long-lived process.
//!
//! The reduction is a port of `generateWaveform`'s WAV branch in
//! `src/lib/waveform-generator.ts` and must stay bit-for-bit identical to it:
//! same RIFF/chunk validation, same sample decoding, same bin assignment and
//! the same frame/channel accumulation order.

use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;

/// Number of peaks every response carries.
pub const PEAK_COUNT: usize = 512;
/// Program name in the protocol header.
pub const PROGRAM: &str = "foleyard-peaks";
/// Protocol version in the header.
pub const PROTOCOL: u32 = 1;

/// Data is streamed in blocks of about this many bytes (rounded down to a
/// whole number of frames). Peak bins only depend on the absolute frame index,
/// so the block size can never change the result.
const READ_CHUNK: u64 = 65_536;
/// `Math.max(...peaks, 0.001)` in the reference implementation.
const FLOOR_MAXIMUM: f64 = 0.001;
const WAVE_FORMAT_PCM: u32 = 1;
const WAVE_FORMAT_IEEE_FLOAT: u32 = 3;
const WAVE_FORMAT_EXTENSIBLE: u32 = 0xfffe;
/// Last 12 bytes of the KSDATAFORMAT_SUBTYPE_PCM/IEEE_FLOAT GUIDs.
const EXTENSIBLE_GUID_TAIL: [u8; 12] = [
    0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71,
];

/// One reduction result: 512 peaks plus whether the WAV was understood.
#[derive(Clone, Debug, PartialEq)]
pub struct Waveform {
    pub peaks: [f64; PEAK_COUNT],
    pub supported: bool,
}

impl Waveform {
    /// Unreadable or unsupported input: no peaks, `supported: false`.
    #[must_use]
    pub fn neutral() -> Self {
        Self {
            peaks: [0.0; PEAK_COUNT],
            supported: false,
        }
    }

    /// A valid WAV with no complete frame: zeros, `supported: true`.
    #[must_use]
    pub fn silent() -> Self {
        Self {
            peaks: [0.0; PEAK_COUNT],
            supported: true,
        }
    }
}

/// Runs a reduction, turning a panic into `None` instead of unwinding into the
/// protocol loop. The panic hook installed by the binary only logs; the worker
/// then answers that one request with neutral peaks and keeps serving.
pub fn guarded_reduce<F>(reduce: F) -> Option<Waveform>
where
    F: FnOnce() -> Waveform,
{
    catch_unwind(AssertUnwindSafe(reduce)).ok()
}

/// Reduces a WAV file to peaks. Never panics on bad input: every open, read or
/// format problem yields a neutral result.
#[must_use]
pub fn generate_peaks(path: &Path) -> Waveform {
    reduce_wav(path).unwrap_or_else(|_| Waveform::neutral())
}

fn reduce_wav(path: &Path) -> io::Result<Waveform> {
    let mut file = File::open(path)?;
    let size = file.metadata()?.len();
    let Some(layout) = parse_layout(&mut file, size)? else {
        return Ok(Waveform::neutral());
    };
    if layout.data_length < u64::from(layout.alignment) {
        return Ok(Waveform::silent());
    }
    reduce_frames(&mut file, &layout)
}

/// Chunk-walked WAV layout, mirroring the reference parser's accepted subset.
#[derive(Default)]
struct Layout {
    format: u32,
    channels: u16,
    alignment: u16,
    bits: u16,
    data_start: u64,
    data_length: u64,
}

fn parse_layout(file: &mut File, size: u64) -> io::Result<Option<Layout>> {
    let mut header = [0_u8; 40];
    read_exact_at(file, &mut header[..12], 0)?;
    if &header[0..4] != b"RIFF" || &header[8..12] != b"WAVE" {
        return Ok(None);
    }
    let riff_end = size.min(u64::from(u32_at(&header, 4)).saturating_add(8));

    let mut layout = Layout::default();
    let mut offset: u64 = 12;
    while offset.saturating_add(8) <= riff_end {
        read_exact_at(file, &mut header[..8], offset)?;
        let id = [header[0], header[1], header[2], header[3]];
        let length = u64::from(u32_at(&header, 4));
        let start = offset.saturating_add(8);
        if start.saturating_add(length) > riff_end {
            return Ok(None);
        }
        if &id == b"fmt " {
            if length < 16 {
                return Ok(None);
            }
            let read_length = length.min(40) as usize;
            read_exact_at(file, &mut header[..read_length], start)?;
            let mut format = u32::from(u16_at(&header, 0));
            layout.channels = u16_at(&header, 2);
            layout.alignment = u16_at(&header, 12);
            layout.bits = u16_at(&header, 14);
            if format == WAVE_FORMAT_EXTENSIBLE {
                // WAVE_FORMAT_EXTENSIBLE carries the PCM/IEEE subtype in its GUID.
                if length < 40 || u16_at(&header, 16) < 22 || header[28..40] != EXTENSIBLE_GUID_TAIL
                {
                    return Ok(None);
                }
                format = u32_at(&header, 24);
            }
            layout.format = format;
        } else if &id == b"data" && layout.data_start == 0 {
            layout.data_start = start;
            layout.data_length = length;
        }
        offset = start.saturating_add(length).saturating_add(length % 2);
    }

    let bytes = f64::from(layout.bits) / 8.0;
    if layout.channels == 0
        || layout.channels > 64
        || f64::from(layout.alignment) != f64::from(layout.channels) * bytes
        || layout.data_start == 0
    {
        return Ok(None);
    }
    let supported = match layout.format {
        WAVE_FORMAT_PCM => matches!(layout.bits, 8 | 16 | 24 | 32),
        WAVE_FORMAT_IEEE_FLOAT => matches!(layout.bits, 32 | 64),
        _ => false,
    };
    if !supported {
        return Ok(None);
    }
    Ok(Some(layout))
}

/// Streams the data chunk and accumulates one sum/count per peak bin.
fn reduce_frames(file: &mut File, layout: &Layout) -> io::Result<Waveform> {
    let channels = usize::from(layout.channels);
    let bytes = usize::from(layout.bits / 8);
    let alignment = usize::from(layout.alignment);
    if alignment == 0 || bytes == 0 {
        // parse_layout already guarantees this; keep division safe regardless.
        return Ok(Waveform::neutral());
    }
    let frames = layout.data_length / u64::from(layout.alignment);
    let buffer_len = (READ_CHUNK / u64::from(layout.alignment)).max(1) as usize * alignment;
    let mut buffer = vec![0_u8; buffer_len];
    let mut peaks = [0_f64; PEAK_COUNT];
    let mut counts = [0_u64; PEAK_COUNT];

    let mut frame: u64 = 0;
    while frame < frames {
        let remaining_bytes = (frames - frame).saturating_mul(u64::from(layout.alignment));
        let wanted = remaining_bytes.min(buffer_len as u64) as usize;
        let position = layout
            .data_start
            .saturating_add(frame.saturating_mul(u64::from(layout.alignment)));
        read_exact_at(file, &mut buffer[..wanted], position)?;
        let mut offset = 0;
        while offset + alignment <= wanted {
            let bin = bin_index(frame, frames);
            for channel in 0..channels {
                let start = offset + channel * bytes;
                let sample = sample_at(&buffer[start..start + bytes], layout.format, layout.bits);
                if sample.is_finite() {
                    peaks[bin] += sample.abs().min(1.0);
                }
                counts[bin] += 1;
            }
            offset += alignment;
            frame += 1;
        }
    }

    for (peak, count) in peaks.iter_mut().zip(counts.iter()) {
        *peak = if *count > 0 {
            *peak / *count as f64
        } else {
            0.0
        };
    }
    let maximum = peaks.iter().copied().fold(FLOOR_MAXIMUM, f64::max);
    for peak in &mut peaks {
        *peak /= maximum;
    }
    Ok(Waveform {
        peaks,
        supported: true,
    })
}

/// `Math.min(511, Math.floor(frame * 512 / frames))`, in that exact order.
fn bin_index(frame: u64, frames: u64) -> usize {
    let bin = (frame as f64) * PEAK_COUNT as f64 / frames as f64;
    let capped = bin.floor().min((PEAK_COUNT - 1) as f64);
    capped as usize
}

fn sample_at(bytes: &[u8], format: u32, bits: u16) -> f64 {
    match (format, bits) {
        (WAVE_FORMAT_IEEE_FLOAT, 32) => {
            f32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) as f64
        }
        (WAVE_FORMAT_IEEE_FLOAT, 64) => f64::from_le_bytes([
            bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
        ]),
        (WAVE_FORMAT_PCM, 8) => (f64::from(bytes[0]) - 128.0) / 128.0,
        (WAVE_FORMAT_PCM, 16) => f64::from(i16::from_le_bytes([bytes[0], bytes[1]])) / 32_768.0,
        (WAVE_FORMAT_PCM, 24) => f64::from(signed_24(bytes)) / 8_388_608.0,
        (WAVE_FORMAT_PCM, 32) => {
            f64::from(i32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
                / 2_147_483_648.0
        }
        // Unreachable after validation; NaN counts as a non-finite sample.
        _ => f64::NAN,
    }
}

fn signed_24(bytes: &[u8]) -> i32 {
    let raw = i32::from(bytes[0]) | i32::from(bytes[1]) << 8 | i32::from(bytes[2]) << 16;
    if raw & 0x0080_0000 == 0 {
        raw
    } else {
        raw - 0x0100_0000
    }
}

fn read_exact_at(file: &mut File, buffer: &mut [u8], position: u64) -> io::Result<()> {
    file.seek(SeekFrom::Start(position))?;
    file.read_exact(buffer)
}

fn u16_at(bytes: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([bytes[offset], bytes[offset + 1]])
}

fn u32_at(bytes: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes([
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
    ])
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    const SAMPLE_RATE: u32 = 48_000;

    struct TempWav {
        path: PathBuf,
    }

    impl TempWav {
        fn new(label: &str, bytes: &[u8]) -> Self {
            let unique = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock after epoch")
                .as_nanos();
            let path = env::temp_dir().join(format!(
                "foleyard-peaks-{label}-{}-{unique}.wav",
                std::process::id()
            ));
            fs::write(&path, bytes).expect("write fixture");
            Self { path }
        }

        fn peaks(&self) -> Waveform {
            generate_peaks(&self.path)
        }
    }

    impl Drop for TempWav {
        fn drop(&mut self) {
            let _ = fs::remove_file(&self.path);
        }
    }

    fn format_body(format: u16, channels: u16, bits: u16) -> Vec<u8> {
        let alignment = channels * bits / 8;
        let mut body = Vec::new();
        body.extend_from_slice(&format.to_le_bytes());
        body.extend_from_slice(&channels.to_le_bytes());
        body.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
        body.extend_from_slice(&(SAMPLE_RATE * u32::from(alignment)).to_le_bytes());
        body.extend_from_slice(&alignment.to_le_bytes());
        body.extend_from_slice(&bits.to_le_bytes());
        body
    }

    fn wav(format_body: &[u8], data: &[u8]) -> Vec<u8> {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"RIFF");
        let riff_size = 4 + 8 + format_body.len() + 8 + data.len();
        bytes.extend_from_slice(&(riff_size as u32).to_le_bytes());
        bytes.extend_from_slice(b"WAVE");
        bytes.extend_from_slice(b"fmt ");
        bytes.extend_from_slice(&(format_body.len() as u32).to_le_bytes());
        bytes.extend_from_slice(format_body);
        bytes.extend_from_slice(b"data");
        bytes.extend_from_slice(&(data.len() as u32).to_le_bytes());
        bytes.extend_from_slice(data);
        bytes
    }

    fn pcm_wav(format: u16, channels: u16, bits: u16, data: &[u8]) -> Vec<u8> {
        wav(&format_body(format, channels, bits), data)
    }

    fn extensible_wav(sub_format: u32, channels: u16, bits: u16, data: &[u8]) -> Vec<u8> {
        let mut body = format_body(WAVE_FORMAT_EXTENSIBLE as u16, channels, bits);
        body.extend_from_slice(&22_u16.to_le_bytes());
        body.extend_from_slice(&bits.to_le_bytes());
        body.extend_from_slice(&0_u32.to_le_bytes());
        body.extend_from_slice(&sub_format.to_le_bytes());
        body.extend_from_slice(&EXTENSIBLE_GUID_TAIL);
        wav(&body, data)
    }

    fn patch(bytes: &mut [u8], offset: usize, value: &[u8]) {
        bytes[offset..offset + value.len()].copy_from_slice(value);
    }

    fn assert_neutral(waveform: &Waveform) {
        assert!(!waveform.supported, "expected unsupported");
        assert!(
            waveform.peaks.iter().all(|peak| *peak == 0.0),
            "neutral peaks must be all zeros"
        );
    }

    fn assert_silent(waveform: &Waveform) {
        assert!(waveform.supported, "expected supported");
        assert!(
            waveform.peaks.iter().all(|peak| *peak == 0.0),
            "silent peaks must be all zeros"
        );
    }

    #[test]
    fn missing_file_is_neutral() {
        let path = env::temp_dir().join("foleyard-peaks-does-not-exist.wav");
        let _ = fs::remove_file(&path);
        assert_neutral(&generate_peaks(&path));
    }

    #[test]
    fn empty_file_is_neutral() {
        assert_neutral(&TempWav::new("empty", b"").peaks());
    }

    #[test]
    fn short_header_is_neutral() {
        assert_neutral(&TempWav::new("short", b"RIFF\x00\x00\x00\x00").peaks());
    }

    #[test]
    fn non_riff_file_is_neutral() {
        let mut bytes = pcm_wav(1, 1, 16, &[0_u8; 4]);
        patch(&mut bytes, 0, b"RIFX");
        assert_neutral(&TempWav::new("rifx", &bytes).peaks());
    }

    #[test]
    fn non_wave_riff_is_neutral() {
        let mut bytes = pcm_wav(1, 1, 16, &[0_u8; 4]);
        patch(&mut bytes, 8, b"AVI ");
        assert_neutral(&TempWav::new("avi", &bytes).peaks());
    }

    #[test]
    fn truncated_fmt_is_neutral() {
        // Declared fmt length runs past the end of the file.
        let mut bytes = pcm_wav(1, 1, 16, &[0_u8; 4]);
        patch(&mut bytes, 16, &1_000_u32.to_le_bytes());
        bytes.truncate(28);
        assert_neutral(&TempWav::new("truncated-fmt", &bytes).peaks());
    }

    #[test]
    fn short_fmt_chunk_is_neutral() {
        let mut bytes = pcm_wav(1, 1, 16, &[0_u8; 4]);
        patch(&mut bytes, 16, &14_u32.to_le_bytes());
        assert_neutral(&TempWav::new("short-fmt", &bytes).peaks());
    }

    #[test]
    fn truncated_data_is_neutral() {
        let mut bytes = pcm_wav(1, 1, 16, &[0_u8; 4]);
        bytes.truncate(46); // Two of the declared four data bytes are missing.
        assert_neutral(&TempWav::new("truncated-data", &bytes).peaks());
    }

    #[test]
    fn huge_data_chunk_is_neutral() {
        let mut bytes = pcm_wav(1, 1, 16, &[0_u8; 4]);
        patch(&mut bytes, 40, &0xffff_fff0_u32.to_le_bytes());
        assert_neutral(&TempWav::new("huge-data", &bytes).peaks());
    }

    #[test]
    fn bad_alignment_is_neutral() {
        let mut bytes = pcm_wav(1, 1, 16, &[0_u8; 4]);
        patch(&mut bytes, 32, &3_u16.to_le_bytes());
        assert_neutral(&TempWav::new("bad-alignment", &bytes).peaks());
    }

    #[test]
    fn adpcm_format_is_neutral() {
        assert_neutral(&TempWav::new("adpcm", &pcm_wav(2, 1, 16, &[0_u8; 8])).peaks());
    }

    #[test]
    fn zero_channels_is_neutral() {
        assert_neutral(&TempWav::new("zero-channels", &pcm_wav(1, 0, 16, &[0_u8; 4])).peaks());
    }

    #[test]
    fn too_many_channels_is_neutral() {
        assert_neutral(&TempWav::new("channels-65", &pcm_wav(1, 65, 8, &[0_u8; 65])).peaks());
    }

    #[test]
    fn missing_data_chunk_is_neutral() {
        let body = format_body(1, 1, 16);
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"RIFF");
        bytes.extend_from_slice(&(4_u32 + 8 + body.len() as u32).to_le_bytes());
        bytes.extend_from_slice(b"WAVE");
        bytes.extend_from_slice(b"fmt ");
        bytes.extend_from_slice(&(body.len() as u32).to_le_bytes());
        bytes.extend_from_slice(&body);
        assert_neutral(&TempWav::new("no-data", &bytes).peaks());
    }

    #[test]
    fn extensible_pcm_is_accepted() {
        let data = 16_384_i16.to_le_bytes();
        let waveform = TempWav::new("extensible-pcm", &extensible_wav(1, 1, 16, &data)).peaks();
        assert!(waveform.supported);
        assert_eq!(waveform.peaks[0], 1.0);
    }

    #[test]
    fn extensible_float_is_accepted() {
        let data = 0.5_f32.to_le_bytes();
        let waveform = TempWav::new("extensible-float", &extensible_wav(3, 1, 32, &data)).peaks();
        assert!(waveform.supported);
        assert_eq!(waveform.peaks[0], 1.0);
    }

    #[test]
    fn extensible_bad_guid_is_neutral() {
        let data = 16_384_i16.to_le_bytes();
        let mut bytes = extensible_wav(1, 1, 16, &data);
        // The GUID tail ends at byte 60 (fmt body starts at 20, GUID tail at 28).
        patch(&mut bytes, 59, &[0x72]);
        assert_neutral(&TempWav::new("bad-guid", &bytes).peaks());
    }

    #[test]
    fn extensible_without_cbsize_is_neutral() {
        let data = 16_384_i16.to_le_bytes();
        let mut bytes = extensible_wav(1, 1, 16, &data);
        // cbSize sits at the start of the extension (fmt body + 16).
        patch(&mut bytes, 20 + 16, &21_u16.to_le_bytes());
        assert_neutral(&TempWav::new("short-cbsize", &bytes).peaks());
    }

    #[test]
    fn extensible_short_fmt_is_neutral() {
        let data = 16_384_i16.to_le_bytes();
        // A 16-byte fmt cannot carry the extensible extension at all.
        let body = format_body(0xfffe, 1, 16);
        let rebuilt = wav(&body, &data);
        assert_neutral(&TempWav::new("extensible-short", &rebuilt).peaks());
    }

    #[test]
    fn zero_frames_is_supported_and_silent() {
        assert_silent(&TempWav::new("zero-frames", &pcm_wav(1, 1, 16, &[])).peaks());
    }

    #[test]
    fn partial_frame_is_supported_and_silent() {
        assert_silent(&TempWav::new("partial-frame", &pcm_wav(1, 1, 16, &[0_u8])).peaks());
    }

    #[test]
    fn pcm8_matches_reference() {
        let waveform = TempWav::new("pcm8", &pcm_wav(1, 1, 8, &[0x00, 0xff])).peaks();
        assert!(waveform.supported);
        assert_eq!(waveform.peaks[0], 1.0);
        assert_eq!(waveform.peaks[256], 127.0 / 128.0);
        assert_eq!(waveform.peaks[1], 0.0);
    }

    #[test]
    fn pcm16_matches_reference() {
        let mut data = Vec::new();
        data.extend_from_slice(&i16::MIN.to_le_bytes());
        data.extend_from_slice(&i16::MAX.to_le_bytes());
        let waveform = TempWav::new("pcm16", &pcm_wav(1, 1, 16, &data)).peaks();
        assert!(waveform.supported);
        assert_eq!(waveform.peaks[0], 1.0);
        assert_eq!(waveform.peaks[256], 32_767.0 / 32_768.0);
    }

    #[test]
    fn pcm24_matches_reference_and_sign_extends() {
        let mut data = Vec::new();
        data.extend_from_slice(&[0x00, 0x00, 0xe0]); // -0.25
        data.extend_from_slice(&[0x00, 0x00, 0x40]); // +0.5
        let waveform = TempWav::new("pcm24", &pcm_wav(1, 1, 24, &data)).peaks();
        assert!(waveform.supported);
        assert_eq!(waveform.peaks[0], 0.5);
        assert_eq!(waveform.peaks[256], 1.0);
        assert_eq!(sample_at(&[0x00, 0x00, 0xe0], WAVE_FORMAT_PCM, 24), -0.25);
        assert_eq!(
            sample_at(&[0xff, 0xff, 0xff], WAVE_FORMAT_PCM, 24),
            -1.0 / 8_388_608.0
        );
    }

    #[test]
    fn pcm32_matches_reference() {
        let mut data = Vec::new();
        data.extend_from_slice(&i32::MIN.to_le_bytes());
        data.extend_from_slice(&i32::MAX.to_le_bytes());
        let waveform = TempWav::new("pcm32", &pcm_wav(1, 1, 32, &data)).peaks();
        assert!(waveform.supported);
        assert_eq!(waveform.peaks[0], 1.0);
        assert_eq!(waveform.peaks[256], 2_147_483_647.0 / 2_147_483_648.0);
    }

    #[test]
    fn f32_matches_reference_and_clamps() {
        let mut data = Vec::new();
        data.extend_from_slice(&4.0_f32.to_le_bytes());
        data.extend_from_slice(&(-0.5_f32).to_le_bytes());
        let waveform = TempWav::new("f32", &pcm_wav(3, 1, 32, &data)).peaks();
        assert!(waveform.supported);
        assert_eq!(waveform.peaks[0], 1.0);
        assert_eq!(waveform.peaks[256], 0.5);
    }

    #[test]
    fn f64_matches_reference() {
        let mut data = Vec::new();
        data.extend_from_slice(&0.25_f64.to_le_bytes());
        data.extend_from_slice(&(-1.0_f64).to_le_bytes());
        let waveform = TempWav::new("f64", &pcm_wav(3, 1, 64, &data)).peaks();
        assert!(waveform.supported);
        assert_eq!(waveform.peaks[0], 0.25);
        assert_eq!(waveform.peaks[256], 1.0);
    }

    #[test]
    fn non_finite_float_samples_contribute_zero() {
        let mut data = Vec::new();
        data.extend_from_slice(&f64::INFINITY.to_le_bytes());
        data.extend_from_slice(&f64::NAN.to_le_bytes());
        data.extend_from_slice(&0.25_f64.to_le_bytes());
        let waveform = TempWav::new("non-finite", &pcm_wav(3, 1, 64, &data)).peaks();
        assert!(waveform.supported);
        assert_eq!(waveform.peaks[0], 0.0);
        assert_eq!(waveform.peaks[170], 0.0);
        assert_eq!(waveform.peaks[341], 1.0);
        assert_eq!(waveform.peaks.iter().filter(|peak| **peak > 0.0).count(), 1);
    }

    #[test]
    fn stereo_averages_per_channel_contribution() {
        let data = [0x80, 0xff, 0x00, 0x80];
        let waveform = TempWav::new("stereo", &pcm_wav(1, 2, 8, &data)).peaks();
        assert!(waveform.supported);
        assert_eq!(waveform.peaks[0], 127.0 / 128.0);
        assert_eq!(waveform.peaks[256], 1.0);
    }

    #[test]
    fn bin_index_matches_reference_formula() {
        assert_eq!(bin_index(0, 2), 0);
        assert_eq!(bin_index(1, 2), 256);
        assert_eq!(bin_index(0, 3), 0);
        assert_eq!(bin_index(1, 3), 170);
        assert_eq!(bin_index(2, 3), 341);
        assert_eq!(bin_index(511, 512), 511);
        assert_eq!(bin_index(512, 513), 511);
    }

    #[test]
    fn guarded_reduce_catches_panics() {
        let caught = guarded_reduce(|| -> Waveform { panic!("deliberate panic in test") });
        assert!(caught.is_none());
        assert_eq!(guarded_reduce(Waveform::silent), Some(Waveform::silent()));
    }
}
