# Hybrid retrieval and diversification

## First version without a GPU

- Filter by rights, surface type, task, language and required data. Prioritize relevance. Use local Italian and English synonyms. Avoid automatic industry presets.
- Build four rankings. Use FTS5 for text, action/object/frequency set overlap for task, the graph for structure and a normalized 4×4 thumbnail grid with luminance and edge distribution for appearance. These low-cost features cannot measure taste. Leave visual scores absent for text-only sources.
- Initially use weighted Jaccard on multisets of typed relationships, including role sequences and mobile transformations. Two empty sets mean no signal. See 14.
- Combine rankings with Reciprocal Rank Fusion. Start with weight 2 for task and structure and 1 for text and appearance. Start ranks at 1. Exclude channels unavailable across the query and record individual result coverage. For an initial brief without images use only explicit functional and structural constraints.
- Diversify with Maximal Marginal Relevance. Normalize relevance by the positive maximum. If zero, report a gap and skip division. For candidates without shared channels, at least deduplicate by origin and hash.

```xml
<ranking><![CDATA[
R(d) = sum_channel (weight[channel] / (60 + rank[channel,d]))
missing rank = no term
relevance(d) = R(d) / max(R)
MMR(d) = 0.7 * relevance(d) - 0.3 * max_similarity(d, selected)
max_similarity(d, empty) = 0
]]></ranking>
```

- Stop at 3–6 useful examples. Aim for two direct matches, one cross-domain reference and one labeled counterexample. Deduplicate reposts and order ties consistently by ID. Report insufficient relevance.
- At equal relevance of 0.9, analogues with similarities of 0.95 and 0.35 score 0.345 and 0.525. The second adds information.
- Later consider multimodal embeddings or UIClip with model-version caching. First verify selection improves. Never implicitly transmit private images to new providers.

## Seed integration

Exclude `external_not_captured` records in [37](37-visual-library.md) from structural and visual ranking until captured. Retrieve negatives separately for critique.

[English index](README.md) · [Originale italiano](../13-recupero-e-diversita.md)
