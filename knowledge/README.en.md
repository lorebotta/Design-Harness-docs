# Visual library · seed v1

[Browse the gallery](GALLERY.md) · [Italian catalog](README.md) · [Integration](../docs/en/37-visual-library.md) · [Data contract](../docs/en/38-import-and-provenance.md)

Open `knowledge/index.en.html` in a browser after downloading the full repository. The [54 source cards](SOURCES.en.md), the [18 pairs](CASES.en.md) and the [visual studies](studies/README.en.md) have an English version with the same IDs. The records in `references/*.jsonl` and the notes inside each case folder stay in Italian, because their fingerprints are checked. Keep these files together when handing the project to a coding agent.

## What to look for

1. Pick a task in the gallery. Compare the same content at the same width. Decide what moved and what became easier to find.
2. Follow the case link to inspect the proposed intervention, affected region, evidence and retest. Use the HTML to examine interaction where supported. Some controls are static.
3. Use the related source cards as leads. They document rationale and limits. A professional visual comparison requires actual authorized captures.

The six families cover landing pages, operational tools, commerce, service flows, editorial work and redesign. They include 54 external text cards and 36 local variants grouped into 18 pairs. See [the inventory](manifest.json), [discovery log](discovery-sources.json) and [recorded results](VALIDATION.json).

## Maintainer check

From a trusted checkout, use Python 3.10+ with jsonschema 4.18+ and SQLite 3.37+ with JSON and FTS5. Run `python3 tools/verify_seed.py` from the root. This optional check reads local files and replays the SQL examples in memory. It does not start a browser, call a provider or implement the engine. See [capture limits](../docs/en/40-fixtures-and-calibration.md).

## Provenance

The screenshots depict fictional teaching examples created for this project. The external cards include no third-party screenshots. Preserve the [provenance notes](PROVENANCE.en.md). The proposed license for future code is pending maintainer confirmation. Check source rights before capturing or sharing external material.
