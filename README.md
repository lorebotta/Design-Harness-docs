![Design Harness](assets/overview.svg)

# Design Harness

**Ask your own AI for a new design of your site. Get a real one.**

You write "redesign my site" and paste the address. Design Harness looks at the page, works out three different directions as real pages, recommends one and tells you why. You pick, refuse, or let it choose. Then it builds the site, checks it in a real browser and leaves it in a folder.

It runs on your computer and uses the AI you already have: Codex with a ChatGPT plan, Claude Code, or a local model through Ollama. It never publishes anything and never touches your current site.

**In italiano:** [guida completa](docs/using-beta.md) · [stato della beta](docs/STATO.md)

> Development source. No release is published yet. See [what has been proven and what has not](docs/STATO.md).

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

Five real sites were redesigned on 22 December 2026 with the same request; here are four. No picture is published here: the photos and logos belong to those businesses.

| Before | After |
|---|---|
| **Mountain hut.** Name over a photo; the news that it is closed for winter sat in a block below | "The hut is closed." set large beside an illustration of the actual building in the snow, and six small yellow beds for the six places left open |
| **Bell foundry.** Name and photo cropped in an arch | The family portrait uncropped, with a bell mould taller than the men; services as a list of verbs: restore, cast, engrave, replace |
| **Paper museum.** Full-screen photo with a menu over it, no headline | A printed poster: giant black letters split by a photo of the machine. **Delivered with a defect:** some links had a hidden name different from the visible one, and the correction did not fix it at first; it does now |
| **Sushi takeaway.** Order portal | Orange and black page around the restaurant's fish. The weakest: the only photo is small and it shows |

After the blind vote the owner's judgement was that the design was not good enough yet. The method was changed the same day and two of the sites were redone. One was liked a lot; the other was refused because it no longer looked like that business, which is why the harness now starts from the brand: [measures, failures and method](docs/prova-qualita.md) (Italian). The table describes the first round.

## Use it

Open the window with `design-harness desktop`, or install the skill for your assistant with `design-harness init --agent both` and ask "redesign my site". From a terminal:

```sh
design-harness site --url https://example.com --text "Redesign my site" --provider codex --confirm
design-harness site --work ID --choose best --confirm
```

`--confirm` is your consent: the public content of the page is sent to your AI. A finished site takes up to 11 requests, or 12 if the harness chooses for you; the three sites finished with this method used 336,000 to 367,000 tokens of the plan and 15 to 17 minutes, a third more than before or slightly above. No extra credits are ever switched on.

You receive the site ready to upload, `DESIGN.md` with the decisions, the design tokens and a report of what was checked.

## Limits of this beta

- It delivers one static page. Carts, logins, forms and back ends stay on your current site and the links lead there.
- Tried on Windows 11, also as a [folder to unzip](packaging/LEGGIMI-WINDOWS.md) without installing Node or Rust. Linux needs another run after the latest changes. macOS is not supported.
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
| `prompts/` | What the AI is asked at each step |
| `knowledge/` | References, typefaces and methods, with sources |
| `skills/` | The guide for Codex and Claude Code |

Original specification: [English](docs/en/README.md) · [Italiano](docs/README.md). Data and safety: [SECURITY.md](SECURITY.md).

## Rights

The original code has no open-source licence yet: see [LICENSE-CODE](LICENSE-CODE). Typefaces, libraries and reference images keep their own: [notices](apps/desktop/THIRD_PARTY_NOTICES.md), [library sources](knowledge/PROVENIENZA.md).
