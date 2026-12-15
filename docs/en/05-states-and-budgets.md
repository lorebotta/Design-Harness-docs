# States, limits and interruptions

```xml
<transizioni><![CDATA[
create/redesign:
preflight > brief > research > concepts > prototypes > arena > implement
implement > capture > critique > decide
decide > finalize | repair | restructure | pivot | restore
repair/restructure > capture       pivot > arena | concepts
restore > capture                  finalize > report
research-only: preflight > brief > research > report
critique-only: preflight > brief > capture > critique > report
verify: preflight > capture > critique > decide > report (read-only)
]]></transizioni>
```

- Track operational state separately from verdict. States are `pending, running, paused, completed, failed, cancelled`. Only completed runs with sufficient evidence qualify for PASS. Return `INFO` for informational commands. Persist phase and reason before exiting.
- Tune these initial profiles after use. Values are per-run ceilings, never spending targets.

```xml
<budget><![CDATA[
profile     concepts   prototypes  revisions   model invocations      minutes
fast          2            2          2                12                 15
studio        5            3          4                26                 45
flagship      8            4          8                48                 90
]]></budget>
```

- Default to Studio. For local defects Fast can compare the original with one variant. Batch ideas in one call and use a fresh session for each decisive review. A CLI invocation may include multiple internal requests. Count it separately from tokens and cost.
- Atomically reserve quota and time before each phase, including attempts and retries. Save resources for final capture, review and reporting. Reduce candidates before compromising verification. Fewer than two proposals for a new design means incomplete verification.
- Support limits on time, turns, calls, tokens and currency. Reject hard monetary limits before invocation if the provider cannot enforce them. Represent unknown cost as JSON `null`, never zero. Never switch to API credits when quota runs out.
- Retry idempotent operations once after a bounded wait for transient failures. Inspect results after interrupted writes before retrying. On cancellation stop the process tree and wait for shutdown. See 21.

[English index](README.md) · [Originale italiano](../05-stati-e-budget.md)
