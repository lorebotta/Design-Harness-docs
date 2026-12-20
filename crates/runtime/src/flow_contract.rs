//! Model-facing schema and early validation derived from the browser v1 contract.
//! Errors only carry fixed categories/fields and an optional one-based index.
use serde::Deserialize;
use serde_json::{Value, json};
use std::{fmt, sync::OnceLock};

#[derive(Debug, Deserialize)]
struct Contract {
    version: u8,
    max_steps: usize,
    max_name_units: usize,
    max_value_units: usize,
    max_route_units: usize,
    roles: Vec<String>,
    keys: Vec<String>,
    forms: Vec<Form>,
}
#[derive(Debug, Deserialize)]
struct Form {
    actions: Vec<String>,
    target: bool,
    value: ValueKind,
}
#[derive(Clone, Copy, PartialEq, Eq, Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
enum ValueKind {
    None,
    Text,
    Key,
    LocalRoute,
}
fn contract() -> &'static Contract {
    static CONTRACT: OnceLock<Contract> = OnceLock::new();
    CONTRACT.get_or_init(|| {
        let c: Contract = serde_json::from_str(include_str!(
            "../../../workers/browser/src/flow-contract.json"
        ))
        .expect("bundled browser flow contract");
        assert_eq!(c.version, 1);
        c
    })
}

pub(super) fn model_steps_schema() -> Value {
    let c = contract();
    let mut forms = Vec::new();
    for form in &c.forms {
        let mut properties = serde_json::Map::new();
        properties.insert(
            "action".into(),
            json!({"type":"string","enum":form.actions}),
        );
        if form.target {
            properties.insert("role".into(), json!({"type":"string","enum":c.roles}));
            properties.insert(
                "name".into(),
                json!({"type":"string","maxLength":c.max_name_units,"description":"Exact accessible name of the target"}),
            );
        }
        let value = match form.value {
            ValueKind::None => None,
            ValueKind::Text => Some(json!({"type":"string","maxLength":c.max_value_units})),
            ValueKind::Key => Some(json!({"type":"string","enum":c.keys})),
            ValueKind::LocalRoute => Some(json!({"type":"string","maxLength":c.max_value_units,
                "description":"A local path starting with one slash; no external origin, control characters, backslash or token query parameter"})),
        };
        if let Some(value) = value {
            properties.insert("value".into(), value);
        }
        let required = properties.keys().cloned().collect::<Vec<_>>();
        forms.push(json!({"type":"object","properties":properties,"required":required,"additionalProperties":false}));
    }
    // Keep the existing generated-plan budget. Explicit browser exercises can
    // contain 1–40 steps; a generated product needs both an action and an assertion.
    json!({"type":"array","items":{"anyOf":forms},"minItems":2,"maxItems":20.min(c.max_steps)})
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Diagnostic {
    step: Option<usize>,
    field: &'static str,
    category: &'static str,
}
impl Diagnostic {
    fn new(step: Option<usize>, field: &'static str, category: &'static str) -> Self {
        Self {
            step,
            field,
            category,
        }
    }

    pub(super) fn model_output_rejected() -> Self {
        Self::new(None, "brief", "MODEL_SCHEMA_REJECTED")
    }

    /// Only known field-category pairs from the worker reach a durable report.
    /// Never stringify an untrusted diagnostic object or its additional fields.
    pub(super) fn from_worker(v: &Value) -> Option<Self> {
        let step = v
            .get("step")
            .and_then(Value::as_u64)
            .and_then(|n| usize::try_from(n).ok());
        let (field, category) = match (v["field"].as_str()?, v["category"].as_str()?) {
            ("steps", "INVALID_LENGTH") => ("steps", "INVALID_LENGTH"),
            ("step", "UNKNOWN_FIELD") => ("step", "UNKNOWN_FIELD"),
            ("action", "UNSUPPORTED_ACTION") => ("action", "UNSUPPORTED_ACTION"),
            ("role", "UNSUPPORTED_ROLE") => ("role", "UNSUPPORTED_ROLE"),
            ("name", "INVALID_NAME") => ("name", "INVALID_NAME"),
            ("role", "UNEXPECTED_TARGET") => ("role", "UNEXPECTED_TARGET"),
            ("name", "UNEXPECTED_TARGET") => ("name", "UNEXPECTED_TARGET"),
            ("value", "INVALID_VALUE") => ("value", "INVALID_VALUE"),
            ("value", "UNEXPECTED_VALUE") => ("value", "UNEXPECTED_VALUE"),
            ("value", "UNSUPPORTED_KEY") => ("value", "UNSUPPORTED_KEY"),
            ("value", "NONLOCAL_ROUTE") => ("value", "NONLOCAL_ROUTE"),
            _ => return None,
        };
        if field == "steps" {
            if v.get("step").is_some() {
                return None;
            }
        } else if !step.is_some_and(|n| (1..=contract().max_steps).contains(&n)) {
            return None;
        }
        Some(Self {
            step,
            field,
            category,
        })
    }
}
impl fmt::Display for Diagnostic {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(out, "FLOW_CONTRACT_INVALID: step=")?;
        match self.step {
            Some(n) => write!(out, "{n}")?,
            None => write!(out, "unknown")?,
        }
        write!(out, " field={} category={}", self.field, self.category)
    }
}
impl std::error::Error for Diagnostic {}

