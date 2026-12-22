# Stato dell’implementazione

**Sorgente in revisione; nessuna release.** Questo stato distingue il comportamento implementato dalla qualifica di un sistema operativo, di un abbonamento o della qualità estetica.

| Area | Cosa si può verificare | Limite |
|---|---|---|
| Progetti e sessioni | Progetto locale, chat, attività, cronologia e ripristino con Rust e SQLite. | Applicare una direzione e scegliere una preferenza sono operazioni diverse. |
| Desktop | Il tavolo confronta alternative, anteprime responsive e controlli del browser. [Flussi della shell](../apps/desktop/README.md). | Un test Chromium headless non prova una finestra nativa, il ridimensionamento del sistema o tecnologie assistive reali. |
| Generazione | Il [motore](generation-v2.md) conserva i vincoli del brief, confronta le alternative e distingue segnali estetici e prova del compito. | Nessun claim di superiorità estetica o di preferenza degli utenti. |
| Ricerca | La biblioteca offre esempi originali e riferimenti esterni con provenienza; [i principi del redesign](research/ricerca-indipendente-v2.md) indicano dove testarli. | Un riferimento non è una licenza di copia. |
| Verifica | [Cinque percorsi riproducibili](acceptance-results.md), test del worker, errori intenzionali e controllo di scope. | Risposte preparate verificano il protocollo, non la qualità generativa di un modello. |
| Provider | Adapter locali e CLI ufficiali opzionali, con permessi espliciti. | Abbonamenti reali non qualificati; gli adapter CLI in Windows sono disabilitati. |
| Distribuzione | Procedura [Linux](../packaging/README.md) e [kit Windows x64](../packaging/LEGGIMI-WINDOWS.md) da preparare dal sorgente. | Archivio Windows e finestra Windows reale sono prove distinte. Nessun binario incluso, nessuna attestazione di avvio nativo Windows. |

Per contribuire, documentare sistema, versione, stato, gesto atteso e osservato con un progetto fittizio. Non pubblicare trascrizioni, progetti personali, file di lavoro o credenziali.

## Studio: sorgente proposto per la revisione

La specifica prevede due modalità. **Manuale** è predefinita; il parere
locale è su richiesta e non sceglie. **Delega** richiede conferma per
l'incarico: solo una scelta tecnica univoca avvia la verifica della
bozza in una copia privata isolata. In caso di parità o dubbio la
scelta torna all'utente. Delega si avvia solo dalla [CLI](studio.md#delega-locale-per-un-confronto-tecnico),
non dalla finestra, dal bridge o da un provider. La finestra può
rileggere l'esito e chiedere un parere, ma non avvia Delega. La memoria del progetto e
l'esportazione della versione attiva sono documentate nelle guide
[memoria locale](memoria-locale.md) ed [esportazione](studio-bundle-export.md).

Nella verifica dell'accessibilità, il dettaglio deve riferirsi alla stessa
versione e allo stesso formato della schermata. La vista è stata provata in
Chromium a 390 e 1440 pixel con risposte locali predisposte. Il backend
aggiornato non è stato qualificato: la compilazione di prova si è fermata
prima di avviare i test Rust. Non è stato collaudato questo insieme su
Windows nativo e non è incluso un pacchetto installabile.
