# Browser process contract

Rust launches the compiled worker at a known path with separate arguments and no shell. For beta, use one process per run, one ephemeral context per candidate and origin, and one command at a time. External research profiles cannot see the project server.

## JSON Lines over stdin and stdout

- Start with `hello` carrying major version and capabilities. Then support `capture, inspect, exercise, audit, close`. Return exactly one response per request with matching ID. Logging to stdout violates the protocol. Keep stderr logs bounded and private.
- Use JSON Schema 2020-12 in `schemas/v1/` with required fields, `additionalProperties:false`, bounded sizes and finite values. Stop on unknown major versions. Reject arbitrary scripts or selectors from pages.
- Start with a 1 MiB line limit. Pass attachments by ID. The coordinator resolves a temporary directory, verifies regular files, canonical paths, sizes and hashes, then imports them into storage. Keep base64 screenshots out of the database.

```xml
<request><![CDATA[
{"v":1,"id":"m7","run":"r1","op":"capture","timeout_ms":30000,
 "input":{"candidate":"b1","route":"/jobs","origin_id":"preview1",
 "viewport":{"width":390,"height":844,"dpr":1},"state":"ready","locale":"it-IT"}}
]]></request>
<response><![CDATA[
{"v":1,"id":"m7","run":"r1","ok":true,
 "output":{"files":["full.png","dom.json","ax.yml"],"ready":true,"warnings":[]}}
]]></response>
<error_response><![CDATA[
{"v":1,"id":"m7","run":"r1","ok":false,
 "error":{"code":"RENDER_TIMEOUT","retryable":true,"detail":"Waiting for fonts"}}
]]></error_response>
```

- The caller also enforces an absolute deadline. Discard late or mismatched responses. Allow one cold restart for idempotent reads. After mutation timeout, require proof of nonexecution before retrying.
- Test partial frames, Unicode, newlines, polluted stdout, dead processes, missing files, paths outside the root and duplicate responses. Partial responses can never support PASS.

[English index](README.md) · [Originale italiano](../09-protocollo-worker.md)
