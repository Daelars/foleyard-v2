// Native peak-reduction prototype. The default `read` path is the measured,
// recommended shape; `mmap` is an optional rejected experiment (it was slower
// on the fixture and uses `unsafe`), so keep the read path as the default.
use memmap2::Mmap;
use sha2::{Digest, Sha256};
use std::{env, fs, fs::File, io::Write, path::Path, time::Instant};

const N: usize = 512;
const FILES: [&str; 3] = ["long-5m-stereo16.wav", "mono-1m-16.wav", "short-1m-stereo24.wav"];
const EXTENSIBLE_GUID_TAIL: [u8; 12] = [0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71];
struct Wav { channels: usize, bits: usize, align: usize, start: usize, len: usize }
fn u16at(b: &[u8], i: usize) -> Option<usize> { b.get(i..i + 2).map(|x| u16::from_le_bytes([x[0], x[1]]) as usize) }
fn u32at(b: &[u8], i: usize) -> Option<usize> { b.get(i..i + 4).map(|x| u32::from_le_bytes([x[0], x[1], x[2], x[3]]) as usize) }

/// Mirrors `generateWaveform`'s WAV header validation. Returns `None` for
/// anything the prototype does not support (non-PCM, bad GUID, malformed
/// header, 8/32-bit, float); callers substitute production's `neutral()`.
fn parse(b: &[u8]) -> Option<Wav> {
    if b.len() < 12 || &b[0..4] != b"RIFF" || &b[8..12] != b"WAVE" { return None; }
    let end = (u32at(b, 4)? + 8).min(b.len());
    let mut format = 0usize;
    let mut channels = 0usize;
    let mut bits = 0usize;
    let mut align = 0usize;
    let mut start = 0usize;
    let mut len = 0usize;
    let mut off = 12;
    while off + 8 <= end {
        let id = b.get(off..off + 4)?;
        let size = u32at(b, off + 4)?;
        let s = off + 8;
        if s + size > end { return None; }
        if id == b"fmt " {
            if size < 16 { return None; }
            let read_len = size.min(40);
            let h = b.get(s..s + read_len)?;
            format = u16at(h, 0)?;
            channels = u16at(h, 2)?;
            align = u16at(h, 12)?;
            bits = u16at(h, 14)?;
            if format == 0xfffe {
                // WAVE_FORMAT_EXTENSIBLE carries the PCM/IEEE subtype in its GUID.
                if size < 40 || u16at(h, 16)? < 22 || h.get(28..40)? != EXTENSIBLE_GUID_TAIL {
                    return None;
                }
                format = u32at(h, 24)?;
            }
        } else if id == b"data" && start == 0 {
            start = s;
            len = size;
        }
        off = s + size + (size % 2);
    }
    let bytes = bits / 8;
    if channels == 0 || channels > 64 || bytes == 0 || align != channels * bytes || start == 0 {
        return None;
    }
    // This prototype only decodes integer PCM 16/24. Everything else — including
    // extensible float formats — becomes the neutral all-zero waveform.
    if format != 1 || (bits != 16 && bits != 24) { return None; }
    Some(Wav { channels, bits, align, start, len })
}

fn reduce(b: &[u8]) -> Vec<f64> {
    let Some(w) = parse(b) else { return vec![0.0; N] };
    let frames = w.len / w.align;
    let mut sums = [0f64; N];
    let mut counts = [0u64; N];
    let data = &b[w.start..w.start + w.len];
    for f in 0..frames {
        let bin = ((f as f64 * N as f64 / frames as f64).floor() as usize).min(N - 1);
        for c in 0..w.channels {
            let p = f * w.align + c * (w.bits / 8);
            let v = if w.bits == 16 {
                i16::from_le_bytes([data[p], data[p + 1]]) as f64 / 32768.0
            } else {
                let raw = (data[p] as i32) | ((data[p + 1] as i32) << 8) | ((data[p + 2] as i32) << 16);
                let signed = (raw << 8) >> 8;
                signed as f64 / 8_388_608.0
            };
            sums[bin] += v.abs().min(1.0);
            counts[bin] += 1;
        }
    }
    for i in 0..N {
        sums[i] = if counts[i] == 0 { 0.0 } else { sums[i] / counts[i] as f64 };
    }
    let max = sums.iter().copied().fold(0.0, f64::max).max(0.001);
    for x in &mut sums { *x /= max; }
    sums.to_vec()
}

