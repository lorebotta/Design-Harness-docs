# Freezing and implementing the selected direction

Before final coding, settle composition, paths, grid, responsive structure, tokens, assets, copy, states, trade-offs and closed decisions. Measure fidelity to approved mockups. For inspirational references, assess relevance to the product.

## Frontend handoff

- Derive semantic components and states. Separate structure, content and style. Keep existing frameworks, router, dependencies and design system. Avoid stack migrations for visual effects.
- In an empty project use semantic HTML, CSS and minimal JavaScript for simple sites. For stateful apps with structured data choose a maintainable stack, explain it and reuse available components.
- Adopt [Design Tokens 2025.10](https://www.designtokens.org/tr/2025.10/format/) for structured data. Connect the human-readable `DESIGN.md` guide to the [Google format](https://github.com/google-labs-code/design.md) through a versioned adapter. Preserve unknown local fields.
- Check aliases, cycles and types. Derive CSS or theme exports from one source of values. Document local page or component exceptions without changing every token.

```xml
<design_tokens><![CDATA[
{"space":{"row":{"$type":"dimension","$value":{"value":12,"unit":"px"}}},
 "color":{"ink":{"$type":"color","$value":{"colorSpace":"srgb",
 "components":[0.09,0.12,0.16],"alpha":1}}}}
]]></design_tokens>
```

- Design applicable empty, loading, error, success, disabled, focus, hover, keyboard and touch states. Use realistic data and a long variant. Every action must have an observable effect or be explicitly out of scope.
- Avoid single-image pages, rasterized text, rigid coordinates mimicking a mockup, elements hidden just for captures and inert buttons.
- After rendering compare reading order, occupied space, copy, image crops and focus. Justified responsive changes can better preserve intent even when geometry changes.

[English index](README.md) · [Originale italiano](../17-implementazione-e-token.md)
