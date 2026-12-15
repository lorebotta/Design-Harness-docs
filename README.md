![Design Harness · Beta specifications for Codex and Claude Code. Brief, compare, verify.](assets/overview.svg)

[**English · 38 documents**](docs/en/README.md) · [**Italiano · 38 documenti**](docs/README.md)

# What is Design Harness?

Design Harness is a proposed tool for people who know **what their app should do** but need help deciding **how it should look and work**.

You describe a task in everyday language. Design Harness would guide Codex or Claude Code through several layouts, then test the best candidate in a browser.

> **Project status**  
> This repository contains the design and technical specifications for the beta. The software is still to be built. You can read everything on GitHub without downloading a ZIP or running any commands.

**In italiano** · Descrivi cosa vuoi fare con la tua app. Design Harness è pensato per confrontare più soluzioni grafiche e verificare nel browser se riesci a completare l’attività. Qui trovi le specifiche del progetto. Per iniziare, leggi [l’esempio del fotografo](docs/35-esempio-completo.md) o apri [l’indice italiano](docs/README.md).

## One request, three possible designs

> “I’m a photographer. I need to find my next shoot and open the client’s address on my phone.”

Imagine two clients with the same name, one booked for 2 pm and the other for 5 pm. Which layout would help you get to the right address?

| Layout | What you see first | What to check |
| --- | --- | --- |
| **Next appointment** | The next shoot fills the top of the screen. | Can you find the address without scrolling? |
| **Daily schedule** | A list of shoots ordered by time. | Can you tell the two clients apart and open the right booking? |
| **Photo gallery** | A grid of client photos. | Can you still identify the right shoot if the photos fail to load? |

A layout that opens the wrong address fails, however good it looks. If the tests and risks are equal, the simpler layout wins. This is a hypothetical example. [Read the full walkthrough](docs/en/35-worked-example.md).

## How would it work?

1. **Define success.** Turn the request into a test, such as “Open the 2 pm booking and confirm the address.”
2. **Find useful examples.** A train departure board might suggest a clear way to show time and location together.
3. **Compare layouts.** Show each version with the same appointments. A reviewer sees the task and the screens without knowing who made them.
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

## Where to go next

| I want to… | English | Italiano |
| --- | --- | --- |
| Understand the goal | [Project goals](docs/en/01-goals-and-priorities.md) | [Obiettivi](docs/01-obiettivo-e-priorita.md) |
| See how a design is chosen | [Comparing layouts](docs/en/16-concepts-and-arena.md) | [Confronto tra proposte](docs/16-concept-e-arena.md) |
| Explore the technical design | [Architecture](docs/en/03-architecture.md) | [Architettura](docs/03-architettura.md) |
| See what needs to be built | [Development plan](docs/en/24-development-plan.md) | [Piano di sviluppo](docs/24-piano-di-sviluppo.md) |
| Browse all 38 documents | [English index](docs/en/README.md) | [Indice italiano](docs/README.md) |
