# Contributing to this local candidate
Start with the Italian or [English](docs/en/README.md) specification, the [state of the beta](docs/en/status.md) and the acceptance procedures. You can write issues and pull requests in English or Italian. Keep changes scoped to an observable user task. Use fictional input for tests. An expected page must not be used by a generator as its answer. Compare a patch with the previous behavior and separate fixtures, browser results and live provider tests. Do not relicense examples from third parties or add assets without documented rights. Include a narrow regression, source attribution and a reproducible check. A PR does not authorize distribution, consumption of paid services or changes to a user's project.

## Two languages

Everything a person reads exists in Italian and English, side by side, and both change in the same patch:

| Where | How |
|---|---|
| Engine and terminal | `tr("italiano", "english")` from `design-harness-core` |
| Window | `t('italiano','english')` in `apps/desktop/public` |
| Guides | `docs/` and `docs/en/`, or a `.en.md` file beside the Italian one |
| Notes on the reference sites | `study` and `study_en` in `knowledge/references/live.json` |
| Instructions for the AI | `prompts/` is the text in use; `docs/en/prompts/` is a copy to read |

If you know only one of the two, write that one and say so in the pull request. `DESIGN_HARNESS_LANG=en` or `it` starts the program in a given language.
