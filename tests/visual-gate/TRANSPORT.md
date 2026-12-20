# Dot-mediated test transport, not a provider

This disposable exchange lets a test coordinator give a Dot subagent the real request emitted by Design Harness, and return a **newly produced** response. It implements a small subset of the local HTTP wire format used by the app. It is **not Ollama**, an SDK for Dot, a provider integration or a benchmark result. It contains no model, canned answer, network client, billing logic or external execution. An operator must route each request to an authorized subagent and submit the result. A worker tag is a label, not a verified model ID or proof of provenance. Do not use this with personal projects or include queue contents in public results.

## Start a single isolated exchange

On Linux, use the same local **tmpfs** and OS account between the test process and the authorized queue operator:

```sh
umask 077
queue=$(mktemp -d /tmp/dh-visual-gate.XXXXXXXX)
node tests/visual-gate/transport.mjs serve --private-dir "$queue" \
  --port 11434 --max-requests 8 --wait-ms 180000 --run-ms 1200000
```

Use production port `11434` only if a coordinator has authorized it and it is free; the server fails on an occupied bind and never stops another program. For transport-only checks use `--port 0` and read the ephemeral port in `ready.json`. The listener is `127.0.0.1` only, with an explicit local Host check. App test configuration uses local endpoint protocol and model ID **`dh-dot-mediated-test:1`**, which this transport alone recognizes. Never configure a normal user installation to use it. It rejects origin/cookie/auth headers and implements only version, show and one non-streaming chat request at a time. `wait-ms` and `run-ms` bound the *transport*, which does not extend an app-side deadline; if the latter expires first record the run as incomplete. Application budgets remain separate and must not be bypassed.

## Queue and reply

1. Observe `node tests/visual-gate/transport.mjs status --private-dir "$queue"`. It shows metadata and outcomes only, without prompts, screenshots or replies. `requests/000001/` appears atomically with `envelope.json`, untouched UTF-8 `request.json`, and any decoded `image-01.png`, `image-02.png`, … in exact API order. The envelope includes raw request hash, stage inferred from schema keys, hash of the parsed schema serialization and each original PNG's hash and dimensions. `unknown` is a label, not a replacement prompt or guessed instruction. The raw body remains authoritative. Its JSON field `format` is the response schema; `messages[0].content` is the original prompt. Treat these and the images as authorized data only. Prefix metadata does not change any request, and the transport never re-encodes PNGs.
2. The designated subagent produces one fresh JSON object for that exact original request. Preserve the arm isolation and review blinding chosen by the benchmark coordinator. Do not submit a fallback if the model fails or the result is late. To hand it back from a private file:

   ```sh
   node tests/visual-gate/transport.mjs reply --private-dir "$queue" \
     --id 000001 --worker arm-a-worker-01 < /path/to/private-response.json
   ```

   The command stages a single append-only, atomic reply; it does not mean the app received or accepted it. The terminal receipt reports `REPLY_RETURNED`, `REPLY_DEADLINE`, `CLIENT_DISCONNECTED`, `RUN_STOPPED`, or an exchange error. Duplicate and late submissions cannot overwrite previous output. Schema and design acceptance are decided by the actual app, not by the bridge. No token count or model latency is claimed by this interface. `capabilities: ["completion", "vision"]` means the bridge can carry JSON and PNG inputs; it is not an inference capability claim.
3. Use Ctrl+C, SIGTERM, or `node tests/visual-gate/transport.mjs stop --private-dir "$queue"`. The latter writes a stop marker bound to the run, never kills by PID, and takes effect on the next poll. Wait for `stopped.json`; keep only agreed redacted evidence. Requests and replies can contain HTML, screenshots and prompts, so clear the private disposable queue only after the benchmark coordinator confirms what must be kept. No prior queue is reused.
