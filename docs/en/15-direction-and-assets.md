# Visual direction, typography and assets

Write a testable one-sentence thesis per concept. For example, “Photographers should see the time, location and next action before any monthly metrics.” Derive composition, content, rhythm, typography, photography and interaction from it.

## Putting the direction into practice

- Start a landing page with a mockup, campaign or visual HTML prototype. Test actual product aspect ratios in e-commerce. Start dense dashboards and apps with an interactive screen and credible data. For publishing, use a real article. Preserve the redesign baseline.
- Choose fonts for legibility, glyph coverage, tabular figures where useful, available weights and licensing. Test fallbacks, wrapping, zoom and line length. Set grid and spacing scale around content.
- Ask what removing each prominent element would cost. Cards can define manageable objects and badges can show status. Remove elements that repeat titles or needlessly interrupt scanning.
- Investigate gratuitous gradients, spheres, decorative icons, generic heroes, random bento grids, single italicized words in headings, numbered eyebrows, fake dashboards, textures and continuous animation. Avoid blanket bans on Inter, serifs, symmetry or palettes.
- Use motion to communicate state changes, origin and continuity. Check focus, interruption, repeated use and `prefers-reduced-motion`. Transitions must never delay everyday actions.

## Asset manifest

```xml
<asset_example><![CDATA[
{"id":"photo-03","origin":"fixture:owned-contact-sheet","rights":"owned",
 "purpose":"identify the shoot","ratio":"3:2","focal":[0.42,0.3],
 "mobile":"crop","alt":"Portrait on the pier","fallback":"shoot name and date"}
]]></asset_example>
```

- For production add hashes, required credits, rights evidence, formats, dimensions and responsive variants. Use empty alt text for decorative images. Avoid implicit downloads or paid services.
- Figma, Stitch, image generators and local models are optional extensions. Otherwise use HTML/CSS and legally usable assets. If an essential photo is missing, rethink the composition or report OPEN. Never fabricate product evidence.

[English index](README.md) · [Originale italiano](../15-direzione-e-asset.md)
