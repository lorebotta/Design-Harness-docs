# Che cosa riprendere dalle skill esistenti

Lettura mirata di file sorgente e documentazione pubblica del 15 dicembre 2026. Hash e percorsi in 32. Le righe descrivono lo snapshot consultato. Non è stato eseguito un audit completo di repository, build, dipendenze e asset, né una gara fra prodotti.

## Taste Skill 2.5.1

- [SKILL.md](https://github.com/Leonxlnx/taste-skill/blob/main/skills/taste-skill/SKILL.md), righe 30–57 e 158–281. Classifica il progetto, mantiene una cronologia, combina layout, palette e momenti e richiede controlli su copy, layout e rendering. La regola di una sezione per schermo, con eccezioni, descrive una scelta stilistica. Non trasferirla a una tabella operativa.
- [gate.mjs](https://github.com/Leonxlnx/taste-skill/blob/main/skills/taste-skill/scripts/gate.mjs), funzioni `staticChecks`, `copyChecks`, `applyWaivers` e gestione finale dei round. Riutilizzare l’idea di stato persistente, verifiche rapide distinte dalla chiusura e difetti aperti dopo il limite. Rendere esplicita la differenza tra poter terminare e ottenere PASS.
- La vecchia V2 citata nella chat regolava varietà, densità e movimento. Non presumere che sia la stessa versione installata sul PC.

## UI/UX Pro Max

- [core.py](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/src/ui-ux-pro-max/scripts/core.py), 436–510 normalizzazione e BM25, 523–653 snapshot e ricerca, 782–850 interrogazioni per dominio, 942–1077 RTL e recupero. Integrare sinonimi, copertura e diagnostica nel motore 13. Non confondere coincidenza lessicale e appropriatezza visiva.
- [design_system.py](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/src/ui-ux-pro-max/scripts/design_system.py), 600–738 ricerca su più domini, regole e selezione. [Istruzioni](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/.claude/skills/ui-ux-pro-max/SKILL.md), 75–139, persistenza, anteprima ed esportazione dei token. Conservare impostazioni di progetto e deroghe locali.
- Evitare la scorciatoia «settore uguale stile». Un’app per gestire vendite e una vetrina promozionale appartengono allo stesso settore, ma hanno compiti diversi.

Le due licenze principali consultate sono MIT. Per riusare codice fissare il commit e ricontrollare il singolo file. Preferire implementazione originale per i meccanismi generali.
