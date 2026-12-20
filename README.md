![Design Harness · Beta specifications for Codex and Claude Code. Brief, compare, verify.](assets/overview.svg)

[**English · 42 documents**](docs/en/README.md) · [**Italiano · 42 documenti**](docs/README.md)

# What is Design Harness?

Windows developers can run the [GPT-6.2 Sol high trial](docs/studio.md#prova-con-gpt-62-sol-high-e-piano-chatgpt) on synthetic fixtures with the official Codex client. It is an opt-in test, separate from normal project sessions.

Design Harness is a local desktop and command-line tool for people who know **what their app should do** but need help deciding **how it should look and work**.

**Working branch based on [PR #1](https://github.com/lorebotta/Design-Harness-docs/pull/1).** The default workflow opens a visual study. Optional public research can find a business's own photographs and logo. The local studio can run a bounded [experimental CPU workflow](workers/local/README.md) or prepare an assisted handoff. Confirm one finalist before implementation. Favorites and rejected proposals never trigger a build. External agent launches remain disabled on Windows.

**In italiano** · Parti dal [percorso attivo e dai comandi per Windows](docs/studio.md). La [biblioteca iniziale](knowledge/studies/README.md) include dieci riferimenti visivi con provenienza e limiti. I [criteri facoltativi](knowledge/methods.md) orientano le decisioni. Per le tavole usa il [compositore](workers/boards/README.md). Il flusso di verifica lavora su copie private.

> This is development source. The desktop shell is a Chromium window backed by a Node bridge and the Rust engine. Native Tauri delivery, live provider automation and professional assessment are still open. See [the desktop guide](apps/desktop/README.md) and [security notes](SECURITY.md).

The [development handoff](HANDOFF.md) records the current scope, test results and outstanding checks.

## Original PR examples and documentation

The remainder describes the earlier beta and its comparison material. The old generation workflow requires an explicit `--pr1` or `pr1.message` in a separate session. Its historical walkthroughs, installers and command examples do not describe the new default path.

### One request, three possible designs

> “I’m a photographer. I need to find my next shoot and open the client’s address on my phone.”

Imagine two clients with the same name, one booked for 2 pm and the other for 5 pm. Which layout would help you get to the right address?

| Layout | What you see first | What to check |
| --- | --- | --- |
| **Next appointment** | The next shoot fills the top of the screen. | Can you find the address without scrolling? |
| **Daily schedule** | A list of shoots ordered by time. | Can you tell the two clients apart and open the right booking? |
| **Photo gallery** | A grid of client photos. | Can you still identify the right shoot if the photos fail to load? |

A layout that opens the wrong address fails, however good it looks. If the tests and risks are equal, the simpler layout wins. This is a hypothetical example. [Read the full walkthrough](docs/en/35-worked-example.md).

## A real example from the library

In this separate [mobile exercise](knowledge/fixtures/photo-agenda/README.md), two clients named M. Rossi have appointments at 09:30 and 12:15. Look for the first address on each screen.

| Before · Statistics first | After · Next shoot first |
| --- | --- |
| <img src="knowledge/fixtures/photo-agenda/bad-390.png" width="230" alt="Three summary cards push the next booking to the bottom of the first screen"> | <img src="knowledge/fixtures/photo-agenda/good-390.png" width="230" alt="The 09:30 appointment and its address appear first, above the second Rossi booking"> |

In the original library example, at 390 CSS pixels wide the first booking starts **184 px** from the top instead of **752 px**. That is a measured change in placement. The links are illustrative; the [T2 acceptance procedure](docs/acceptance-results.md) exercises the actual address-selection flow on a separate fixture.

[Browse all 18 comparisons](knowledge/GALLERY.md) · [Library guide](knowledge/README.en.md) · [Guida italiana](knowledge/README.md)

The six collections include 54 annotated external sources and 36 local HTML examples with 72 screenshots and 72 DOM graphs. Only the original examples include images. To use the offline gallery, extract the full repository and open `knowledge/index.html`.

## How would it work?

1. **Define success.** Turn the request into a test, such as “Open the 2 pm booking and confirm the address.”
2. **Find useful examples.** Research real products and related tasks. A departure board might suggest how to show time and location together.
3. **Compare layouts.** Show each version with the same appointments. An independent reviewer compares anonymous versions, then checks the finalist against an authorized reference when available.
4. **Build and test.** Turn the selected layout into an editable interface. Try the booking flow on phone and desktop screen sizes, including keyboard navigation.
5. **Keep the best working version.** If a change breaks the flow, restore the previous version and check it again.

You would get an editable interface, screenshots and a report. Here’s how to read three common outcomes.

- **PASS** · The required checks passed on the final version.
- **FAIL** · A serious problem remains, such as opening the wrong address.
- **OPEN** · A check still needs evidence, for example because the browser was unavailable.

## How the parts fit together

![The local command sends the request to a Rust coordinator. It works with Codex or Claude Code, a browser worker and local storage.](assets/architecture.svg)

The **coordinator** runs on your computer. It keeps track of the steps, limits time and spending, and decides whether the evidence is enough to accept a version.

| Part | Job in the photographer example |
| --- | --- |
| **Command line (CLI)** | Lets you or your coding assistant start the task and set limits from the command line. |
| **Codex or Claude Code** | Proposes layouts and writes the interface. A separate review session compares the options. Either assistant can be used on its own. |
| **Browser worker** | Uses TypeScript and Playwright to open the booking, check the address and capture what appeared on screen. |
| **Local storage** | Keeps the history in SQLite and saves screenshots and versions as files, so the coordinator can recover earlier work. |

## Rights and distribution

This draft does not grant an open-source license for the original implementation. The maintainer has not yet chosen one. See [the rights notice](LICENSE-CODE), [third-party notices](apps/desktop/THIRD_PARTY_NOTICES.md) and [library provenance](knowledge/PROVENIENZA.md). No release binaries are included.

## Where to go next

| I want to… | English | Italiano |
| --- | --- | --- |
| Understand the goal | [Project goals](docs/en/01-goals-and-priorities.md) | [Obiettivi](docs/01-obiettivo-e-priorita.md) |
| See how a design is chosen | [Comparing layouts](docs/en/16-concepts-and-arena.md) | [Confronto tra proposte](docs/16-concept-e-arena.md) |
| Explore the technical design | [Architecture](docs/en/03-architecture.md) | [Architettura](docs/03-architettura.md) |
| See what needs to be built | [Development plan](docs/en/24-development-plan.md) | [Piano di sviluppo](docs/24-piano-di-sviluppo.md) |
| Check how references are used | [Visual library](docs/en/37-visual-library.md) | [Biblioteca visiva](docs/37-biblioteca-visiva.md) |
| Browse all 42 documents | [English index](docs/en/README.md) | [Indice italiano](docs/README.md) |
