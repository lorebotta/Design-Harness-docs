# Checking only one part of a static site

[Italiano](../scope-redesign.md)

Give the parent folder and the one subfolder to test:

```sh
design-harness verify --project "/home/user/Studio" --scope /catalogue --flow path.json --json
design-harness report --project "/home/user/Studio" --scope /catalogue --run ID --redact
```

A `catalogue/index.html` is needed. `--scope` is a folder, not a file, an address or a virtual page of a framework. Always use the same pair of `--project` and `--scope` to consult that check.

- Only the files of the subfolder that the page refers to, or that `--assets-manifest` declares, are read. Symbolic links, paths that leave the folder and private files are refused.
- The private copy keeps the original addresses: `/catalogue/` stays `/catalogue/`. A link outside the subfolder is blocked and leaves the result **OPEN**.
- The page's scripts run only in the isolated browser. No build, server or project command is started.
- `path.json` uses the original addresses, for example `"route": "/catalogue/"` and `{"action":"expectURL","value":"/catalogue/detail/"}`.

Repeatable check, without AI: `node tests/acceptance/scoped-static.mjs`, with `DESIGN_HARNESS_BIN` and `DESIGN_HARNESS_CHROMIUM`.

## Writing into the project

The beta delivers the new site in a separate folder and **does not modify existing projects**. `apply`, `restore` and `recover` remain to finish or undo changes prepared with earlier versions, on Linux only. The coordinator stops if a file has changed in the meantime.
