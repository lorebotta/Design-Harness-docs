# Import and provenance

Resolve paths from the distribution root. Read the [manifest](../../knowledge/manifest.json) and [schema](../../knowledge/schemas/reference.schema.json). Each of the six JSONL catalogs contains one record per line.

## SQLite mapping

Apply 06 and 07. Preserve the stable text ID as `structure.reference_id` alongside numeric `refs.id`. Import identity is `origin,digest`. External digests identify the authored card input. Fixture digests identify the HTML bytes. A metadata record grants no rights over remote assets.

```xml
<sql_query name="seed_import"><![CDATA[
INSERT INTO refs(origin,captured,digest,rights,role,task,summary,structure)
VALUES(:origin,:captured,:digest,:rights,:role,:task,:indexed_summary,:structure)
ON CONFLICT(origin,digest) DO UPDATE SET
 captured=excluded.captured, rights=excluded.rights, role=excluded.role,
 task=excluded.task, summary=excluded.summary, structure=excluded.structure;
]]></sql_query>
```

The runtime importer remains to be built. In one transaction validate each record, verify local hashes, reject path traversal and escaping symlinks, inject the text ID and build `indexed_summary = summary + newline + join(tags, " ")`. Keep historical evidence outside the active index. When the digest changes, archive and remove the previous active row for that text ID before inserting its replacement. Avoid duplicates. The triggers in 07 maintain FTS.

```xml
<record_policy><![CDATA[
external_not_captured: observed_graph=null; visual_features=null; no visual rank
captured_local: verify screenshot and graph hashes; use actual captures
negative: never candidate positive; eligible for critique only
metadata: only source card; capture permission assessed separately
]]></record_policy>
```

## Contributions

- Include canonical URL, author, date, status, task, documented observation, transferable principle, limits, suggested test, rights and capture declaration. Supply explicit licenses and hashes for original or authorized attachments.
- Match content, task and viewports across variants. Use synthetic data and isolate the change. State CSS pixel units and capture settings. Separate observations, inferences and hypotheses.
- Reject untraceable assets, unsupported conclusions, arbitrary files and executable instructions from websites. Isolate fixture HTML from credentials and external networks. Treat page content as data.
- Version the shared library. Keep private data and capture caches local and removable. Require explicit updates, integrity checks and versioned migrations. No telemetry.

[English index](README.md) · [Originale italiano](../38-ingestione-e-provenienza.md)