fn process(path: &Path, mode: &str) -> Vec<f64> {
    if mode == "mmap" {
        // `mmap` is an optional experiment; open/map failures fall back to the
        // same neutral all-zero waveform production returns for bad input.
        match File::open(path).and_then(|f| unsafe { Mmap::map(&f) }) {
            Ok(map) => reduce(&map),
            Err(_) => vec![0.0; N],
        }
    } else {
        match fs::read(path) {
            Ok(data) => reduce(&data),
            Err(_) => vec![0.0; N],
        }
    }
}

fn one(root: &Path, mode: &str) -> (f64, Vec<f64>, String) {
    let mut elapsed = Vec::new();
    let mut h = Sha256::new();
    let total = Instant::now();
    for name in FILES {
        let t = Instant::now();
        let peaks = process(&root.join(name), mode);
        elapsed.push(t.elapsed().as_secs_f64() * 1000.0);
        for p in &peaks { let v = (*p as f32).to_le_bytes(); h.update(v); }
    }
    (total.elapsed().as_secs_f64() * 1000.0, elapsed, format!("sha256:{:x}", h.finalize()))
}

fn stats(v: &mut [f64]) -> (f64, f64) {
    v.sort_by(f64::total_cmp);
    (v[v.len() / 2], v[((v.len() as f64 * 0.95).ceil() as usize).saturating_sub(1)])
}

fn main() {
    let mut args = env::args().skip(1);
    let root = args.next().unwrap_or_else(|| "benchmarks/cross-lang/fixtures/peaks".into());
    let mode = args.next().unwrap_or_else(|| "read".into());
    let root = Path::new(&root);
    if mode == "ipc" {
        let mut out = std::io::stdout().lock();
        for name in FILES {
            for p in process(&root.join(name), "read") { out.write_all(&(p as f32).to_le_bytes()).unwrap(); }
        }
        return;
    }
    let warm = one(root, &mode);
    let mut results = Vec::new();
    for _ in 0..5 { results.push(one(root, &mode)); }
    let hash = &results[0].2;
    assert!(results.iter().all(|r| &r.2 == hash), "unstable hash");
    let mut totals: Vec<f64> = results.iter().map(|r| r.0).collect();
    let (med, p95) = stats(&mut totals);
    let mut files = Vec::new();
    for (i, name) in FILES.iter().enumerate() {
        let mut x: Vec<f64> = results.iter().map(|r| r.1[i]).collect();
        let (a, b) = stats(&mut x);
        files.push(format!("{{\"file\":\"{name}\",\"medianMs\":{a:.3},\"p95Ms\":{b:.3}}}"));
    }
    println!("{{\"implementation\":\"peaks-rust\",\"mode\":\"{mode}\",\"warmup\":1,\"runs\":5,\"warmupMs\":{:.3},\"files\":[{}],\"total\":{{\"medianMs\":{med:.3},\"p95Ms\":{p95:.3}}},\"outputHash\":\"{hash}\"}}", warm.0, files.join(","));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn missing_fixture() -> std::path::PathBuf {
        std::env::temp_dir().join("peaks-rust-missing-fixture-does-not-exist.wav")
    }

    #[test]
    fn read_missing_file_is_neutral() {
        assert_eq!(process(&missing_fixture(), "read"), vec![0.0; N]);
    }

    #[test]
    fn mmap_missing_file_is_neutral() {
        assert_eq!(process(&missing_fixture(), "mmap"), vec![0.0; N]);
    }

    #[test]
    fn invalid_file_is_neutral() {
        let path = std::env::temp_dir().join("peaks-rust-invalid-fixture.wav");
        fs::write(&path, b"not a wav").unwrap();
        assert_eq!(process(&path, "read"), vec![0.0; N]);
        let _ = fs::remove_file(&path);
    }
}
