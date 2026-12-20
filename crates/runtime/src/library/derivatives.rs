use super::*;
use sources::Derivation;
use std::collections::BTreeMap;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Request {
    parent_id: String,
    id: String,
    width: u32,
    height: u32,
    focus_x: Option<f64>,
    focus_y: Option<f64>,
    brightness: Option<u16>,
}

// An alias must not strip the rights or provenance of a registered material.
pub(super) fn check_alias(records: &[Source], record: &Source) -> R<()> {
    if records.iter().any(|s| s.id == record.id) {
        return fail("DUPLICATE_SOURCE");
    }
    if records.iter().any(|s| {
        (s.material.is_some() || record.material.is_some())
            && (s.sha256 == record.sha256
                || s.image_id.eq_ignore_ascii_case(&record.image_id)
                || s.original
                    .as_ref()
                    .zip(record.original.as_ref())
                    .is_some_and(|(a, b)| a.sha256 == b.sha256))
    }) {
        return fail("MATERIAL_CONFLICT");
    }
    Ok(())
}

pub(super) fn derive(s: &mut Store, request: Request) -> R<Value> {
    let Request {
        parent_id,
        id,
        width,
        height,
        focus_x,
        focus_y,
        brightness,
    } = request;
    let focus_x = focus_x.unwrap_or(0.5);
    let focus_y = focus_y.unwrap_or(0.5);
    let brightness = brightness.unwrap_or(100);
    if !design_harness_core::valid_id(&id)
        || id.len() > 124
        || id.starts_with("open-")
        || !(1..=8192).contains(&width)
        || !(1..=8192).contains(&height)
        || width * height > 16_000_000
        || !(0.0..=1.0).contains(&focus_x)
        || !(0.0..=1.0).contains(&focus_y)
        || !(50..=150).contains(&brightness)
    {
        return fail("INVALID_DERIVATION");
    }
    let records = all(s)?;
    let original = sources::visible(&records, s.project_id())
        .into_iter()
        .find(|r| r.id == parent_id)
        .ok_or("UNKNOWN_SOURCE")?;
    original.validate()?;
    if !original.can_derive() {
        return fail("DERIVATION_DENIED");
    }
    if records.iter().any(|r| r.id == id) {
        return fail("DUPLICATE_SOURCE");
    }
    let files = BTreeMap::from([("original.png".to_owned(), s.read_blob(&original.sha256)?)]);
    let output = board_render::render(
        &json!({
            "operation":"derive","width":width,"height":height,
            "focusX":focus_x,"focusY":focus_y,"brightness":brightness
        }),
        &files,
    )?;
    if output.len() > 16 * 1024 * 1024 {
        return fail("VISUAL_TOO_LARGE");
    }
    let source = Source {
        image_id: format!("{id}.png"),
        id,
        sha256: digest(&output),
        original: None,
        derivation: Some(Derivation {
            parent_id,
            parent_sha256: original.sha256.clone(),
            width,
            height,
            focus_x,
            focus_y,
            brightness,
            interpolation: "canvas-high".into(),
        }),
        ..original.clone()
    };
    source.validate()?;
    check_alias(&records, &source)?;
    let mut result = json!(s.add_visual_source(&json!(source), &output)?);
    result["source"] = json!(source);
    Ok(result)
}
