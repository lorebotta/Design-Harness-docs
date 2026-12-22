# Criteri facoltativi per la ricerca e la revisione

[English](methods.en.md)

Chi prepara una ricerca o una revisione sceglie gli identificatori da [`methods::catalog()`](../crates/design/src/methods.rs). Per esempio, con `["uiux-task", "impeccable-comparison"]` si può cercare come modificare una quantità nel carrello e poi verificare se resta possibile confrontare i subtotali. `methods::resolve` mantiene l’ordine scelto. Con `[]` non aggiunge criteri.

Ogni voce indica quando usarla, un’eccezione e una prova. La prova resta da eseguire. Le indicazioni sono formulate per questo progetto e non attribuiscono un voto estetico. I collegamenti documentano le revisioni consultate. Il modulo non installa skill, non esegue script e non apre i collegamenti.

| Identificatore | Lettura e applicazione | Licenza del repository |
|---|---|---|
| `uiux-task` | [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/1be577ad6aba2a030a6b3e6410c3d451bef5ab86/.claude/skills/ui-ux-pro-max/SKILL.md#L49-L60) · Cercare una soluzione per un esito osservabile sul dispositivo previsto. | [MIT](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/1be577ad6aba2a030a6b3e6410c3d451bef5ab86/LICENSE) |
| `taste-composition` | [Taste Skill](https://github.com/Leonxlnx/taste-skill/blob/bada7b70eb0c0f0d59ebfeac5c3022d54646b0eb/skills/taste-skill/SKILL.md#L19-L39) · Verificare come cambiano soggetto, titolo e azione sullo schermo stretto. | [MIT](https://github.com/Leonxlnx/taste-skill/blob/bada7b70eb0c0f0d59ebfeac5c3022d54646b0eb/LICENSE) |
| `impeccable-comparison` | [Impeccable](https://github.com/pbakaus/impeccable/blob/ba1ff6f68a9f5ac8b0ef3275214765a0ec41a83f/.agent/skills/impeccable/reference/critique-rubric.md#L84-L86) · Evitare che la scelta dipenda dal ricordo di una schermata precedente. | [Apache-2.0](https://github.com/pbakaus/impeccable/blob/ba1ff6f68a9f5ac8b0ef3275214765a0ec41a83f/LICENSE) |
| `apple-dickwu-platform` | [Apple Design Skill di Peilin Wu](https://github.com/dickwu/apple-design-skill/blob/eb3fb3a0dccdd957c53a48a28c258cd9163d942b/SKILL.md#L151-L174) · Limitare il giudizio alla piattaforma effettiva e alle prove disponibili. | [MIT](https://github.com/dickwu/apple-design-skill/blob/eb3fb3a0dccdd957c53a48a28c258cd9163d942b/LICENSE) con [esclusione dei testi Apple in `references/hig/`](https://github.com/dickwu/apple-design-skill/blob/eb3fb3a0dccdd957c53a48a28c258cd9163d942b/README.md#origin-and-license) |
| `apple-emilkowalski-motion` | [Apple Design di Emil Kowalski](https://github.com/emilkowalski/skills/blob/82d613b20ae1ef6e8c1951232d8f8edabf784f95/skills/apple-design/SKILL.md#L61-L70) · Verificare l’inversione del gesto e il [movimento ridotto](https://github.com/emilkowalski/skills/blob/82d613b20ae1ef6e8c1951232d8f8edabf784f95/skills/apple-design/SKILL.md#L205-L211). | [MIT](https://github.com/emilkowalski/skills/blob/82d613b20ae1ef6e8c1951232d8f8edabf784f95/LICENSE) |

Le licenze riportate riguardano le fonti indicate. Le immagini, i font e gli altri materiali di terzi richiedono una verifica separata della [provenienza](PROVENIENZA.md).
