# Ricerca applicata alla progettazione

Le fonti suggeriscono meccanismi da provare. Dataset mobile, elaborati grafici, siti HTML e app con stato non sono intercambiabili.

## Recuperare, confrontare, criticare

- [Agentic Design Review System, AAAI 2026](https://ojs.aaai.org/index.php/AAAI/article/download/37180/41142). GRAD sceglie esempi per struttura, SDD descrive esplicitamente elementi e gerarchie. [Adobe](https://research.adobe.com/news/agentic-design-review-system-teaching-ai-to-review-graphic-designs-the-way-experts-do/) riporta +12,4 punti percentuali su Afixa rispetto a GPT-4o e correlazione 0,834 su GDE. Adattamento proposto in 14. Non promettere lo stesso guadagno sul web.
- [UICrit, UIST 2024](https://doi.org/10.1145/3654777.3676381) e [dati](https://github.com/google-research-datasets/uicrit). Studio originario con 3.059 critiche su 983 interfacce mobili. Gli autori riportano un miglioramento del 55% nella generazione di feedback secondo il proprio protocollo. Adottare la relazione regione, osservazione, conseguenza e rimedio. Il numero non misura quanto migliorano i siti.
- [UIClip, UIST 2024](https://uimodeling.github.io/uiclip/). Oltre 2,3 milioni di esempi, per oltre il 99,9% sintetici. Accuratezza BetterApp 73,88% contro 51,58% di GPT-4V nel loro confronto. Possibile filtro ausiliario, insufficiente per decretare la qualità di prodotti contemporanei.
- [UI Remix, IUI 2026](https://uiremix.github.io/). Recupero di interfacce e singoli componenti con attribuzione e adattamento. La ricerca riguarda un flusso interattivo mobile. La selezione autonoma proposta qui è un’estensione da verificare.
- [MMR, SIGIR 1998](https://www.cs.cmu.edu/afs/cs/Web/People/jgc/publication/MMR_DiversityBased_Reranking_SIGIR_1998.pdf) e [RRF, SIGIR 2009](https://cormack.uwaterloo.ca/cormack/cormacksigir09-rrf.pdf). Diversificare e fondere ranghi. Pesi e soglie in 13 sono scelte locali.

## Creatività senza stereotipi

- [Kombai, 2 novembre 2026](https://huggingface.co/blog/Kombai/why-we-built-design-creativity-bench), [codice](https://github.com/kombai-io/design-creativity-bench). Su 160 brief e 2.400 HTML, i 15 modelli soddisfano oltre il 90% dei criteri. Varietà media 0,581 contro 0,902 per i riferimenti umani. GPT-6 Astra ottiene 0,472 su questa misura pur distinguendosi dai concorrenti sullo stesso compito. Il sottoinsieme pubblico è più piccolo. Separare originalità, adattamento al contesto e pertinenza.
