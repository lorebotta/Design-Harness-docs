use super::*;
use sources::{Original, Role};
use std::collections::BTreeMap;

pub(super) fn encoded_format(bytes: &[u8]) -> Option<&'static str> {
    // Detect by signature. The worker checks dimensions before decoding.
    if bytes.starts_with(&[0xff, 0xd8]) {
        Some("jpeg")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("webp")
    } else {
        None
    }
}

pub(super) fn normalize(format: &str, bytes: Vec<u8>) -> R<(Vec<u8>, Vec<u8>)> {
    let filename = format!("original.{format}");
    let mut files = BTreeMap::from([(filename.clone(), bytes)]);
    let png = board_render::render(&json!({"operation":"normalize","format":format}), &files)?;
    if png.len() > 16 * 1024 * 1024 {
        return fail("VISUAL_TOO_LARGE");
    }
    Ok((png, files.remove(&filename).ok_or("SOURCE_CHANGED")?))
}

pub(super) fn save(store: &mut Store, mut record: Source, bytes: Vec<u8>) -> R<Value> {
    if digest(&bytes) != record.sha256 {
        return fail("SOURCE_CHANGED");
    }
    let mut format = encoded_format(&bytes);
    // Keep the downloaded file private. Even a PNG can contain a comment,
    // location information or other ancillary chunks that aren't on screen.
    if format.is_none() && record.material.as_ref().is_some_and(|m| m.codex_vision) {
        Store::check_studio_png(&bytes)?;
        format = Some("png");
    }
    let Some(format) = format.filter(|_| record.material.is_some()) else {
        if record.role != Role::Holdout {
            derivatives::check_alias(&all(store)?, &record)?;
        }
        return Ok(json!(store.add_visual_source(&json!(record), &bytes)?));
    };
    if !record.image_id.ends_with(".png") {
        return fail("PNG_WORKING_NAME_REQUIRED");
    }
    let (png, bytes) = normalize(format, bytes)?;
    record.original = Some(Original {
        format: format.into(),
        sha256: record.sha256,
    });
    record.sha256 = digest(&png);
    if record.role != Role::Holdout {
        derivatives::check_alias(&all(store)?, &record)?;
    }
    let mut result =
        json!(store.add_visual_source_with_original(&json!(record), &png, Some(&bytes))?);
    result["original"] = json!(record.original);
    Ok(result)
}
