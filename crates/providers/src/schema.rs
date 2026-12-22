//! Closed, local schema profile. Unknown keywords (including remote references)
//! are refused before invocation, never silently skipped or fetched.
use super::{R, err, tr};
use serde_json::Value;

pub(super) fn check_schema(s: &Value) -> R<()> {
    let mut n = 0;
    check(s, 0, &mut n)
}
fn check(s: &Value, depth: usize, n: &mut usize) -> R<()> {
    *n += 1;
    let bad = || {
        err(
            "UNSUPPORTED_SCHEMA",
            tr(
                "Lo schema non rientra nel profilo JSON supportato.",
                "The schema is outside the supported JSON profile.",
            ),
        )
    };
    if depth > 16 || *n > 512 {
        return Err(bad());
    }
    if s.is_boolean() {
        return Ok(());
    }
    let m = s.as_object().ok_or_else(bad)?;
    for (k, v) in m {
        match k.as_str() {
            "$schema" if v.as_str() == Some("https://json-schema.org/draft/2020-12/schema") => {}
            "title" | "description" if v.is_string() => {}
            "default" | "examples" | "const" => {}
            "type"
                if v.as_str().is_some_and(|t| {
                    matches!(
                        t,
                        "object" | "array" | "string" | "number" | "integer" | "boolean" | "null"
                    )
                }) => {}
            "enum" if v.as_array().is_some_and(|a| !a.is_empty()) => {}
            "required" if v.as_array().is_some_and(|a| a.iter().all(Value::is_string)) => {}
            "properties" => {
                for sub in v.as_object().ok_or_else(bad)?.values() {
                    check(sub, depth + 1, n)?;
                }
            }
            "additionalProperties" | "items" => check(v, depth + 1, n)?,
            "maxLength" | "minLength" | "maxItems" | "minItems" | "minProperties"
            | "maxProperties"
                if v.as_u64().is_some() => {}
            "maximum" | "minimum" | "exclusiveMaximum" | "exclusiveMinimum"
                if v.as_f64().is_some() => {}
            "uniqueItems" if v.is_boolean() => {}
            "anyOf" | "oneOf" | "allOf" => {
                let a = v.as_array().ok_or_else(bad)?;
                if a.is_empty() || a.len() > 12 {
                    return Err(bad());
                }
                for sub in a {
                    check(sub, depth + 1, n)?;
                }
            }
            _ => return Err(bad()),
        }
    }
    Ok(())
}
pub(super) fn validate(s: &Value, v: &Value) -> R<()> {
    let mut steps = 0;
    if valid(s, v, &mut steps) && steps <= 100_000 {
        Ok(())
    } else {
        Err(err(
            "OUTPUT_SCHEMA_INVALID",
            tr(
                "La risposta non rispetta il contratto. Nessun risultato è stato applicato.",
                "The answer does not respect the contract. No result was applied.",
            ),
        ))
    }
}
fn bounds(s: &Value, min: &str, max: &str, l: usize) -> bool {
    s.get(min)
        .and_then(Value::as_u64)
        .is_none_or(|n| l as u64 >= n)
        && s.get(max)
            .and_then(Value::as_u64)
            .is_none_or(|n| l as u64 <= n)
}
fn valid(s: &Value, v: &Value, steps: &mut u32) -> bool {
    *steps += 1;
    if *steps > 100_000 {
        return false;
    }
    if let Some(b) = s.as_bool() {
        return b;
    }
    if s.get("const").is_some_and(|c| c != v)
        || s.get("enum")
            .and_then(Value::as_array)
            .is_some_and(|xs| !xs.contains(v))
    {
        return false;
    }
    if let Some(t) = s.get("type").and_then(Value::as_str)
        && !match t {
            "object" => v.is_object(),
            "array" => v.is_array(),
            "string" => v.is_string(),
            "number" => v.is_number(),
            "integer" => {
                v.as_i64().is_some()
                    || v.as_u64().is_some()
                    || v.as_f64().is_some_and(|n| n.fract() == 0.)
            }
            "boolean" => v.is_boolean(),
            "null" => v.is_null(),
            _ => false,
        }
    {
        return false;
    }
    if let Some(a) = v.as_object() {
        if !bounds(s, "minProperties", "maxProperties", a.len())
            || s.get("required")
                .and_then(Value::as_array)
                .is_some_and(|req| {
                    req.iter()
                        .filter_map(Value::as_str)
                        .any(|k| !a.contains_key(k))
                })
        {
            return false;
        }
        for (k, e) in a {
            if let Some(sub) = s
                .get("properties")
                .and_then(|p| p.get(k))
                .or_else(|| s.get("additionalProperties"))
                && !valid(sub, e, steps)
            {
                return false;
            }
        }
    }
    if let Some(a) = v.as_array() {
        if !bounds(s, "minItems", "maxItems", a.len())
            || s.get("items")
                .is_some_and(|sub| a.iter().any(|e| !valid(sub, e, steps)))
        {
            return false;
        }
        if s.get("uniqueItems") == Some(&Value::Bool(true)) {
            let mut seen = std::collections::BTreeSet::new();
            for item in a {
                if !seen.insert(item.to_string()) {
                    return false;
                }
            }
        }
    }
    if let Some(st) = v.as_str()
        && !bounds(s, "minLength", "maxLength", st.chars().count())
    {
        return false;
    }
    if let Some(n) = v.as_f64() {
        for (op, p) in [
            ("minimum", 0),
            ("maximum", 1),
            ("exclusiveMinimum", 2),
            ("exclusiveMaximum", 3),
        ] {
            if let Some(x) = s.get(op).and_then(Value::as_f64)
                && !match p {
                    0 => n >= x,
                    1 => n <= x,
                    2 => n > x,
                    _ => n < x,
                }
            {
                return false;
            }
        }
    }
    for (k, mode) in [("allOf", 0), ("anyOf", 1), ("oneOf", 2)] {
        if let Some(a) = s.get(k).and_then(Value::as_array) {
            let hits = a.iter().filter(|x| valid(x, v, steps)).count();
            if !(match mode {
                0 => hits == a.len(),
                1 => hits > 0,
                _ => hits == 1,
            }) {
                return false;
            }
        }
    }
    true
}
