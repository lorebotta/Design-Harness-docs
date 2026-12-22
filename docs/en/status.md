# State of the beta

[Italiano](../STATO.md)

**22 December 2026 · Development version, no release published.** Every row separates what was tried from what is missing.

| Requirement | Evidence | Result |
|---|---|---|
| From the address to the finished site with your own AI | Five real sites, three redone with the current method, completed on Windows with Codex and a ChatGPT plan | Works. One in five came out with an accessibility defect, later corrected with one request |
| Better design than the same AI used alone | [Five blind comparisons, then the method changed and sites were redone](quality-trial.md) | **Not proven.** The user voted and judged the quality insufficient. With the new method they like the foundry a lot; the Pilates studio was refused because it did not respect the brand, then redone and accepted without enthusiasm |
| Claude Code | Protocol tried with a simulated client | The first real request is missing |
| Ollama | Protocol tried with recorded answers | A trial with a model that reads images is missing |
| Reading the site to redesign | Texts, photos, logo and screens collected on their own from five sites | Works on public pages. Respects `robots.txt` |
| Proposals that differ from each other | Automatic comparison of structure and look before the critique | Works |
| Whole path without spending tokens | Test with recorded answers, from address to exported folder | Passed on Windows and Linux |
| Five user journeys T1–T5 | [Tests in the real browser](acceptance-results.md) | Passed on Windows |
| Window | One real site from address to folder with the buttons only; seen at 1440, 390 and 320 pixels | Works. A trial with assistive technology is missing |
| Italian and English | Window, messages, delivered documents and guides in both; the switch is tested in a real browser | Works. No real site finished in English yet: the method was tried only in Italian |
| Windows package | Built, extracted and started on Windows 11 with neither Rust nor Node on the path; installation, upgrade and removal | Works. Not signed |
| Linux | Every automatic check on GitHub, from the code to the installed kit, on 22 December 2026; no real site made by a person | Checks passed |
| Old projects | Copies of two real archives opened with choices and refusals intact | Works |
| Direct editing of an existing project | None in this version | Not available. The new site arrives in a separate folder |
| macOS | None | Not supported |

[Documents 00–40](README.md) remain the original specification. Where a later decision says otherwise, the more recent one holds.

## Decisions changed from the specification

- Proposals are real pages photographed by the browser, not boards drawn in layers.
- The person can choose, refuse everything or leave the choice to the harness.
- One generation path only. The one of the first version and the CPU trials were removed and remain in the Git history.
- Tauri and new platforms are postponed.
