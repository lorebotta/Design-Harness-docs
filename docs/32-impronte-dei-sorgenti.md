# Registro dei file GitHub consultati

Il connettore ha restituito questi identificativi dei blob per i file sul ramo predefinito. Ogni hash identifica il contenuto di un file, non il commit dell’intera repository. Le consultazioni di documentazione e sorgenti hanno profondità diversa. I riferimenti principali sono discussi in 27 e 28.

```xml
<github_blobs date="2026-12-15"><![CDATA[
ID SHA Git del blob                          repository e percorso
01 7dc7a9fed097364515581a28ec45ef955620eede Leonxlnx/taste-skill  skills/taste-skill/SKILL.md
02 c5b13d0cd7fbd7c616aeaa0325656a524d0b93cd Leonxlnx/taste-skill  skills/taste-skill/scripts/gate.mjs
03 7b6df51823c7292284c3eef513edaa4541487676 nextlevelbuilder/ui-ux-pro-max-skill  src/ui-ux-pro-max/scripts/core.py
04 a994a92a175e87c35fe395f541a9ffba20cd8977 nextlevelbuilder/ui-ux-pro-max-skill  src/ui-ux-pro-max/scripts/design_system.py
05 5345c6f08256e0d7ac5a107d4261cc69219f3d6d nextlevelbuilder/ui-ux-pro-max-skill  .claude/skills/ui-ux-pro-max/SKILL.md
06 2a645153c17a1eae0be6ad915ec99fa547e7f048 pbakaus/impeccable  README.md
07 ef27a00774cf77a3e1a3a872c057434dfe2c539e pbakaus/impeccable  .agents/skills/impeccable/SKILL.md
08 a5333457c414d20d625f307df945842c0952ecc3 anthropics/skills  skills/frontend-design/SKILL.md
09 2568bb6f51284bc3feeea6a3098d31f6743ec623 Nutlope/hallmark  README.md
10 dfbbd72936a85c029e9811ada0330a4580bb07d6 emilkowalski/skills  README.md
11 6e67f6e080d104973fe89a7903464c74d980edca vercel-labs/agent-skills  skills/web-design-guidelines/SKILL.md
12 33f433cdd0d5dac6ab7bed5df1c99373d07659fd ibelick/ui-skills  README.md
13 95ff2de416966107e224272a179deb689a60b51e google-labs-code/stitch-skills  README.md
14 89f1e881bfa891ceab9c210fa61580cfcbfed288 JaimeJunr/claude-code-frontend-skills  README.md
15 72dd934720319226fc9cbda56d3c9b8b30223609 google-labs-code/design.md  README.md
16 a9274711b317ebcc3067f55582787680532f49dd vercel-labs/agent-browser  README.md
17 01735bfc28b1a8ab1d6dba2a48f77b82b0c951db openai/codex  sdk/typescript/README.md
18 48a2f6640b81ff8eca9ce7f6a96337692713ef5b Leonxlnx/taste-skill  LICENSE
19 1e71cbf26660f31903807d099fe902c098fc7e4c nextlevelbuilder/ui-ux-pro-max-skill  LICENSE
20 bb3f6d23b1f8025514a62a12b51b47d73e3c9aa9 pbakaus/impeccable  LICENSE
21 f4bfc53d8d773d3b10d95c2d58a5773dd4e2f3aa Nutlope/hallmark  LICENSE
22 f433b1a53f5b830a205fd2df78e2b34974656c7b anthropics/skills  skills/frontend-design/LICENSE.txt
]]></github_blobs>
```

Per verificare un’origine prima del riuso, fissare una revisione del repository, confrontare il blob del percorso con `git rev-parse HEAD:percorso`, controllare licenza e dipendenze in quella revisione. Se è cambiato, riesaminare la parte interessata. Non occorre clonare tutti i concorrenti per avviare lo sviluppo.

Le stelle e le dimensioni riportate durante le prime discussioni erano istantanee variabili. Non sono criteri di scelta né dati di efficacia. Non sono stati redistribuiti i sorgenti dei concorrenti.
