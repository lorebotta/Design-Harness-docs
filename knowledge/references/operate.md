# App, dashboard e strumenti

[English](../SOURCES.en.md)

Schede esterne: analisi originale di descrizioni/documentazione consultate, non catture live. La pertinenza va verificata per il brief.

## Linear — redesign UI (parte II)

[Linear](https://linear.app/now/how-we-redesigned-the-linear-ui) · `ext-linear-redesign` · product_documentation

- Compito: `scan-and-navigate-work`; tag: productivity, issue-tracker, density, navigation, redesign.

- Evidenza: L'articolo del 28 marzo 2024 descrive modifiche a sidebar, tab, header e pannelli, e l'esplorazione di schermate collegate; la revisione della navigazione più profonda fu rinviata.

- Trasferire: Distinguere chrome globale e lavoro principale, conservare comportamento e valutare più schermate insieme.

- Evitare: Non copiare tema scuro, font o sidebar in prodotti senza quei compiti.

- Verificare: Confrontare lista, dettaglio, ricerca e inbox; conservare route e controlli preesistenti.

## Stripe — Customer details

[Stripe](https://support.stripe.com/questions/updates-to-the-customer-detail-page) · `ext-stripe-customer` · product_documentation

- Compito: `manage-customer-account`; tag: fintech, detail, payments, subscriptions, actions.

- Evidenza: La guida descrive due colonne: attività dinamica a sinistra e informazioni statiche a destra, azioni frequenti nell'header.

- Trasferire: Ordinare le informazioni per frequenza e volatilità, non per uguaglianza delle card.

- Evitare: Non trasformare ogni metadato in un KPI o trasferire la UI in un sito marketing.

- Verificare: Trovare pagamento e azione principale prima dei metadati; testare stack mobile.

## Notion — database views

[Notion](https://www.notion.com/help/views-filters-and-sorts) · `ext-notion-views` · product_documentation

- Compito: `change-data-view`; tag: productivity, database, table, board, timeline, calendar, gallery.

- Evidenza: La guida distingue tabella, board, timeline, calendario, lista e galleria sullo stesso insieme di dati.

- Trasferire: Scegliere la rappresentazione a partire dal tipo di decisione; preservare dati e filtri nel cambio vista.

- Evitare: Non offrire ogni vista a ogni dataset né trattare tutte come intercambiabili.

- Verificare: Cambiare vista, tornare, trovare lo stesso record e mantenere i filtri previsti.

## GitHub — pull request review

[GitHub](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/reviewing-proposed-changes-in-a-pull-request) · `ext-github-review` · product_documentation

- Compito: `review-changes`; tag: developer, diff, inline-comment, status, progress.

- Evidenza: La guida documenta commenti sulle modifiche, file marcati come visti, avanzamento e revisione finale.

- Trasferire: Avvicinare commento e decisione all'oggetto esaminato; tracciare il progresso sul lavoro reale.

- Evitare: Non trasferire semantica del diff in dashboard senza oggetti versionati.

- Verificare: Aprire file, localizzare modifica, registrare commento e ritrovare progresso.

## Carbon — data table

[IBM Carbon](https://carbondesignsystem.com/components/data-table/usage/) · `ext-carbon-table` · pattern

- Compito: `compare-and-manage-records`; tag: enterprise, data, table, density, actions.

- Evidenza: La guida ufficiale include struttura, varianti e funzionalità configurabili della tabella.

- Trasferire: Usare tabella per confronto multi-attributo, con azioni, filtri e intestazioni contestuali.

- Evitare: Non usare la tabella per una narrativa visuale o forzarla interamente in una card mobile.

- Verificare: Confrontare colonne, filtrare e raggiungere azioni; contenere scroll nella regione quando necessario.

## Carbon — empty states

[IBM Carbon](https://carbondesignsystem.com/patterns/empty-states-pattern/) · `ext-carbon-empty` · pattern

- Compito: `recover-empty-state`; tag: empty, onboarding, data, missing, errors.

- Evidenza: La guida distingue assenza iniziale di dati, cancellazione e indisponibilità; suggerisce indicazioni per il prossimo passo.

- Trasferire: Progettare stati vuoti in base alla causa e mantenere una via di recupero.

- Evitare: Non usare una stessa illustrazione e un CTA generico per tutti gli stati.

- Verificare: Provare primo accesso, filtro senza risultati e errore rete separatamente.

## Atlassian — inline edit

[Atlassian Design](https://atlassian.design/components/inline-edit/) · `ext-atlassian-inline` · pattern

- Compito: `edit-field-in-context`; tag: enterprise, inline, editing, input.

- Evidenza: La documentazione espone un componente di modifica in linea nel sistema Atlassian.

- Trasferire: Per modifiche piccole mantenere il contesto; definire conferma, annullamento e focus.

- Evitare: Non usare la modifica in linea per operazioni complesse o irreversibili senza adeguate protezioni.

- Verificare: Salvare, annullare, usare tastiera; verificare stato e messaggio d'errore.

## Datawrapper — line chart

[Datawrapper](https://www.datawrapper.de/docs/how-to-create-a-line-chart) · `ext-datawrapper-line` · pattern

- Compito: `compare-time-series`; tag: chart, dataviz, labels, trends, finance.

- Evidenza: La guida presenta opzioni per etichette dirette o legenda, tratteggio, interpolazione e punti mancanti.

- Trasferire: Privilegiare la comprensione della serie; decidere etichetta diretta o legenda in base alla densità.

- Evitare: Non inventare dati mancanti, non usare curve decorative o affidarsi solo al colore.

- Verificare: Leggere serie, unità e andamento anche nella cattura mobile; verificare dati mancanti.

## Datawrapper — etichette automatiche

[Datawrapper](https://www.datawrapper.de/blog/automatically-label-values-in-line-charts) · `ext-datawrapper-values` · product_documentation

- Compito: `read-exact-chart-value`; tag: dataviz, labels, mobile, static, chart.

- Evidenza: L'articolo del 18 settembre 2024 descrive etichette di valore automatiche utilizzabili anche in immagini statiche.

- Trasferire: Rendere visibili i valori decisivi senza obbligare l'utente a hover.

- Evitare: Non etichettare ogni punto se la densità compromette la lettura.

- Verificare: Controllare leggibilità in mobile e in screenshot statico.

## Coppie offline

- [Photography schedule: find the next job](../fixtures/photo-agenda/README.md)

- [Finance: compare transactions](../fixtures/reconciliation/README.md)

- [Developer workflow: contextual comments](../fixtures/diff-review/README.md)
