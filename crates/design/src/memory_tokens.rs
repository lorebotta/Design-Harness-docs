use crate::Result;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

type Key = Vec<String>;
#[derive(Clone, Copy)]
struct Token<'a> {
    kind: Option<&'a str>,
    raw: &'a Value,
}
fn name(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && !s
            .chars()
            .any(|c| c.is_control() || matches!(c, '.' | '{' | '}' | '$'))
}
fn err(kind: &str, key: &[String]) -> String {
    format!("{kind}: {}", key.join("."))
}
fn collect<'a>(
    v: &'a Value,
    at: &mut Key,
    inherited: Option<&'a str>,
    out: &mut BTreeMap<Key, Token<'a>>,
) -> Result<()> {
    if at.len() > 32 || out.len() > 8192 {
        return Err("TOKEN_DOCUMENT_LIMIT".into());
    }
    let o = v.as_object().ok_or_else(|| err("TOKEN_NOT_OBJECT", at))?;
    if o.contains_key("$extends") {
        return Err(err("TOKEN_GROUP_EXTENDS_NOT_SUPPORTED", at));
    }
    let declared = o
        .get("$type")
        .map(|v| v.as_str().ok_or_else(|| err("INVALID_TOKEN_TYPE", at)))
        .transpose()?;
    let kind = declared.or(inherited);
    if o.contains_key("$ref") && o.contains_key("$value") {
        return Err(err("TOKEN_VALUE_AND_REFERENCE_CONFLICT", at));
    }
    if let Some(raw) = o.get("$value").or_else(|| o.get("$ref").map(|_| v)) {
        if at.is_empty() || o.keys().any(|k| !k.starts_with('$')) {
            return Err(err("TOKEN_AND_GROUP_CONFLICT", at));
        }
        out.insert(at.clone(), Token { kind, raw });
        return Ok(());
    }
    for (k, v) in o {
        if k.starts_with('$') && k != "$root" {
            continue;
        }
        if k == "$root" {
            if !v.is_object()
                || (!v.as_object().unwrap().contains_key("$value")
                    && !v.as_object().unwrap().contains_key("$ref"))
            {
                return Err(err("INVALID_ROOT_TOKEN", at));
            }
        } else if !name(k) {
            return Err("INVALID_TOKEN_NAME".into());
        }
        at.push(k.clone());
        collect(v, at, kind, out)?;
        at.pop();
    }
    Ok(())
}

