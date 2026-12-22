# Biblioteca visiva seed v1

La radice `knowledge/` contiene l'archivio iniziale, la galleria [offline](../knowledge/index.html) e il [manifest](../knowledge/manifest.json). Importarlo senza chiedere all'utente di selezionare stile, riferimenti o palette. Non sostituirlo con una nuova serie di preset.

## Tre tipi di conoscenza

- Casi di studio: esempi reali e motivazioni documentate da studi, agenzie e prodotti. 54 schede complessive includono anche documentazione funzionale, standard e ricerca UX. Sono schede testuali verificate nella ricerca, non screenshot professionali misurati.
- Pattern: selezionare per compito e contesto, ad esempio comparare importi, ritrovare il focus, capire un totale. Non prescrivere una soluzione per ogni settore.
- Fixture: 18 confronti originali (36 varianti), con due catture ciascuna e grafo DOM. Sono esempi didattici per feedback e debug, non esempi umani valutati né modelli da copiare.

## Politica di selezione

- Distinguere il compito, il ruolo estetico (composizione, scala, tipografia, densità, immagine, movimento, copy), la superficie e i vincoli. L'etichetta `role` è un suggerimento iniziale; assegnare direct/cross-domain in funzione del brief. I negativi rimangono controesempi.
- Selezionare 3–6 record, con almeno un caso direttamente pertinente quando disponibile, un analogo trasversale e un negativo adeguato. Non mischiare identità visive. Dichiarare lacune e canali mancanti.
- Usare le schede esterne come candidati alla ricerca. Aprire il caso, esaminare screenshot autorizzati e validare la provenienza prima di fare confronti visivi. Una scheda senza pixel non è un anchor visivo. Se offline, utilizzare le fixture con copertura esplicita e non sostenere di aver confrontato lavori professionali.
- Confrontare soluzione, motivo e conseguenza, non riprodurre siti, copy, asset o layout distintivi. La biblioteca aiuta il ragionamento; l'identità si deriva dal prodotto.
- Per uso offline, conservare grafi e immagini in locale e mostrare evidenze reali. Con rete disponibile, accrescere la copertura con fonti autorizzate, senza servizi a pagamento obbligatori.

## Accettazione

Il catalogo importato deve ritrovare esempi di compito senza richiedere una query estetica, distinguere positivi e negativi, astenersi su segnali assenti, citare i record scelti e documentare cosa trasferire. Nessun punteggio estetico costruito da tag o dimensioni geometriche.

## Consultare le schermate di opere pubblicate

Nella Biblioteca dello Studio, **Siti e app pubblicati** è distinto dai riferimenti del progetto. Ogni scheda viene mostrata soltanto se si carica la sua immagine locale autorizzata. Aprendo i crediti si trovano opera, stato, provenienza, licenza, eventuali adattamenti e limiti. Nessuna ricerca in questa sezione invia materiali al modello o a un sito esterno.

La ricerca accetta parole del titolo e del vocabolario italiano/inglese approvato. Le parole e i filtri devono riferirsi alla **stessa schermata**: un menu di navigazione non documenta un menu di ristorante, né un’immagine fissa prova il movimento. Puoi combinare categoria, settore, compito dell’utente, ambiente d’uso e aspetto da osservare; se nessuna schermata documenta la combinazione, il risultato è vuoto. **Azzera filtri** torna al catalogo locale. Le schermate mantengono l’ordine redazionale e vengono caricate al massimo dodici per pagina dopo la ricerca, non a ogni tasto premuto.

Per aggiungere un riferimento, prima verificare opera, diritti, media e distinta di distribuzione. Solo dopo si possono associare ID stabili di classificazione all’impronta della singola schermata; cambiando immagine, riesaminare le associazioni. Le categorie sono gruppi redazionali, non giudizi di qualità. Non assimilare link di scoperta, concept o studi isolati di un componente a un prodotto pubblicato. Le faccette non osservate rimangono senza assegnazioni; usare superficie e attore distinti da settore e compito.

## Siti veri da studiare durante il lavoro

`knowledge/references/live.json` elenca siti pubblicati e disegnati da persone, scelti guardandoli uno per uno. `knowledge/references/themes.json` li ordina in famiglie (macro) e mestieri (micro), con le parole che le persone usano per nominarli. Ogni voce contiene indirizzo, mestieri, una lezione e una nota nostra su che cosa osservare, in italiano (`study`) e in inglese (`study_en`). `award` riporta il riconoscimento letto nell'elenco pubblico di Awwwards: SOTD, SOTM e SOTY sono sito del giorno, del mese e dell'anno, HM menzione, AH lista del progetto. Dove manca, la scelta è solo nostra.

Il repository non contiene immagini di quei siti. Quando serve, il computer dell'utente apre la pagina, rispetta `robots.txt`, fotografa l'apertura e quattro momenti dello scorrimento e mostra la tavola all'AI. Un sito che rifiuta, è lento o è cambiato in peggio viene saltato. Le tavole restano nella cartella temporanea del lavoro e non finiscono nel risultato.

Per ogni lavoro si alternano siti dello stesso mestiere e siti di altri mestieri che insegnano ciascuno una cosa diversa. Non si ripetono nella serie successiva.

**Fonti escluse.** Pinterest vieta la lettura automatica a tutti. Dribbble contiene soprattutto concetti mai realizzati, belli da fermi e spesso inutilizzabili. 21st.dev raccoglie quasi solo componenti per software. Mobbin è utile per le app: ne sono stati presi alcuni nomi, non le schermate.

**Per aggiungere un sito:** aprirlo, guardarlo tutto, scrivere che cosa insegna in una frase, scegliere i mestieri da `themes.json`. Il test `references_fit_the_subject_and_never_repeat` controlla indirizzi, temi e che ogni mestiere abbia almeno tre siti. I siti cambiano: durante la scelta un dominio premiato è risultato passato a un casinò. La lista va quindi riguardata ogni tanto.
