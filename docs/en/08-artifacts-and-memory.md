# Artifacts, memory and precedence

## Two separate spaces

- Maintain `PRODUCT.md`, `DESIGN.md`, `design.tokens.json`, `content.md` and `DECISIONS.md` under `design/` by default in the target project. Update only authorized sections of existing equivalents. Preserve instructions, tokens and branding elsewhere.
- In private engine storage, `runs/<run_id>/` holds readable exports. Identify each blob by SHA-256 and size. Write a temporary file, sync it, rename on the same volume, then record the transaction. The database governs events and blobs govern content. Rebuild inconsistent indexes.

```xml
<manifest><![CDATA[
run.json              engine version, provider, capabilities, budget and state
references.json       origins, rights, relevance and selected use
concepts.json         hypotheses and reasons for exclusion
decisions.jsonl       facts, assumptions, accepted and rejected choices
design-graph.json     graph by page, state and viewport
assets.json           hash, license, crop, credits and alternatives
approved-mockups/     frozen target, origin and approval type
screenshots/          components, page, states, optional traces
evaluation.json       comparisons, order, disagreements and evidence
quality-report.json   outcome, exceptions, issues and skipped checks
]]></manifest>
```

## Precedence and invalidation

- Apply safety constraints and effective permissions first, then current assignment, user decisions, project contracts, explicit assumptions, references and finally aesthetic suggestions. Isolate conflicting hard constraints.
- `selected_by=system` means automatic selection. Never present it as user approval. Record rejection reasons to prevent recurrence.
- Brief changes invalidate research and downstream work. New assets invalidate affected renders. Rubric changes require fresh reviews and can reuse applicable renders.
- Build cache keys from ordered input hashes, prompt, model, schema and tool version. Include fonts, data, browser and viewport for renders. Never transfer memory or assets across projects without consent.

[English index](README.md) · [Originale italiano](../08-artefatti-e-memoria.md)
