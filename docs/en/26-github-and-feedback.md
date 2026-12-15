# Beta preparation and voluntary feedback

## What users should receive

- README with a clear promise, before/after demo using the same brief, requirements, platform matrix, costs and limits. Give Codex and Claude Code separate walkthroughs. Explain `doctor` and project restoration.
- Publish successful examples and at least one documented problem case. Distinguish curated demos from systematic testing. Never claim superiority over all skills based on selected screenshots.
- Prepare CONTRIBUTING, SECURITY, CHANGELOG, data policy, uninstall guide, issue templates, Discussions, opt-in gallery, release notes, checksums, SBOM and CI. Use a SemVer prerelease such as `0.1.0-beta.1`. V1 defines functional scope.
- Consider [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) for original code. Check ownership and compatibility of every derived file. Retain applicable licenses and attribution in `THIRD_PARTY_NOTICES.md`. Check data, fonts, photos and logos separately. Code licensing never automatically covers outside assets.
- Prepare materials locally. GitHub publication, npm publication and submitting reports are separate actions requiring explicit instructions.

## Feedback loop

```xml
<issue_template><![CDATA[
Type: installation | functional defect | generic design | regression | cost
Version, system, provider and profile:
What were you trying to accomplish?
Where did you get stuck? Specify the screen or step.
Compared with your previous method: better / same / worse / unsure
What would you keep and what would you change?
Minimal reproduction without personal data:
Permission to include this reproduction in tests: no unless explicitly granted
]]></issue_template>
```

- `report --redact` generates only a local file with allowed fields, preview and warning about anonymization limits. By default exclude code, URLs, screenshots, prompts, credentials, private data and paths.
- Group issues by stage and severity. Reproduce the defect, convert it into a fixture with permission, fix it and publish verification. Prioritize data loss, unexpected spending, blockers and recurring quality problems in that order. Voluntary feedback helps improvement but carries selection bias.

[English index](README.md) · [Originale italiano](../26-github-e-feedback.md)