#[derive(Clone, Debug)]
enum Alias {
    Token(Key),
    Pointer(Key),
}
fn alias(v: &Value) -> Result<Option<Alias>> {
    if let Some(s) = v
        .as_str()
        .filter(|s| s.starts_with('{') || s.ends_with('}'))
    {
        let path = s
            .strip_prefix('{')
            .and_then(|s| s.strip_suffix('}'))
            .ok_or("INVALID_TOKEN_ALIAS")?;
        let elements = path.split('.').map(str::to_owned).collect::<Key>();
        if elements.len() > 42 || elements.iter().any(|k| k != "$root" && !name(k)) {
            return Err("INVALID_TOKEN_ALIAS".into());
        }
        return Ok(Some(Alias::Token(elements)));
    }
    if let Some(r) = v.get("$ref") {
        let Some(p) = r.as_str().and_then(|p| p.strip_prefix("#/")) else {
            return Err("INVALID_LOCAL_JSON_POINTER".into());
        };
        if p.len() > 2048 || p.contains('%') {
            return Err("UNSUPPORTED_JSON_POINTER_ENCODING".into());
        }
        let mut path = Vec::new();
        for part in p.split('/') {
            let mut key = String::new();
            let mut chars = part.chars();
            while let Some(c) = chars.next() {
                if c != '~' {
                    key.push(c);
                    continue;
                }
                key.push(match chars.next() {
                    Some('0') => '~',
                    Some('1') => '/',
                    _ => return Err("INVALID_JSON_POINTER_ESCAPE".into()),
                })
            }
            path.push(key);
        }
        if path.len() > 48 {
            return Err("TOKEN_RESOLUTION_LIMIT".into());
        }
        return Ok(Some(Alias::Pointer(path)));
    }
    Ok(None)
}
fn supported(s: &str) -> bool {
    matches!(
        s,
        "color"
            | "dimension"
            | "fontFamily"
            | "fontWeight"
            | "number"
            | "typography"
            | "duration"
            | "cubicBezier"
            | "strokeStyle"
            | "border"
            | "transition"
            | "shadow"
            | "gradient"
    )
}
fn finite(v: &Value) -> Option<f64> {
    v.as_f64().filter(|x| x.is_finite())
}
fn dim(v: &Value) -> bool {
    finite(&v["value"]).is_some() && matches!(v["unit"].as_str(), Some("px" | "rem"))
}
fn font(v: &Value) -> bool {
    let family = |v: &Value| {
        v.as_str().is_some_and(|s| {
            !s.trim().is_empty() && s.len() <= 1024 && !s.chars().any(char::is_control)
        })
    };
    family(v)
        || v.as_array()
            .is_some_and(|a| !a.is_empty() && a.len() <= 32 && a.iter().all(family))
}
fn weight(v: &Value) -> bool {
    finite(v).is_some_and(|n| (1.0..=1000.0).contains(&n))
        || matches!(
            v.as_str(),
            Some(
                "thin"
                    | "hairline"
                    | "extra-light"
                    | "ultra-light"
                    | "light"
                    | "normal"
                    | "regular"
                    | "book"
                    | "medium"
                    | "semi-bold"
                    | "demi-bold"
                    | "bold"
                    | "extra-bold"
                    | "ultra-bold"
                    | "black"
                    | "heavy"
                    | "extra-black"
                    | "ultra-black"
            )
        )
}
fn srgb_component(v: &Value) -> bool {
    finite(v).is_some_and(|n| (0.0..=1.0).contains(&n)) || v == "none"
}
fn color(v: &Value) -> bool {
    let Some(cs) = v["colorSpace"].as_str() else {
        return false;
    };
    if v.get("hex").is_some_and(|hex| {
        !hex.as_str().is_some_and(|s| {
            s.starts_with('#')
                && s.len() == 7
                && s.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        })
    }) {
        return false;
    }
    if v.get("alpha")
        .is_some_and(|x| !finite(x).is_some_and(|a| (0.0..=1.0).contains(&a)))
    {
        return false;
    }
    let Some(c) = v["components"].as_array().filter(|v| v.len() == 3) else {
        return false;
    };
    match cs {
        "srgb" | "srgb-linear" | "display-p3" | "a98-rgb" | "prophoto-rgb" | "rec2020" => {
            c.iter().all(srgb_component)
        }
        "hsl" | "hwb" | "lab" | "lch" | "oklab" | "oklch" | "xyz-d65" | "xyz-d50" => {
            c.iter().all(|v| finite(v).is_some() || v == "none")
        }
        _ => false,
    }
}
fn duration(v: &Value) -> bool {
    finite(&v["value"]).is_some_and(|x| x >= 0.0) && matches!(v["unit"].as_str(), Some("ms" | "s"))
}
fn bezier(v: &Value) -> bool {
    v.as_array().is_some_and(|a| {
        a.len() == 4
            && a.iter()
                .enumerate()
                .all(|(i, x)| finite(x).is_some_and(|n| i % 2 == 1 || (0.0..=1.0).contains(&n)))
    })
}
fn stroke(v: &Value) -> bool {
    let kinds = [
        "solid", "dashed", "dotted", "double", "groove", "ridge", "outset", "inset",
    ];
    v.as_str().is_some_and(|s| kinds.contains(&s))
        || v["dashArray"]
            .as_array()
            .is_some_and(|a| !a.is_empty() && a.iter().all(dim))
            && matches!(v["lineCap"].as_str(), Some("round" | "butt" | "square"))
}
fn valid_literal(k: &str, v: &Value) -> bool {
    match k {
        "color" => color(v),
        "dimension" => dim(v),
        "fontFamily" => font(v),
        "fontWeight" => weight(v),
        "number" => finite(v).is_some(),
        "duration" => duration(v),
        "cubicBezier" => bezier(v),
        "strokeStyle" => stroke(v),
        "typography" => {
            font(&v["fontFamily"])
                && dim(&v["fontSize"])
                && weight(&v["fontWeight"])
                && dim(&v["letterSpacing"])
                && finite(&v["lineHeight"]).is_some_and(|a| a >= 0.0)
        }
        "border" => color(&v["color"]) && dim(&v["width"]) && stroke(&v["style"]),
        "transition" => {
            duration(&v["duration"]) && bezier(&v["timingFunction"]) && duration(&v["delay"])
        }
        "shadow" => {
            let item = |v: &Value| {
                color(&v["color"])
                    && ["offsetX", "offsetY", "blur", "spread"]
                        .iter()
                        .all(|p| dim(&v[p]))
                    && v.get("inset").is_none_or(Value::is_boolean)
            };
            item(v)
                || v.as_array()
                    .is_some_and(|a| !a.is_empty() && a.iter().all(item))
        }
        "gradient" => v.as_array().is_some_and(|a| {
            a.len() >= 2
                && a.iter().all(|v| {
                    color(&v["color"])
                        && finite(&v["position"]).is_some_and(|n| (0.0..=1.0).contains(&n))
                })
        }),
        _ => false,
    }
}
#[derive(Clone)]
struct Resolved {
    kind: String,
    value: Value,
}
struct Validator<'a> {
    table: BTreeMap<Key, Token<'a>>,
    active: BTreeSet<Key>,
    active_properties: BTreeSet<Key>,
    done: BTreeMap<Key, Resolved>,
    steps: usize,
    expanded_bytes: usize,
    opaque: bool,
}
impl Validator<'_> {
    fn step(&mut self, depth: usize) -> Result<()> {
        self.steps += 1;
        if depth > 64 || self.steps > 200_000 {
            Err("TOKEN_RESOLUTION_LIMIT".into())
        } else {
            Ok(())
        }
    }
    fn token(&mut self, key: &Key, depth: usize) -> Result<Resolved> {
        self.step(depth)?;
        if let Some(v) = self.done.get(key) {
            let bytes = estimated_bytes(&v.value);
            self.expanded_bytes = self.expanded_bytes.saturating_add(bytes);
            if self.expanded_bytes > 8 * 1024 * 1024 {
                return Err("TOKEN_EXPANSION_LIMIT".into());
            }
            return Ok(v.clone());
        }
        if !self.active.insert(key.clone()) {
            return Err(err("TOKEN_CYCLE", key));
        }
        let t = *self
            .table
            .get(key)
            .ok_or_else(|| err("TOKEN_REFERENCE_NOT_FOUND", key))?;
        let aliased = alias(t.raw)?;
        let (value, target_type) = if let Some(a) = aliased {
            let (v, k) = self.link(a, depth + 1)?;
            if t.kind
                .zip(k.as_deref())
                .is_some_and(|(kind, target)| kind != target)
            {
                return Err(err("TOKEN_ALIAS_TYPE_MISMATCH", key));
            }
            (v, k)
        } else {
            (self.inner(t.raw, depth + 1)?, None)
        };
        let kind = t
            .kind
            .map(str::to_owned)
            .or(target_type)
            .ok_or_else(|| err("TOKEN_TYPE_REQUIRED", key))?;
        if supported(&kind) {
            if !valid_literal(&kind, &value) {
                return Err(err("TOKEN_VALUE_TYPE_MISMATCH", key));
            }
        } else if !self.opaque {
            return Err(err("TOKEN_TYPE_NOT_VALIDATED", key));
        }
        self.active.remove(key);
        let result = Resolved { kind, value };
        self.expanded_bytes = self
            .expanded_bytes
            .saturating_add(estimated_bytes(&result.value));
        if self.expanded_bytes > 8 * 1024 * 1024 {
            return Err("TOKEN_EXPANSION_LIMIT".into());
        }
        self.done.insert(key.clone(), result.clone());
        Ok(result)
    }
    fn link(&mut self, a: Alias, depth: usize) -> Result<(Value, Option<String>)> {
        self.step(depth)?;
        match a {
            Alias::Token(k) => {
                let r = self.token(&k, depth + 1)?;
                Ok((r.value, Some(r.kind)))
            }
            Alias::Pointer(k) => {
                if self.table.contains_key(&k) {
                    let r = self.token(&k, depth + 1)?;
                    return Ok((r.value, Some(r.kind)));
                }
                let i = k
                    .iter()
                    .position(|v| v == "$value")
                    .ok_or("TOKEN_POINTER_MUST_REFERENCE_VALUE")?;
                let pair = k[..i].to_vec();
                if i + 1 == k.len() {
                    let t = self.token(&pair, depth + 1)?;
                    return Ok((t.value, Some(t.kind)));
                }
                // A reference to the same token's sibling property is not necessarily a
                // cycle (e.g. the vertical offset reuses horizontal offset). Track property
                // evaluation separately, and still reject any path that closes a cycle.
                if self.active.contains(&pair) {
                    if !self.active_properties.insert(k.clone()) {
                        return Err(err("TOKEN_PROPERTY_CYCLE", &k));
                    }
                    let raw = self
                        .table
                        .get(&pair)
                        .ok_or("TOKEN_REFERENCE_NOT_FOUND")?
                        .raw;
                    let result = self.inner(Self::member(raw, &k[i + 1..])?, depth + 1);
                    self.active_properties.remove(&k);
                    return result.map(|v| (v, None));
                }
                let t = self.token(&pair, depth + 1)?;
                Ok((Self::member(&t.value, &k[i + 1..])?.clone(), None))
            }
        }
    }
    fn member<'a>(mut v: &'a Value, path: &[String]) -> Result<&'a Value> {
        for key in path {
            v = if let Some(a) = v.as_array() {
                if key.len() > 1 && key.starts_with('0') {
                    return Err("INVALID_TOKEN_ARRAY_INDEX".into());
                }
                key.parse::<usize>().ok().and_then(|j| a.get(j))
            } else {
                v.get(key)
            }
            .ok_or("TOKEN_PROPERTY_NOT_FOUND")?;
        }
        Ok(v)
    }
    fn inner(&mut self, v: &Value, depth: usize) -> Result<Value> {
        self.step(depth)?;
        if let Some(a) = alias(v)? {
            return self.link(a, depth + 1).map(|p| p.0);
        }
        if let Some(o) = v.as_object() {
            let mut n = serde_json::Map::new();
            for (k, x) in o {
                n.insert(k.clone(), self.inner(x, depth + 1)?);
            }
            return Ok(Value::Object(n));
        }
        if let Some(a) = v.as_array() {
            let n = a
                .iter()
                .map(|x| self.inner(x, depth + 1))
                .collect::<Result<Vec<_>>>()?;
            return Ok(Value::Array(n));
        }
        Ok(v.clone())
    }
}
// Cheap conservative cost estimate without serializing an expanded document. Raw inputs are
// bounded first; the same budget accumulates cached clones and resolved composite values.
fn estimated_bytes(value: &Value) -> usize {
    let mut stack = vec![value];
    let mut bytes = 0usize;
    while let Some(v) = stack.pop() {
        bytes = bytes.saturating_add(48);
        match v {
            Value::String(s) => bytes = bytes.saturating_add(s.len()),
            Value::Array(a) => stack.extend(a),
            Value::Object(o) => {
                for (k, v) in o {
                    bytes = bytes.saturating_add(k.len());
                    stack.push(v)
                }
            }
            _ => {}
        }
        if bytes > 8 * 1024 * 1024 {
            return bytes;
        }
    }
    bytes
}
pub(super) fn validate(v: &Value, preserve_opaque: bool) -> Result<bool> {
    if estimated_bytes(v) > 8 * 1024 * 1024 {
        return Err("TOKEN_DOCUMENT_LIMIT".into());
    }

    let mut table = BTreeMap::new();
    collect(v, &mut vec![], None, &mut table)?;
    let mut ctx = Validator {
        table,
        active: BTreeSet::new(),
        active_properties: BTreeSet::new(),
        done: BTreeMap::new(),
        steps: 0,
        expanded_bytes: 0,
        opaque: preserve_opaque,
    };
    for k in ctx.table.keys().cloned().collect::<Vec<_>>() {
        ctx.token(&k, 0)?;
    }
    Ok(ctx.done.values().any(|r| !supported(&r.kind)))
}
