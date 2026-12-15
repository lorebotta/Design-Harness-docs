# Design graph

The graph recognizes compositions across color and font changes, checks intended alignments and ties each critique to an observed element. No graph database is required.

## Extraction

- For each route, state and viewport start from landmarks, headings, forms, controls, images, tables and groups. Collapse technical wrappers while preserving groups that impose layout constraints. Distinguish hidden, overlapping, offscreen and genuinely clipped elements.
- Keep logical IDs stable across sizes using semantic keys, anonymized accessible names and context. Mark ambiguous matches as uncertain. List position or generated classes alone are insufficient.
- Measure rectangles in CSS pixels and record scroll and reference area. Normalize x and width by container width, y and height by container height. Preserve original bounding boxes for cropping. Account for DPR changes when converting image pixels to CSS pixels.
- Record actual loaded family when detectable, size, weight, line height, spacing, colors, available contrast, padding, DOM order, perceived order and estimated priority. Include source and confidence for visual inferences. Images alone cannot establish exact ARIA roles or CSS.

```xml
<graph_example><![CDATA[
{"route":"/jobs","state":"ready","viewport":[390,844],"dpr":1,
 "nodes":[{"id":"job","role":"article","box":[16,96,358,120],"source":"dom"},
          {"id":"open","role":"link","box":[32,145,176,44],"source":"dom"}],
 "edges":[{"from":"job","to":"open","type":"contains","confidence":1}],
 "focus":{"node":"open","source":"inferred","confidence":0.74}}
]]></graph_example>
```

- Track containment, neighbor proximity, shared axes, reading sequence, label-field dependencies, repetition and responsive variation. Start with configurable 2 CSS px alignment tolerance. Distinguish optical adjustments from mistakes.
- Compare only siblings and spatial neighbors. Sample repeated rows and retain their total count. Reject graphs with dangling edges or containment cycles.
- Minimum test: recoloring preserves structural similarity. Replacing a grid with a chronological schedule changes the signature. Color changes alone never qualify as a distinct concept.

[English index](README.md) · [Originale italiano](../14-grafo-del-design.md)
