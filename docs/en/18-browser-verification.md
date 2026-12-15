# Browser lab

Run Playwright directly in the worker. MCP can assist manual exploration. Automated verdicts require reproducible evidence linked to a specific snapshot.

## Sequence

- Prepare a preview on an assigned port with health check and timeout. Launch only trusted project scripts. Isolate test data, clear storage and fix clock, time zone, theme, language, DPR and seed. Avoid personal profiles and data.
- Wait for app readiness, loaded fonts and decoded critical images. Go beyond `networkidle`. Save network and console errors and failed requests. Flag font fallbacks.
- Freeze animations, cursor and documented variable content for comparisons. Restore them for interaction tests and test reduced motion too. Never mask elements under review.
- Save the initial viewport, full page, readable section crops and interactive states. Attach essential DOM, computed styles, screenshots and accessibility snapshots. Include frames or traces for meaningful transitions.

```xml
<viewport_plan><![CDATA[
quick comparison   390×844, 1440×900
final check        320×720, 390×844, 768×1024, 1024×768, 1440×900, 1920×1080
extra              critical breakpoints ±1 px, zoom, long content
beta engine        Chromium pinned to the Playwright version
extensions         Firefox and WebKit where declared, separate real-device tests
]]></viewport_plan>
```

- Complete the primary action by keyboard and pointer. Test focus and its return to controls, modals, errors, loading, empty data, back and actual navigation. Submit only to local fixtures. Never trigger purchases, communications or real actions.
- Run axe-core, detect overflow and blocking overlaps, and inspect contrast and legibility. Distinguish intentional horizontal table scrolling from page-wide scrolling. Automation cannot certify WCAG compliance.
- Compare screenshots only across compatible environments. Bind baselines to system, browser, fonts and version. Never update reference images just to pass. Optionally use Lighthouse for performance regressions under identical conditions.

[English index](README.md) · [Originale italiano](../18-verifica-browser.md)
