# Contratti tecnici da verificare all’implementazione

Consultazione del 15 dicembre 2026. I link mobili vanno ricontrollati contro la versione effettivamente installata. Non vincolare il motore a nomi commerciali di modelli o prezzi correnti.

## Agenti e quote

- [Agent Skills](https://agentskills.io/specification), [Codex Skills](https://developers.openai.com/codex/skills), [Claude Code Skills](https://code.claude.com/docs/en/skills). Cartella con SKILL.md, risorse selettive e installazione a livello di progetto. Testare scoperta e conflitti su entrambi.
- [Codex exec](https://developers.openai.com/codex/noninteractive), [SDK](https://developers.openai.com/codex/sdk) e [autenticazione](https://developers.openai.com/codex/auth). Distinguere accesso tramite ChatGPT da API key e rispettare restrizioni del workspace.
- [Claude CLI](https://code.claude.com/docs/en/cli-reference), [Agent SDK](https://platform.claude.com/docs/en/agent-sdk/overview) e [condizioni di utilizzo del piano](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan). Con accesso al piano, il documento consultato indica uso dei limiti del piano anche per `claude -p`. Una chiave API può cambiare la fatturazione. Non leggere, trasferire o riutilizzare token dell’utente. Verificare i termini prima della distribuzione.

## Runtime e distribuzione

- [Tokio process](https://docs.rs/tokio/latest/tokio/process/index.html), [rusqlite](https://github.com/rusqlite/rusqlite), [SQLite WAL](https://sqlite.org/wal.html) e [FTS5](https://www.sqlite.org/fts5.html). Verificare arresto esplicito dei processi, opzioni compilate e ordinamento BM25.
- [Node, release](https://nodejs.org/en/about/previous-releases), [npm package.json](https://docs.npmjs.com/cli/v11/configuring-npm/package-json), [Playwright browsers](https://playwright.dev/docs/browsers) e [confronti visivi](https://playwright.dev/docs/test-snapshots). Bloccare la coppia libreria e browser, non l’ambiente di sviluppo dell’utente.
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/) e [axe-core](https://github.com/dequelabs/axe-core). Conservare le verifiche incomplete per revisione. La conformità non si deduce da un singolo scan.
- [OWASP, gestione delle fonti remote](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) e [istruzioni non fidate](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html). Applicare permessi e filtri fuori dal modello.
