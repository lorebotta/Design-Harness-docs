![Design Harness: paste your address, choose one of three designs, receive the site](assets/overview.svg)

# Design Harness

**Ask your own AI for a new design of your site. Get one that still looks like you.**

You write "redesign my site" and paste the address. Design Harness looks at the page, draws three directions as real pages, recommends one and tells you why. You pick, refuse, or let it choose. Then it builds the site, checks it in a real browser and leaves it in a folder.

It runs on your computer and uses the AI you already have: Codex with a ChatGPT plan, Claude Code, or a local model through Ollama. It never publishes anything and never touches your current site. The window, the messages and what you receive are in English or Italian: it follows your computer and one button changes it.

> **Beta source, no release published yet.** The whole path works on Windows 11 with Codex. Read [what is proven and what is not](docs/en/status.md).

<img src="assets/window.png" width="620" alt="The first window asks for the address of the site, what you want and which AI to use">

**In italiano** · Scrivi «rifammi il design del mio sito» e incolla l'indirizzo. Design Harness guarda il sito, prepara tre proposte come pagine vere che restano riconoscibili come il tuo marchio, te ne consiglia una e costruisce quella che scegli. Usa l'AI che hai già e lavora sul tuo computer. La finestra parla italiano o inglese. [Guida completa](docs/using-beta.md) · [Stato della beta](docs/STATO.md) · [Prove di qualità](docs/prova-qualita.md)

## Why not just ask the AI

A single prompt tends to give the most likely page: the same hero, the same three cards, invented numbers. The harness changes what the model works with.

1. **It sees your site.** Screens, texts, photos, logo, colours. Your facts are used, none are made up.
2. **It keeps your brand.** It first writes down the mood, the exact colours and the voice your customers know. The three proposals are three ways to dress that same brand, and one that could belong to somebody else is never the one it advises.
3. **It studies references** by good studios, picked for your kind of work from 220 sites, and photographs them on your computer.
4. **It compares.** One request writes five ideas and keeps the three that differ most in structure, type and use of photos. Each page is then photographed, put beside a reference and redrawn once. A separate request judges the results blind, next to your current site.
5. **It checks.** Six widths from phone to large screen, links, images, cut text, keyboard, automatic accessibility.
6. **It keeps the best version.** If a correction makes the page worse, the previous one stays.

Taste is not guaranteed by code. The checks prove that the page works; whether it is beautiful is your call.

## What came out

The only judge of beauty so far is one person, the owner of this project. On 22 December 2026 five real sites were redesigned with the same request, "redesign my site".

| Round | What changed | Judgement |
|---|---|---|
| **First**, five sites compared blind with the same AI used alone | The original method: a short list of references, each proposal drawn once | Not good enough yet |
| **Second**, a bell foundry and a Pilates studio | 220 references seen large and while scrolling; every proposal redrawn once by its author | Foundry: liked a lot. Studio: all three refused, they no longer looked like that business |
| **Third**, the studio again from zero | The brand is described first, the author sees the current site, an unrecognisable page cannot be advised | Accepted, without enthusiasm |

So it is **not proven** that this beats the same AI used alone. [Measures, failures and method](docs/en/quality-trial.md). No picture of those sites is published here: the photos and logos belong to those businesses.

## Use it

[Complete guide](docs/en/using-beta.md). Open the window with `design-harness desktop`, or install the skill for your assistant with `design-harness init --agent both` and ask "redesign my site". From a terminal:

```sh
design-harness site --url https://example.com --text "Redesign my site" --provider codex --confirm
design-harness site --work ID --choose best --confirm
```

`--confirm` is your consent: the public content of the page is sent to your AI. A finished site takes up to 11 requests, or 12 if the harness chooses for you; the three sites finished with the current method used 336,000 to 367,000 tokens of the plan and 15 to 17 minutes. A later change, such as "make the title bigger", takes about 35,000. No extra credits are ever switched on.

You receive the site ready to upload, `DESIGN.md` with the decisions, the design tokens and a report of what was checked.

## Limits of this beta

- It delivers one static page. Carts, logins, forms and back ends stay on your current site and the links lead there.
- The method was tried on Italian sites with Italian instructions. In English the program works the same way, but no real site has been finished in English yet.
- Claude Code and Ollama are connected but no real site has been finished with them yet.
- Only twelve typeface families: with use, two sites may end up sounding alike.
- Tried on Windows 11, also as a [folder to unzip](packaging/README-WINDOWS.md) without installing Node or Rust. On Linux the automatic checks pass, from the code to the installed kit, but nobody has used it there yet. macOS is not supported.
- Use it only on sites and material you have rights to.

## Run from source

Node 26, the Rust version in [rust-toolchain.toml](rust-toolchain.toml) and Chrome or Edge are required.

```sh
npm --prefix workers/browser ci --ignore-scripts && npm --prefix workers/browser run build
npm --prefix workers/boards ci --ignore-scripts
npm --prefix apps/desktop ci --ignore-scripts
cargo build --release --locked -p design-harness-cli
```

Set `DESIGN_HARNESS_BIN` to the program just built and `DESIGN_HARNESS_RESOURCES` to this folder, then start `node apps/desktop/launcher.mjs`.

| Part | What it does |
|---|---|
| `crates/` | The engine in Rust: work, versions, permissions, limits, AI clients |
| `workers/browser` | Opens and checks pages with Playwright |
| `workers/boards` | Prepares photos |
| `apps/desktop` | The window |
| `prompts/` | What the AI is asked at each step: the heart of the method. In Italian, with an [English reading copy](docs/en/prompts/README.md) |
| `knowledge/` | 220 sites to study in 11 themes and 54 sub-themes, typefaces and methods, with sources |
| `skills/` | The guide for Codex and Claude Code |

The numbered documents are the original specification, written before the code: [English](docs/en/README.md) · [Italiano](docs/README.md). Data and safety: [SECURITY.md](SECURITY.md). To help: [CONTRIBUTING.md](CONTRIBUTING.md).

## Rights

The original code has no open-source licence yet: see [LICENSE-CODE](LICENSE-CODE). Typefaces, libraries and reference images keep their own: [notices](apps/desktop/THIRD_PARTY_NOTICES.md), [library sources](knowledge/PROVENANCE.en.md).
