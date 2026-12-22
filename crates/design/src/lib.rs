//! Offline checks on sources, page structure, design memory and tokens. Nothing here uses the network.
mod memory;
mod memory_tokens;
pub use memory::*;
mod catalog;
mod graph;
pub mod methods;
mod retrieval;
pub mod sources;
pub use catalog::*;
pub use graph::*;
use serde_json::Value;
pub type Result<T> = std::result::Result<T, String>;
pub(crate) fn string<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    v.get(k)
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty() && s.len() <= 32768)
        .ok_or_else(|| format!("INVALID_FIELD: {k}"))
}
pub(crate) fn arr<'a>(v: &'a Value, k: &str, max: usize) -> Result<&'a [Value]> {
    v.get(k)
        .and_then(Value::as_array)
        .filter(|a| a.len() <= max)
        .map(|a| a.as_slice())
        .ok_or_else(|| format!("INVALID_ARRAY: {k}"))
}
pub(crate) fn good_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 180
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b'_'))
}
pub(crate) fn digest(b: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    format!("{:x}", Sha256::digest(b))
}