fn no_more_units(s: &str, max: usize) -> bool {
    s.encode_utf16().take(max + 1).count() <= max
}
fn has_token_query(path: &str) -> bool {
    let without_fragment = path.split('#').next().unwrap_or(path);
    let Some((_, query)) = without_fragment.split_once('?') else {
        return false;
    };
    query.split('&').any(|pair| {
        // URLSearchParams decodes percent escapes and maps plus to a space in
        // each name. Compare to the blocked key without allocating or echoing it.
        let key = pair.split('=').next().unwrap_or("").as_bytes();
        let mut i = 0;
        for expected in b"token" {
            let Some(&next) = key.get(i) else {
                return false;
            };
            let actual = if next == b'%' && i + 2 < key.len() {
                let hi = char::from(key[i + 1]).to_digit(16);
                let lo = char::from(key[i + 2]).to_digit(16);
                if let (Some(hi), Some(lo)) = (hi, lo) {
                    i += 2;
                    (16 * hi + lo) as u8
                } else {
                    return false;
                }
            } else if next == b'+' {
                b' '
            } else {
                next
            };
            i += 1;
            if actual != *expected {
                return false;
            }
        }
        i == key.len()
    })
}
fn local_path(route: &str, c: &Contract) -> bool {
    route.starts_with('/')
        && !route.starts_with("//")
        && no_more_units(route, c.max_route_units)
        && !route.bytes().any(|b| b <= 0x1f || b == b'\\')
        && !has_token_query(route)
}
pub(super) fn validate_steps(v: &Value) -> Result<(), Diagnostic> {
    let c = contract();
    let rows = v
        .as_array()
        .filter(|v| (1..=c.max_steps).contains(&v.len()))
        .ok_or_else(|| Diagnostic::new(None, "steps", "INVALID_LENGTH"))?;
    for (index, row) in rows.iter().enumerate() {
        let e = |field, category| Diagnostic::new(Some(index + 1), field, category);
        let obj = row.as_object().ok_or_else(|| e("step", "UNKNOWN_FIELD"))?;
        if obj
            .keys()
            .any(|k| !matches!(k.as_str(), "action" | "role" | "name" | "value"))
        {
            return Err(e("step", "UNKNOWN_FIELD"));
        }
        let form = obj
            .get("action")
            .and_then(Value::as_str)
            .and_then(|a| c.forms.iter().find(|f| f.actions.iter().any(|x| x == a)))
            .ok_or_else(|| e("action", "UNSUPPORTED_ACTION"))?;
        if form.target {
            if !obj
                .get("role")
                .and_then(Value::as_str)
                .is_some_and(|r| c.roles.iter().any(|x| x == r))
            {
                return Err(e("role", "UNSUPPORTED_ROLE"));
            }
            if !obj
                .get("name")
                .and_then(Value::as_str)
                .is_some_and(|s| no_more_units(s, c.max_name_units))
            {
                return Err(e("name", "INVALID_NAME"));
            }
        } else {
            if obj.contains_key("role") {
                return Err(e("role", "UNEXPECTED_TARGET"));
            }
            if obj.contains_key("name") {
                return Err(e("name", "UNEXPECTED_TARGET"));
            }
        }
        if form.value == ValueKind::None {
            if obj.contains_key("value") {
                return Err(e("value", "UNEXPECTED_VALUE"));
            }
        } else {
            let value = obj
                .get("value")
                .and_then(Value::as_str)
                .filter(|s| no_more_units(s, c.max_value_units))
                .ok_or_else(|| e("value", "INVALID_VALUE"))?;
            if form.value == ValueKind::Key && !c.keys.iter().any(|k| k == value) {
                return Err(e("value", "UNSUPPORTED_KEY"));
            }
            if form.value == ValueKind::LocalRoute && !local_path(value, c) {
                return Err(e("value", "NONLOCAL_ROUTE"));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use design_harness_providers::{CancelToken, Provider, ProviderRequest, generate};
    use std::{
        collections::BTreeSet,
        io::Write,
        path::PathBuf,
        process::{Command, Stdio},
    };

    // Invented protocol-only cases; no holdout brief, UI, screenshot or result.
    // Flags respectively indicate worker acceptance and structural schema acceptance.
    fn cases() -> Vec<(String, Value, bool, bool)> {
        let c = contract();
        let mut out = vec![];
        for form in &c.forms {
            for action in &form.actions {
                let val = match form.value {
                    ValueKind::Key => "Enter",
                    ValueKind::LocalRoute => "/demo?view=local#top",
                    _ => "example",
                };
                // Every union of the three conditional fields for every action.
                for mask in 0..8 {
                    let mut row = json!({"action":action});
                    if mask & 1 != 0 {
                        row["role"] = json!("button");
                    }
                    if mask & 2 != 0 {
                        row["name"] = json!("Synthetic example");
                    }
                    if mask & 4 != 0 {
                        row["value"] = json!(val);
                    }
                    let target = if form.target { 3 } else { 0 };
                    let value = if form.value == ValueKind::None { 0 } else { 4 };
                    let passes = mask == (target | value);
                    out.push((format!("{action}-mask-{mask}"), row, passes, passes));
                }
                if form.target {
                    for role in &c.roles {
                        let mut row = json!({"action":action,"role":role,"name":""});
                        if form.value != ValueKind::None {
                            row["value"] = json!(val);
                        }
                        out.push((format!("{action}-{role}"), row, true, true));
                    }
                }
            }
        }
        for key in &c.keys {
            out.push((
                format!("key-{key}"),
                json!({"action":"press","value":key}),
                true,
                true,
            ));
        }
        for (case, row, passes, schema_passes) in [
            (
                "unsupported-role",
                json!({"action":"expectVisible","role":"private-synthetic-role","name":""}),
                false,
                false,
            ),
            (
                "unknown-action",
                json!({"action":"unknown-synthetic-action"}),
                false,
                false,
            ),
            (
                "unknown-field",
                json!({"action":"back","private-synthetic-field":true}),
                false,
                false,
            ),
            ("invalid-object", json!(["back"]), false, false),
            (
                "nonstring-name",
                json!({"action":"click","role":"button","name":8}),
                false,
                false,
            ),
            (
                "nonstring-role",
                json!({"action":"click","role":null,"name":""}),
                false,
                false,
            ),
            (
                "nonstring-value",
                json!({"action":"fill","role":"textbox","name":"","value":null}),
                false,
                false,
            ),
            (
                "nonempty-value",
                json!({"action":"check","role":"checkbox","name":"","value":""}),
                false,
                false,
            ),
            (
                "unexpected-target",
                json!({"action":"press","name":"","value":"Enter"}),
                false,
                false,
            ),
            (
                "long-name",
                json!({"action":"click","role":"button","name":"a".repeat(201)}),
                false,
                false,
            ),
            (
                "utf16-name-at-limit",
                json!({"action":"click","role":"button","name":"🙂".repeat(100)}),
                true,
                true,
            ),
            (
                "utf16-name-too-long",
                json!({"action":"click","role":"button","name":"🙂".repeat(101)}),
                false,
                true,
            ),
            (
                "long-value",
                json!({"action":"expectText","role":"status","name":"","value":"x".repeat(513)}),
                false,
                false,
            ),
            (
                "utf16-value-too-long",
                json!({"action":"expectValue","role":"textbox","name":"","value":"🙂".repeat(257)}),
                false,
                true,
            ),
            (
                "invalid-key",
                json!({"action":"press","value":"F9"}),
                false,
                false,
            ),
        ] {
            out.push((case.into(), row, passes, schema_passes));
        }
        for (i, (path, passes)) in [
            ("/", true),
            ("/sample?filter=a%20b#top", true),
            ("/%2f..", true),
            ("/é?uppercase=Token", true),
            ("/sample?token=redacted", false),
            ("/sample?%74%6fken=redacted", false),
            ("/sample?%zz=1&token", false),
            ("/sample#?token=fragment", true),
            ("/sample?Token=other", true),
            ("/sample?to+ken=other", true),
            ("//example.invalid", false),
            ("https://example.invalid/", false),
            ("/\\example.invalid/", false),
            ("/sample\npath", false),
            ("not-local", false),
        ]
        .into_iter()
        .enumerate()
        {
            out.push((
                format!("route-{i}"),
                json!({"action":"expectURL","value":path}),
                passes,
                true,
            ));
        }
        out
    }

    #[test]
    fn closed_forms_preserve_roles_and_reject_bad_model_step_shapes() {
        let c = contract();
        let action_count = c.forms.iter().map(|f| f.actions.len()).sum::<usize>();
        assert_eq!(action_count, 15);
        assert_eq!(
            c.forms
                .iter()
                .flat_map(|f| &f.actions)
                .collect::<BTreeSet<_>>()
                .len(),
            action_count
        );
        assert_eq!(c.roles.len(), 20);
        assert_eq!(c.roles.iter().collect::<BTreeSet<_>>().len(), c.roles.len());
        for (name, row, accepted, model_shape) in cases() {
            assert_eq!(
                validate_steps(&json!([row.clone()])).is_ok(),
                accepted,
                "{name}"
            );
            let mut request = ProviderRequest::new(
                Provider::Mock,
                "Only a schema fixture",
                model_steps_schema(),
            );
            request.mock_output = Some(json!([row, {"action":"back"}]));
            assert_eq!(
                generate(&request, &CancelToken::default()).is_ok(),
                model_shape,
                "{name}: model shape"
            );
        }
        let mut request =
            ProviderRequest::new(Provider::Mock, "Model plan cap", model_steps_schema());
        for n in [0, 1, 2, 20, 21, 40, 41] {
            let rows = json!(vec![json!({"action":"back"}); n]);
            assert_eq!(
                validate_steps(&rows).is_ok(),
                (1..=40).contains(&n),
                "preflight count {n}"
            );
            request.mock_output = Some(rows);
            assert_eq!(
                generate(&request, &CancelToken::default()).is_ok(),
                (2..=20).contains(&n),
                "model count {n}"
            );
        }
    }

    #[test]
    fn report_details_never_echo_an_unknown_field_or_value() {
        let result=validate_steps(&json!([{"action":"click","role":"button","name":"private name"},
            {"action":"expectText","role":"private-synthetic-role","name":"private target","value":"private content"}])).unwrap_err();
        assert_eq!(
            result.to_string(),
            "FLOW_CONTRACT_INVALID: step=2 field=role category=UNSUPPORTED_ROLE"
        );
        assert_eq!(
            Diagnostic::from_worker(
                &json!({"step":2,"field":"role","category":"UNSUPPORTED_ROLE","detail":"private"})
            ),
            Some(result)
        );
        assert!(
            Diagnostic::from_worker(
                &json!({"step":2,"field":"PRIVATE","category":"UNSUPPORTED_ROLE"})
            )
            .is_none()
        );
        assert!(
            Diagnostic::from_worker(
                &json!({"step":41,"field":"role","category":"UNSUPPORTED_ROLE"})
            )
            .is_none()
        );
        assert_eq!(
            Diagnostic::model_output_rejected().to_string(),
            "FLOW_CONTRACT_INVALID: step=unknown field=brief category=MODEL_SCHEMA_REJECTED"
        );
    }

    #[test]
    #[ignore = "requires DESIGN_HARNESS_TEST_PROTOCOL pointing at a newly compiled worker protocol.js and Node on PATH"]
    fn worker_and_runtime_validate_every_action_role_and_field_shape_consistently() {
        let mut program = Command::new("node");
        let protocol = PathBuf::from(std::env::var_os("DESIGN_HARNESS_TEST_PROTOCOL").unwrap());
        assert!(protocol.is_absolute() && protocol.is_file());
        let runner = r#"
          import {readFileSync} from 'node:fs';
          import {pathToFileURL} from 'node:url';
          const {parseInput}=await import(pathToFileURL(process.argv[1]));
          const data=JSON.parse(readFileSync(0,'utf8'));
          const base={candidate:'synthetic',origin_id:'preview1',route:'/',state:'ready',locale:'it-IT',viewport:{width:390,height:844,dpr:1}};
          process.stdout.write(JSON.stringify(data.map(steps=>{try{parseInput({...base,steps},'exercise');return null;}catch(e){if(e.code!=='INVALID_REQUEST'||!e.flow)throw e;return e.flow;}})));
        "#;
        let named = cases();
        let mut sequences = named
            .iter()
            .map(|(_, row, _, _)| json!([row]))
            .collect::<Vec<_>>();
        sequences.extend(
            [0, 2, 40, 41]
                .into_iter()
                .map(|n| json!(vec![json!({"action":"back"}); n])),
        );
        // The middle step is invalid; the reported index must not depend on its actual value.
        sequences.push(json!([{"action":"back"},{"action":"focus","name":"private","role":"private-synthetic-role"},{"action":"back"}]));
        let mut runner = program
            .args(["--input-type=module", "--eval", runner, "--"])
            .arg(protocol)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()
            .unwrap();
        runner
            .stdin
            .take()
            .unwrap()
            .write_all(&serde_json::to_vec(&sequences).unwrap())
            .unwrap();
        let result = runner.wait_with_output().unwrap();
        assert!(result.status.success());
        let output: Vec<Value> = serde_json::from_slice(&result.stdout).unwrap();
        assert_eq!(output.len(), sequences.len());
        for (i, (steps, actual)) in sequences.iter().zip(output).enumerate() {
            let expected = validate_steps(steps).err();
            assert_eq!(actual.is_null(), expected.is_none(), "case {i}");
            if expected.is_some() {
                assert_eq!(Diagnostic::from_worker(&actual), expected, "case {i}");
            }
        }
    }
}
