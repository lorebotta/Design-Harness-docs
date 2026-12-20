//! Optional design questions. Source URLs identify the readings and are never fetched.
use crate::Result;
use serde::Serialize;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
pub struct Method {
    pub id: &'static str,
    pub source: &'static str,
    pub intent: &'static str,
    pub criterion: &'static str,
    pub exceptions: &'static str,
    pub check: &'static str,
}

pub fn catalog() -> &'static [Method] {
    &[
        Method {
            id: "uiux-task",
            source: "https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/1be577ad6aba2a030a6b3e6410c3d451bef5ab86/.claude/skills/ui-ux-pro-max/SKILL.md#L49-L60",
            intent: "Cercare un precedente per una difficoltà precisa del percorso.",
            criterion: "Descrivi l’azione, il risultato osservabile e la condizione che la rende difficile. Cerca dove si risolve lo stesso problema.",
            exceptions: "Se mancano esempi pertinenti, conserva la domanda aperta e segnala le ipotesi.",
            check: "Indica lo stato della fonte che mostra la soluzione e ripeti il passaggio con i dati del progetto sul dispositivo previsto.",
        },
        Method {
            id: "taste-composition",
            source: "https://github.com/Leonxlnx/taste-skill/blob/bada7b70eb0c0f0d59ebfeac5c3022d54646b0eb/skills/taste-skill/SKILL.md#L19-L39",
            intent: "Dare carattere all’apertura usando soggetto, parole e azione del progetto.",
            criterion: "Individua il dettaglio che rende riconoscibile il soggetto e componi intorno a quel dettaglio il titolo reale e il passo successivo.",
            exceptions: "In un flusso operativo possono avere priorità i dati da confrontare. Preserva le informazioni decisive anche se riducono lo spazio per la foto.",
            check: "Affianca la bozza larga e quella stretta. Segna il dettaglio visibile, i ritorni del titolo e la posizione dell’azione in entrambe.",
        },
        Method {
            id: "impeccable-comparison",
            source: "https://github.com/pbakaus/impeccable/blob/ba1ff6f68a9f5ac8b0ef3275214765a0ec41a83f/.agent/skills/impeccable/reference/critique-rubric.md#L84-L86",
            intent: "Ridurre ciò che occorre ricordare per decidere fra alternative.",
            criterion: "Porta le differenze decisive vicino alla scelta e conserva il contesto passando dal dettaglio al confronto.",
            exceptions: "Per dati sensibili o dettagli voluminosi, valuta un riepilogo selettivo e un ritorno alla stessa posizione.",
            check: "Confronta due voci simili, aprine una e torna. Verifica quali differenze restano consultabili e se selezione e posizione si conservano.",
        },
        Method {
            id: "apple-dickwu-platform",
            source: "https://github.com/dickwu/apple-design-skill/blob/eb3fb3a0dccdd957c53a48a28c258cd9163d942b/SKILL.md#L151-L174",
            intent: "Valutare una schermata secondo le convenzioni della piattaforma di destinazione.",
            criterion: "Individua il compito della schermata e confronta i comandi e il percorso di ritorno con quelli familiari al pubblico su quel dispositivo.",
            exceptions: "Sul web e su Android usa le convenzioni locali. Da una tavola statica lascia in sospeso comportamento e ordine del focus.",
            check: "Sul dispositivo previsto apri un dettaglio, annulla e torna alla voce iniziale. Registra il comando usato, lo stato ritrovato e ciò che resta da provare.",
        },
        Method {
            id: "apple-emilkowalski-motion",
            source: "https://github.com/emilkowalski/skills/blob/82d613b20ae1ef6e8c1951232d8f8edabf784f95/skills/apple-design/SKILL.md#L61-L70",
            intent: "Consentire di cambiare idea durante un gesto o una transizione.",
            criterion: "Se il gesto cambia direzione, riprendi dalla posizione visibile e mantieni coerenti il movimento e lo stato del controllo.",
            exceptions: "Con movimento ridotto conserva il riscontro del cambio di stato anche senza spostamenti. Non aggiungere un gesto se bastano i comandi esistenti.",
            check: "Inverti la chiusura del pannello a metà corsa e verifica che riparta senza salti. Ripeti con movimento ridotto e controlla che contenuto e comandi restino raggiungibili.",
        },
    ]
}

pub fn resolve(ids: &[String]) -> Result<Vec<Method>> {
    let mut selected = Vec::new();
    for id in ids {
        let method = catalog()
            .iter()
            .find(|m| m.id == id)
            .ok_or("UNKNOWN_METHOD")?;
        if selected.contains(method) {
            return Err("DUPLICATE_METHOD".into());
        }
        selected.push(*method);
    }
    Ok(selected)
}
