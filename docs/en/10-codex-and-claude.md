# Agent integration

## Shared contract

Expose `probe, generate, inspect_images, cancel, usage`. Record version, resolved executable, accepted schema, vision capabilities, read access, isolated writes, limits and authentication mode without reading credentials. Local checks consume no model calls. Live tests count against the declared budget.

```xml
<adapter_examples><![CDATA[
codex exec --sandbox read-only --json --output-schema review.schema.json -i a.png -i b.png -
claude -p --output-format json --json-schema '<compatible schema>' --no-session-persistence --tools Read
]]></adapter_examples>
```

These examples illustrate arguments. Pass prompts via stdin and values as arrays. Never interpolate shell command strings. Verify flags and behavior against the installed version.

- **Codex.** Separate JSONL events from the final response. Handle `turn.failed` and nonzero exit codes. The schema flag takes a path. Allow only `workspace-write` inside a dedicated copy for writes. Prepare a temporary repository there if required. [Execution](https://developers.openai.com/codex/noninteractive) and [CLI](https://developers.openai.com/codex/cli/reference).
- **Claude Code.** The schema flag takes content. Extract structured output and check errors and limits. For critique expose only an anonymized image folder through verified restricted reads or supported multimodal input. Tool selection alone cannot isolate the filesystem. [CLI](https://code.claude.com/docs/en/cli-reference) and [programmatic mode](https://code.claude.com/docs/en/headless).
- Validate locally even with provider schema guarantees. Project the schema onto the supported subset, then validate against the full contract. Allow one repair before ERROR. The model cannot issue the delivery verdict.
- Use fresh review contexts without author identity, generator transcripts or target repository instructions. Disable unnecessary hooks, plugins and MCP where supported. If nested execution is blocked, run from an external terminal or return OPEN with a checkpoint. Never bypass permissions.
- Avoid automatic `--bare` because it may change authentication. See 30 for quotas and compatibility.

[English index](README.md) · [Originale italiano](../10-codex-e-claude.md)
