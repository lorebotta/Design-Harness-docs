use super::*;

fn invoke(s: &mut Store, input: &[u8]) -> R<Value> {
    execute(s, parse(input)?)
}

#[test]
fn shell_memory_exposes_values_only_for_explicit_get_and_rejects_generic_rpc_aliases() {
    let td = tempfile::tempdir().unwrap();
    let dir = td.path().join("progetto");
    std::fs::create_dir(&dir).unwrap();
    let mut store = Store::open(&td.path().join("vaults"), &dir).unwrap();
    assert_eq!(
        invoke(&mut store, br#"{"action":"list"}"#).unwrap(),
        json!({"profiles":[]})
    );
    let receipt = invoke(
        &mut store,
        br#"{"action":"create","preferences":["PROVA_PRIVATA"]}"#,
    )
    .unwrap();
    assert!(!receipt.to_string().contains("PROVA_PRIVATA"));
    let id = receipt["receipt"]["id"].as_str().unwrap();
    let command = |request: Value| serde_json::to_vec(&request).unwrap();
    assert!(
        !invoke(&mut store, br#"{"action":"list"}"#)
            .unwrap()
            .to_string()
            .contains("PROVA_PRIVATA")
    );
    assert_eq!(
        invoke(&mut store, &command(json!({"action":"get","id":id}))).unwrap()["profile"]["preferences"],
        json!(["PROVA_PRIVATA"])
    );
    let not_confirmed = json!({"action":"delete","id":id,"expected_revision":1,"confirm":false});
    assert_eq!(
        invoke(&mut store, &command(not_confirmed))
            .unwrap_err()
            .to_string(),
        "CONFIRM_REQUIRED"
    );
    let deleted = json!({"action":"delete","id":id,"expected_revision":1,"confirm":true});
    assert_eq!(
        invoke(&mut store, &command(deleted)).unwrap()["receipt"]["preference_count"],
        0
    );
    for op in ["memory", "memory.get", "client_memory"] {
        let reply = app::exchange(&command(
            json!({"v":1,"id":"blocked","op":op,"input":{"project_id":store.project_id(),"action":"get","id":id}}),
        ));
        assert_eq!(reply["error"]["code"], "UNKNOWN_OPERATION");
        assert!(!reply.to_string().contains("PROVA_PRIVATA"));
    }
}

#[test]
fn strict_grammar_and_error_messages_do_not_repeat_input() {
    for unsafe_input in [
        br#"{"action":"PROVA_PRIVATA"}"#.as_slice(),
        br#"{"action":"list","remote":true}"#,
        br#"{"action":"get","id":"irrelevant","client":"PROVA_PRIVATA"}"#,
        br#"{"action":"create","id":"selected","preferences":[]}"#,
        br#"{"action":"create","preferences":["text"],"preferences":["different"]}"#,
    ] {
        assert_eq!(
            parse(unsafe_input).err().unwrap().to_string(),
            "INVALID_MEMORY_COMMAND"
        );
    }
    let over = vec![b'X'; MAX_REQUEST_BYTES + 1];
    assert_eq!(
        parse(over.as_slice()).err().unwrap().to_string(),
        "MEMORY_INPUT_TOO_LARGE"
    );
}

#[test]
fn desktop_memory_requires_exact_grammar_before_resolving_project() {
    for command in [
        json!({"action":"get","id":"fixture","external":true}),
        json!({"action":"list","session_id":"fixture"}),
        json!({"action":"create","preferences":"PRIVATE_SYNTHETIC"}),
    ] {
        let reply = app::exchange(
            &serde_json::to_vec(
                &json!({"v":1,"id":"memory-test","op":"client_memory.manage",
                "input":{"project_id":"unused","command":command}}),
            )
            .unwrap(),
        );
        assert_eq!(reply["error"]["code"], "INVALID_MEMORY_COMMAND");
        assert!(!reply.to_string().contains("PRIVATE_SYNTHETIC"));
    }
    let reply = app::exchange(
        br#"{"v":1,"id":"memory-test","op":"client_memory.manage","input":{"project_id":"unused","session_id":"other","command":{"action":"list"}}}"#,
    );
    assert_eq!(reply["error"]["code"], "UNKNOWN_INPUT_FIELD");
}
