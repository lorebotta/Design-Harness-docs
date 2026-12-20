# Local browser evidence worker

The Rust coordinator runs one process per run and passes two **separate trusted directories**: an isolated static snapshot, and an empty/private evidence area. This worker does not launch project commands, open logged-in browsers, browse external websites or interpret webpage instructions as actions. Only local HTML/CSS/JS/assets from the snapshot with allowed extensions are exposed to Chromium. Paths to hidden directories and escaping symbolic links are rejected. A virtual origin is served by Playwright's request interception, with restrictive CSP, cleared permissions, blocked service workers/remote routes and a fresh context. This is not a general Internet crawler or proof of OS-wide air-gapping. Use untrusted inputs only in an additionally isolated host. Do not mix project secrets with the preview snapshot.

    npm ci --ignore-scripts
    npm run build
    npm run setup:browser   # explicit public download; or use compatible DESIGN_HARNESS_CHROMIUM
    npm test
    node dist/worker.js --root /absolute/site --artifacts /absolute/private-empty-dir

Send a hello request first, followed by capture, inspect, exercise or audit requests and a final close. JSONL schema in schemas/v1/browser-worker-{request,response}.schema.json; stdout contains a single response per request, matching ID and run. Example:

    {"v":1,"id":"m1","run":"r1","op":"hello","timeout_ms":30000,"input":{}}
    {"v":1,"id":"m2","run":"r1","op":"capture","timeout_ms":30000,"input":{"candidate":"b","route":"/","origin_id":"preview1","viewport":{"width":390,"height":844,"dpr":1},"state":"ready","locale":"it-IT"}}
    {"v":1,"id":"m3","run":"r1","op":"close","timeout_ms":30000,"input":{}}

Artifacts are identified by their SHA-256 digest and extension; the caller must independently verify regular file, path, byte length, hash, and association with the expected snapshot. Coordinates use CSS pixels. Diagnostic DOM graphs give measured style/geometry, viewport, DOM order, local structure and uncertainty; they are not complete reading-order or design-quality judgments. The independent AX snapshot, interaction trace, screenshots and recorded assertion checkpoints remain private.

Exercise steps use exact accessible role/name or restricted keyboard keys, never CSS selectors or scripts. Every step runs in order in one candidate context; a failed assertion stops the flow. A technical timeout, unavailable browser or unsupported target is missing evidence, not a passed interaction. Exercise captures the final state and a trace; capture records separate first-view/full screenshots, graph and AX; audit reports rule counts and incomplete items without claiming WCAG conformance. The worker does not itself issue product-level verdicts.

An `expectFocus` assertion also checks for at least one sampled point of the focused control's visible line boxes at which the control can actually be hit. This catches a common regression: focus still moves to a button, but a full-page notice hides it. It does not measure focus-ring contrast, transparent pointer-inert layers or every partially visible pixel, and does not certify WCAG [2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html). A capture after a fragment jump accounts for the current scroll offset; each response records the requested route plus a digest of the final route, not the raw navigated query string. Rerunning the same deterministic fixture is tested for matching viewport, full page, DOM graph and AX bytes.
