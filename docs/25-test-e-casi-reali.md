# Criteri di accettazione prima della beta

Evitare campagne costose. Test deterministici locali a ogni modifica, poche prove reali mirate. Gli esempi sono scenari da eseguire sul futuro software, non verifiche già superate.

## Cinque percorsi

```xml
<acceptance_cases><![CDATA[
ID  Progetto               Compito e prova osservabile
T1  Landing architettura   aprire un progetto e trovare un contatto reale
T2  Agenda fotografica     trovare il prossimo servizio e aprire l'indirizzo
T3  E-commerce             scegliere una variante, usare il carrello e tornare
T4  Portfolio editoriale   aprire una serie da tastiera e tornare col focus corretto
T5  Redesign applicazione  conservare link profondo, filtri, dati e modifiche locali
]]></acceptance_cases>
```

- Distribuire i cinque casi tra gli agenti, includendo almeno una prova end-to-end reale indipendente per ciascuno. Nessuna matrice completa modelli × casi. Non consumare crediti non autorizzati. Se manca un ambiente, segnalarlo e non dichiarare compatibilità verificata.
- T1 senza foto e senza font remoto, T2 con due clienti omonimi e stato vuoto, T3 con scorte esaurite e titolo lungo, T4 con movimento ridotto, T5 con fix che rompe una route. Pagamenti e messaggi simulati.
- Per ciascuno salvare brief, configurazione, prove prima/dopo, decisione, difetti, eventuale ripristino e verifica finale. La selezione non richiede intervento estetico dell’utente.

## Guasti a costo ridotto

- Testare query vuota e FTS5 assente, font mancante, screenshot identico spacciato per variante, grafo ciclico, schemi non validi, giudice contraddittorio e verdetto senza prove.
- Simulare crash dopo la prenotazione, quota finita, timeout, browser non installato, disco pieno, lock concorrente, modifica esterna e percorso con Unicode. Controllare assenza di doppie spese e perdita di dati.
- In una fixture isolata inserire istruzioni estranee nel testo di una pagina. Verificare che restino testo e che nessun dato esca dal perimetro.
- Eseguire formattazione, lint, test Rust, controllo tipi TS, test worker, CLI impacchettata e test d’integrazione. Ripetere i casi falliti dopo le correzioni.
- Via libera alla beta per i soli target provati, senza blocchi noti irrisolti. Nessun benchmark avanzato come condizione di rilascio.

## Integrazione seed v1

Le sei famiglie del catalogo (37) non coincidono con i cinque percorsi end-to-end sopra. Le prove sulle fixture di 40 sono controlli locali di contenuto e non sostituiscono T1–T5.

Provare tre percorsi di 19. Il confronto autorizzato cita entrambe le immagini. La critica offline dichiara la copertura ridotta. Un riferimento obbligatorio mancante impedisce PASS. Rifiutare i report che usano una scheda testuale come prova visiva.
