//! Native discovery sidecar for Foleyard.
//!
//! The binary enumerates a library root, filters audio extensions and streams
//! `R`/`S`/`E` records plus one `Z` summary on stdout. This library crate holds
//! the protocol pieces so they can be unit-tested; `src/main.rs` wires them to
//! a process. See `PROTOCOL.md` for the wire contract.

pub mod args;
pub mod escape;
pub mod ext;
pub mod mtime;
pub mod order;
pub mod output;
pub mod walk;
