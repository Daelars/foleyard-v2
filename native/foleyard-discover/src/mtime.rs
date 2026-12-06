//! mtime conversion. Node/libuv is the oracle, not "correct" timestamps.
//!
//! On Windows, Node stores the seconds part of a file time in a 32-bit field,
//! so pre-1970 values wrap into the far future and 2106 wraps back to 0. The
//! database compares the integer returned by `Math.trunc(stat.mtimeMs)`, so
//! the sidecar must reproduce the wrapped value exactly; see PROTOCOL.md §5.

/// 100 ns ticks between the Windows FILETIME epoch (1601-01-01) and the Unix
/// epoch (1970-01-01).
pub const WINDOWS_EPOCH_OFFSET_100NS: i128 = 116_444_736_000_000_000;

const TICKS_PER_SECOND: i128 = 10_000_000;
const TICKS_PER_MILLISECOND: i128 = 10_000;
const SECONDS_MODULUS: i128 = 1_i128 << 32;

/// Pure Windows rule: signed FILETIME delta -> floor seconds plus 100 ns
/// fraction -> seconds modulo 2^32 -> milliseconds.
pub fn windows_mtime_ms(filetime: u64) -> i64 {
    let delta = i128::from(filetime) - WINDOWS_EPOCH_OFFSET_100NS;
    let seconds = delta.div_euclid(TICKS_PER_SECOND);
    let fraction = delta.rem_euclid(TICKS_PER_SECOND);
    let wrapped_seconds = seconds.rem_euclid(SECONDS_MODULUS);
    (wrapped_seconds * 1_000 + fraction / TICKS_PER_MILLISECOND) as i64
}

/// Non-Windows rule: signed seconds and nanoseconds, truncating toward zero
/// like `Math.trunc(sec * 1000 + nsec / 1e6)`.
pub fn posix_mtime_ms(seconds: i64, nanoseconds: u32) -> i64 {
    let total_nanoseconds = i128::from(seconds) * 1_000_000_000 + i128::from(nanoseconds);
    (total_nanoseconds / 1_000_000) as i64
}

#[cfg(windows)]
pub fn metadata_mtime_ms(metadata: &std::fs::Metadata) -> i64 {
    let filetime = std::os::windows::fs::MetadataExt::last_write_time(metadata);
    windows_mtime_ms(filetime)
}

#[cfg(not(windows))]
pub fn metadata_mtime_ms(metadata: &std::fs::Metadata) -> i64 {
    use std::time::UNIX_EPOCH;

    let modified = match metadata.modified() {
        Ok(modified) => modified,
        Err(_) => return 0,
    };
    match modified.duration_since(UNIX_EPOCH) {
        Ok(duration) => posix_mtime_ms(duration.as_secs() as i64, duration.subsec_nanos()),
        Err(error) => {
            let duration = error.duration();
            let seconds = duration.as_secs() as i64;
            if duration.subsec_nanos() == 0 {
                posix_mtime_ms(-seconds, 0)
            } else {
                posix_mtime_ms(-(seconds + 1), 1_000_000_000 - duration.subsec_nanos())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Days since 1970-01-01 for a proleptic Gregorian date (Howard Hinnant's
    /// `days_from_civil`). Used to build dates the way Node's oracle table was
    /// built, without adding a date library.
    fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
        let year = if month <= 2 { year - 1 } else { year };
        let era = if year >= 0 { year } else { year - 399 } / 400;
        let year_of_era = year - era * 400;
        let month_prime = (month + 9) % 12;
        let day_of_year = (153 * month_prime + 2) / 5 + day - 1;
        let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
        era * 146_097 + day_of_era - 719_468
    }

    fn filetime_at(
        year: i64,
        month: i64,
        day: i64,
        hour: i64,
        minute: i64,
        second: i64,
        nanoseconds: u32,
    ) -> u64 {
        let days = days_from_civil(year, month, day);
        let seconds = days * 86_400 + hour * 3_600 + minute * 60 + second;
        let ticks = i128::from(seconds) * TICKS_PER_SECOND + i128::from(nanoseconds) / 100;
        (ticks + WINDOWS_EPOCH_OFFSET_100NS) as u64
    }

    #[test]
    fn windows_matrix_matches_the_node_oracle() {
        // Values observed from Node 22/24 on Windows; see PROTOCOL.md §5.
        assert_eq!(
            windows_mtime_ms(filetime_at(1960, 1, 1, 0, 0, 0, 0)),
            3_979_348_096_000
        );
        assert_eq!(
            windows_mtime_ms(filetime_at(1969, 12, 31, 23, 59, 59, 500_000_000)),
            4_294_967_295_500
        );
        assert_eq!(
            windows_mtime_ms(filetime_at(1969, 12, 31, 23, 59, 59, 999_000_000)),
            4_294_967_295_999
        );
        assert_eq!(windows_mtime_ms(filetime_at(1970, 1, 1, 0, 0, 0, 0)), 0);
        assert_eq!(
            windows_mtime_ms(filetime_at(2038, 1, 19, 3, 14, 8, 0)),
            2_147_483_648_000
        );
        assert_eq!(windows_mtime_ms(filetime_at(2106, 2, 7, 6, 28, 16, 0)), 0);
        assert_eq!(
            windows_mtime_ms(filetime_at(2400, 1, 1, 0, 0, 0, 0)),
            684_563_712_000
        );
    }

    #[test]
    fn windows_sub_millisecond_fractions_truncate() {
        let epoch = filetime_at(1970, 1, 1, 0, 0, 0, 0);
        assert_eq!(windows_mtime_ms(epoch), 0);
        assert_eq!(windows_mtime_ms(epoch + 1), 0);
        assert_eq!(windows_mtime_ms(epoch + 9_999), 0);
        assert_eq!(windows_mtime_ms(epoch + 10_000), 1);
        assert_eq!(windows_mtime_ms(epoch + 999_999), 99);
        assert_eq!(
            windows_mtime_ms(filetime_at(1970, 1, 1, 0, 0, 0, 123_456_789)),
            123
        );
    }

    #[test]
    fn windows_pre_epoch_fractions_wrap() {
        assert_eq!(
            windows_mtime_ms(filetime_at(1969, 12, 31, 23, 59, 59, 999_900_000)),
            4_294_967_295_999
        );
        assert_eq!(
            windows_mtime_ms(filetime_at(1969, 12, 31, 23, 59, 58, 0)),
            4_294_967_294_000
        );
    }

    #[test]
    fn posix_is_signed_and_truncates_toward_zero() {
        assert_eq!(posix_mtime_ms(0, 0), 0);
        assert_eq!(
            posix_mtime_ms(1_700_000_000, 123_456_789),
            1_700_000_000_123
        );
        assert_eq!(posix_mtime_ms(0, 999_999_999), 999);
        assert_eq!(posix_mtime_ms(-1, 500_000_000), -500);
        assert_eq!(posix_mtime_ms(-2, 0), -2_000);
        // -1 ns truncates toward zero, not to -1 ms.
        assert_eq!(posix_mtime_ms(-1, 999_999_999), 0);
        assert_eq!(posix_mtime_ms(-1, 0), -1_000);
    }
}
