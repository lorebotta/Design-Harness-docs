# Progettare, realizzare e giudicare sono problemi diversi

## Evidenze sul ciclo di lavoro

- [Anthropic, marzo 2026](https://www.anthropic.com/research/harness-design-long-running-apps). Il team ha separato generazione e giudizio, calibrato il valutatore con esempi e osservato la pagina via Playwright. Ha provato 5–15 iterazioni fino a quattro ore. Le dimensioni erano qualità, originalità, cura esecutiva e funzionalità. Sono condizioni di un esperimento, non valori di default.
- [OpenAI, 2026](https://developers.openai.com/blog/designing-delightful-frontends-with-gpt-5-4). Direzione e asset coerenti, contenuto reale, verifica nel browser. Trasferire il metodo, evitando ricette grafiche universali.
- [Vision-Guided Iterative Refinement, 2026](https://arxiv.org/abs/2604.05839). Gli autori riportano fino al 17,8% di guadagno nel proprio esperimento con tre cicli. Ipotesi utile per progetti a budget limitato. Provare correzioni localizzate e conservare la versione migliore.
- [LandingAgent](https://arxiv.org/abs/2608.27902) e [MM-WebAgent](https://arxiv.org/abs/2604.15309), preprint 2026. Profilare il prodotto, astrarre la successione di sezioni e coordinare gli asset con una regia globale. Non ricalcare il sito recuperato né applicare la logica della landing alle app.
- [Design Theater](https://arxiv.org/abs/2607.22928), preprint 2026. Verificare che ogni giustificazione abbia un riscontro nel risultato. [Code Aesthetics](https://arxiv.org/abs/2510.23272) distingue eseguibilità, resa statica e interazione. Riprendere la distinzione senza addestrare un modello.

## Dal mockup al codice

- [Design2Code, NAACL 2025](https://aclanthology.org/2025.naacl-long.199/) nasce come preprint nel 2024. Valuta la riproduzione di 484 pagine. [ScreenCoder, EMNLP 2026](https://aclanthology.org/2026.emnlp-main.2274/) separa percezione, layout e codice. Verificare blocchi, testo, disposizione e gerarchia.
- [Figma2Code, ICLR 2026](https://proceedings.iclr.cc/paper_files/paper/2026/hash/8ff8b17225ccfc53d13b805d8e909702-Abstract-Conference.html), [UI2Code-N](https://github.com/zai-org/UI2Code_N) e [WebGen-V Bench](https://github.com/sony/web_gen_v_bench). Abbinare immagini, asset, metadati e correzioni per regione. La fedeltà a uno screenshot non misura originalità, mantenibilità o funzionamento.
