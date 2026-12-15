# Simple, upgradable and reversible installation

Use an npm package with a minimal launcher that locates the Rust binary and starts the compiled worker only when needed. Ordinary beta users need no Rust compiler. Check package name availability and ownership before publishing.

## Distribution pipeline

- Prepare a main package and optional platform packages pinned to the same version. Ship Windows x64, Linux x64 glibc and macOS arm64 and x64 binaries. Add targets only after native testing. State the minimum tested OS. If the package manager skipped optional dependencies, diagnose the issue and offer a verified archive.
- Ship the JS worker compiled from TypeScript, schema, skill and catalog matching the binary. Pin browsers to Playwright. Explicitly set up Chromium in the user cache. Avoid hidden postinstall downloads and automatic privilege elevation.
- `doctor` checks platform, Node LTS, binary, IPC schema, browser, FTS5, permissions, storage and agent CLIs. Report reduced capabilities with concrete remedies. Avoid metered calls by default.
- `init --agent codex|claude|both` installs the project skill in `.agents/skills/design-harness/` or `.claude/skills/design-harness/`. Prefer managed checksummed copies where links are unreliable. Preserve user files and make init idempotent. No implicit global installs.
- Include name and description frontmatter, role descriptions, main command, stopping conditions and links in `SKILL.md`. Load details on demand. Block recursion with run IDs, depth limits and clean sessions.
- Update explicitly only. Compare checksums, back up and migrate before startup. Uninstall only unchanged managed files. Preserve user work.
- CI must install the local package in a fresh directory, test spaces and Unicode in paths, missing browsers, actual startup, interruption and removal. Publish tested targets only.

```xml
<installation_preview><![CDATA[
# Future example. Angle brackets indicate placeholders.
npx <package>@<version> doctor
npx <package>@<version> init --agent both
npx <package>@<version> setup browser
]]></installation_preview>
```

[English index](README.md) · [Originale italiano](../22-installazione-e-distribuzione.md)
