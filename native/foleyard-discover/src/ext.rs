//! Audio extension matching.
//!
//! This intentionally mirrors `createExtensionMatcher` in yard-core rather
//! than `Path::extension()`: the substring after the **last** dot is compared
//! case-insensitively, so `.mp3` matches, `foo.` does not, and
//! `a.b.c.FLAC` matches `flac`.

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct ExtensionMatcher {
    extensions: Vec<String>,
}

impl ExtensionMatcher {
    pub fn new(extensions: &[String]) -> Self {
        Self {
            extensions: extensions
                .iter()
                .map(|extension| extension.to_ascii_lowercase())
                .collect(),
        }
    }

    pub fn matches(&self, file_name: &str) -> bool {
        let Some(dot) = file_name.rfind('.') else {
            return false;
        };
        let extension = &file_name[dot + 1..];
        self.extensions
            .iter()
            .any(|candidate| extension.eq_ignore_ascii_case(candidate))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn matcher() -> ExtensionMatcher {
        ExtensionMatcher::new(&[
            String::from("mp3"),
            String::from("flac"),
            String::from("wav"),
        ])
    }

    #[test]
    fn matches_dotfile_and_nested_extension() {
        let matcher = matcher();
        assert!(matcher.matches(".mp3"));
        assert!(matcher.matches("a.b.c.FLAC"));
        assert!(matcher.matches("song.Mp3"));
        assert!(matcher.matches("UPPER.MP3"));
    }

    #[test]
    fn rejects_trailing_dot_and_unknown_extension() {
        let matcher = matcher();
        assert!(!matcher.matches("foo."));
        assert!(!matcher.matches("no-dot"));
        assert!(!matcher.matches("notes.txt"));
        assert!(!matcher.matches("song.mp3.bak"));
        assert!(!matcher.matches(".mp"));
        assert!(!matcher.matches(""));
    }

    #[test]
    fn empty_matcher_matches_nothing() {
        let matcher = ExtensionMatcher::new(&[]);
        assert!(!matcher.matches("song.mp3"));
    }

    #[test]
    fn unicode_name_extension_still_matches() {
        let matcher = matcher();
        assert!(matcher.matches("曲.wav"));
        assert!(matcher.matches("Café.mp3"));
    }
}
