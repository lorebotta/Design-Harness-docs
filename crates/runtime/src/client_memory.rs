//! Explicit local management. Never a workspace payload or an agent capability.
use super::*;
use serde::Deserialize;

const MAX_REQUEST_BYTES: usize = 32_768;

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
enum Request {
    List {},
    Get {
        id: String,
    },
    Create {
        preferences: Vec<String>,
    },
    Replace {
        id: String,
        expected_revision: u32,
        preferences: Vec<String>,
    },
    Delete {
        id: String,
        expected_revision: u32,
        confirm: bool,
    },
}

pub(super) fn command(project_id: &str, input: impl Read) -> R<Value> {
    let request = parse(input)?;
    let mut store = project(project_id)?.store()?;
    execute(&mut store, request)
}

// Dedicated desktop command; do not put preferences in workspace, settings,
// Studio, agent context, or generic RPC error diagnostics.
pub(super) fn manage(project_id: &str, input: &Value) -> R<Value> {
    let run = || -> R<Value> {
        let request = parse(serde_json::to_vec(input)?.as_slice())?;
        let mut store = project(project_id)?.store()?;
        execute(&mut store, request)
    };
    run().map_err(|error| {
        let code = error.to_string();
        match code.as_str() {
            "MEMORY_INPUT_TOO_LARGE"
            | "INVALID_MEMORY_COMMAND"
            | "INVALID_MEMORY_PREFERENCES"
            | "INVALID_MEMORY_PROFILE_ID"
            | "INVALID_MEMORY_REVISION"
            | "MEMORY_PROFILE_UNAVAILABLE"
            | "STALE_MEMORY_REVISION"
            | "MEMORY_PROFILE_LIMIT"
            | "CONFIRM_REQUIRED"
            | "PROJECT_BUSY"
            | "UNKNOWN_PROJECT" => code.into(),
            _ => "MEMORY_MANAGEMENT_UNAVAILABLE".into(),
        }
    })
}

// Only parsed, explicitly confirmed deletions may reach code that opens a vault.
struct CheckedInput(Request);

fn parse(input: impl Read) -> R<CheckedInput> {
    let mut raw = Vec::new();
    input
        .take((MAX_REQUEST_BYTES + 1) as u64)
        .read_to_end(&mut raw)?;
    if raw.len() > MAX_REQUEST_BYTES {
        return fail("MEMORY_INPUT_TOO_LARGE");
    }
    // serde's type/field errors can reproduce input in diagnostics.
    let request: Request = serde_json::from_slice(&raw).map_err(|_| "INVALID_MEMORY_COMMAND")?;
    if matches!(&request, Request::Delete { confirm: false, .. }) {
        return fail("CONFIRM_REQUIRED");
    }
    Ok(CheckedInput(request))
}

fn execute(store: &mut Store, CheckedInput(request): CheckedInput) -> R<Value> {
    match request {
        Request::List {} => Ok(json!({"profiles":store.memory_profiles()?})),
        Request::Get { id } => Ok(json!({"profile":store.memory_profile(&id)?})),
        Request::Create { preferences } => {
            Ok(json!({"receipt":store.create_memory_profile(&preferences)?}))
        }
        Request::Replace {
            id,
            expected_revision,
            preferences,
        } => Ok(
            json!({"receipt":store.replace_memory_preferences(&id,expected_revision,&preferences)?}),
        ),
        Request::Delete {
            id,
            expected_revision,
            ..
        } => Ok(json!({"receipt":store.delete_memory_profile(&id,expected_revision)?})),
    }
}

#[cfg(test)]
mod tests;
