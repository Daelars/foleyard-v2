//! Single-pass percent escaping for wire fields.
//!
//! `%` is escaped first, in the same pass, so `%09` in a name becomes `%2509`.
//! TAB, LF and CR would otherwise break the line or the TSV framing. Backslash
//! is literal on the wire (Node rejects it in a Windows path separately).

pub const PERCENT: &str = "%25";
pub const TAB: &str = "%09";
pub const LF: &str = "%0A";
pub const CR: &str = "%0D";

pub fn escape_into(value: &str, out: &mut String) {
    for character in value.chars() {
        match character {
            '%' => out.push_str(PERCENT),
            '\t' => out.push_str(TAB),
            '\n' => out.push_str(LF),
            '\r' => out.push_str(CR),
            other => out.push(other),
        }
    }
}

pub fn escape(value: &str) -> String {
    let mut escaped = String::with_capacity(value.len());
    escape_into(value, &mut escaped);
    escaped
}

/// Test-only inverse, mirroring the Node adapter's `unescapeNativeField`.
#[cfg(test)]
pub fn unescape(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut unescaped = String::with_capacity(value.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let code = &value[index + 1..index + 3];
            let replacement = match code {
                "25" => Some('%'),
                "09" => Some('\t'),
                "0A" => Some('\n'),
                "0D" => Some('\r'),
                _ => None,
            };
            if let Some(character) = replacement {
                unescaped.push(character);
                index += 3;
                continue;
            }
        }
        let character = value[index..].chars().next().expect("char boundary");
        unescaped.push(character);
        index += character.len_utf8();
    }
    unescaped
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_the_four_reserved_characters() {
        assert_eq!(escape("a\tb\nc\rd%e"), "a%09b%0Ac%0Dd%25e");
        assert_eq!(escape("%09"), "%2509");
        assert_eq!(escape("100%"), "100%25");
    }

    #[test]
    fn leaves_other_text_alone() {
        assert_eq!(escape("Café/曲/back\\slash"), "Café/曲/back\\slash");
    }

    #[test]
    fn round_trips_single_pass() {
        for value in [
            "a\tb",
            "line\nfeed",
            "carriage\rreturn",
            "100%",
            "%25",
            "%09",
            "%2509",
            "mixed%\t\n\r%",
            "路径/%20.mp3",
            "back\\slash",
            "",
        ] {
            assert_eq!(unescape(&escape(value)), value, "round trip for {value:?}");
        }
    }

    #[test]
    fn unescape_does_not_reinterpret_decoded_percent() {
        assert_eq!(unescape("%2509"), "%09");
        assert_eq!(unescape("50%25"), "50%");
        assert_eq!(unescape("%2"), "%2");
    }
}
