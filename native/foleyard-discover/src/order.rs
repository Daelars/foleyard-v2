//! Record ordering helpers.
//!
//! Node compares relative paths with `<`, which compares UTF-16 code units.
//! Rust's natural `str` order is UTF-8 bytes, and the two disagree for
//! supplementary characters (`U+10000` sorts before `U+E000` in UTF-16 but
//! after it in code-point order), so sorting must go through `encode_utf16`.

use std::cmp::Ordering;

pub fn utf16_cmp(left: &str, right: &str) -> Ordering {
    left.encode_utf16().cmp(right.encode_utf16())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf16_order_differs_from_code_point_order() {
        let private_use = "\u{E000}";
        let supplementary = "\u{10000}";

        // UTF-16: D800 DC00 (U+10000) sorts before E000 (U+E000).
        assert_eq!(utf16_cmp(supplementary, private_use), Ordering::Less);
        // Code-point / UTF-8 byte order is the opposite.
        assert!(supplementary > private_use);

        let mut names = vec![private_use, supplementary];
        names.sort_by(|left, right| utf16_cmp(left, right));
        assert_eq!(names, vec![supplementary, private_use]);
    }

    #[test]
    fn ascii_order_is_unchanged() {
        let mut names = vec!["b.mp3", "a.mp3", "A.mp3"];
        names.sort_by(|left, right| utf16_cmp(left, right));
        assert_eq!(names, vec!["A.mp3", "a.mp3", "b.mp3"]);
    }
}
