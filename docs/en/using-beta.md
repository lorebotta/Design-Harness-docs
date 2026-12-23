# Guide: from your site to a new design

[Italiano](../using-beta.md)

Design Harness looks at the site you have, prepares three proposals as real pages, recommends one and delivers the finished site in a folder. It uses the AI you already have. It publishes nothing and does not touch the original site.

## Before you start

- **An AI**, one of your choice. **Codex** with a ChatGPT plan, **Claude Code** with your own sign-in, or **Ollama** with a local model that reads images. The sign-in stays in the official program: the window says whether you are signed in and, if needed, opens it with **Sign in**. The harness never asks for passwords or keys.
- **Chrome or Edge** to open the window.
- `design-harness doctor` says in plain words whether something is missing. `design-harness setup browser --download` downloads the checking browser, only if you ask for it.

## Language

The window, the messages and the delivered documents are in Italian or English. The program follows the language of your computer; the button at the top of the window changes it and the choice stays, also for the terminal. `DESIGN_HARNESS_LANG=it` or `en` wins over both. The texts of the page being designed keep the language of your site.

## From the window

1. **Describe.** Enter the address of the site and what you want. For a site that does not exist yet the description is enough.
2. **Choose model and effort.** The list is asked of your AI's program every time and shows every level each model has. If a model that has just come out is missing, press **Update the program** and then **Check again**. Above “High” the work may take up to four times longer: the times and usage given below do not apply.
3. **Confirm.** The app says which AI it will use, what it sends and the maximum number of requests. Nothing starts without your confirmation.
4. **Look.** The gallery shows today's site beside the proposals, on computer and phone, with the recommended one and the reason.
5. **Choose** a proposal, press **Choose for me**, or refuse them all and say why. The reason guides the next series.
6. **Try** the finished site in the preview, ask for a change in words, then **export**.

You can close the window while it works and stop it whenever you like. Earlier versions stay and can be restored.

**Delete** removes the open work from the computer for good, with its proposals, photos, messages and tastes. It first shows which one it is and asks you to confirm. Folders already exported stay.

## From Codex, Claude Code or a terminal

`design-harness init --agent both` installs the guide for the two assistants. Then just ask “redesign my site” and give the address. The same path from a terminal:

```sh
design-harness site --url https://example.com --text "Redesign my site" --provider codex --confirm --json
design-harness site --work ID --choose best --confirm --json
design-harness site --work ID --text "Make the title bigger" --confirm --json
design-harness site --work ID --reject "Too cold" --confirm --json
```

`--confirm` is your consent: the public content of the site is sent to your AI. `--model` and `--effort` choose the model and the effort, with the names your AI's program uses; later steps keep them.

## What you receive

| File | Content |
|---|---|
| `site/` | The site ready to upload: page, photos, logo and typefaces with their licences |
| `DESIGN.md` | The idea, the decisions and the reasons for the choice |
| `design.tokens.json` | Colours, typefaces and sizes |
| `REPORT.md` | What was checked, what did not pass and what is left to verify |

With the program in Italian the folder is called `sito/` and the report `RAPPORTO.md`.

## How much it uses

At most 8 requests for the proposals, one more if you want the harness to choose, and 3 to build the site. In the [three trials with this method](quality-trial.md) a complete site used from 336,000 to 367,000 tokens, in 15 to 17 minutes. A change asked for later uses about 35,000. The app reads your plan's quota before starting and stops when it runs out. It never switches on credits or payments.

## Checks and limits

- The page is opened in a real browser at six widths, from 320 to 1920 pixels. Links, images, errors, cut text, keyboard and automatic accessibility are checked.
- A passed check says that the page works. **Whether it is beautiful is up to you.**
- The beta delivers one static page. Carts, private areas, forms that send data and back ends stay on the current site: the links lead there.
- Photos and texts come from the site you name. Use only sites and material you have rights to.
- The new site arrives in a separate folder. The harness does not write into existing projects.
- The method was tried on Italian sites, with explanations in Italian. The same steps run in English, but no real site has been finished that way yet.

## Checking a static site you already have

```sh
design-harness verify --project folder --flow path.json --json
design-harness status --run ID --json
design-harness report --run ID --redact --json
```

`path.json` lists the actions to try. [Five complete examples](acceptance-results.md). The results are `PASS`, `FAIL` and `OPEN`: the last one means missing evidence, not approval. For a single subfolder see [how to limit the check](scope-redesign.md).
