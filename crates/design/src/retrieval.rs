//! Words two short descriptions share, in Italian or English.
use std::collections::BTreeSet;

type Terms = BTreeSet<String>;
pub(crate) fn terms(s: &str) -> Terms {
    const STOP: &[&str] = &[
        "a",
        "the",
        "for",
        "on",
        "or",
        "and",
        "is",
        "my",
        "to",
        "can",
        "with",
        "that",
        "it",
        "into",
        "be",
        "make",
        "no",
        "without",
        "una",
        "per",
        "come",
        "dal",
        "del",
        "dei",
        "che",
        "nel",
        "della",
        "delle",
        "le",
        "la",
        "con",
        "gli",
        "sul",
        "una",
        "uno",
        "senza",
        "voglio",
        "creare",
        "fai",
        "app",
        "website",
        "site",
        "sito",
        "interfaccia",
        "interface",
        "page",
        "pagina",
        "from",
        "see",
    ];
    let mut t = Terms::new();
    for w in s
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() > 1 && w.len() < 65)
        .take(256)
    {
        let word = w.to_lowercase();
        if STOP.contains(&word.as_str()) {
            continue;
        }
        let syn = match word.as_str() {
            "fotografo" | "fotografi" | "fotografia" | "fotografico" | "fotografici"
            | "photographer" | "shoots" | "shoot" => "photography",
            "agenda" | "orari" | "calendario" | "appointment" | "appuntamento" | "appuntamenti"
            | "schedule" | "calendar" => "scheduling",
            "prossimo" | "prossima" | "upcoming" => "next",
            "cercare" | "trovare" | "trova" => "find",
            "pagare" | "pagamento" | "pagamenti" => "checkout",
            "negozio" | "shop" | "ecommerce" => "commerce",
            "ordini" | "ordina" => "order",
            "variante" | "varianti" | "variants" => "variant",
            "filtri" | "filtrare" | "filters" => "filter",
            "indirizzo" | "indirizzi" => "address",
            "progetto" | "progetti" => "project",
            "tastiera" => "keyboard",
            "accessibilità" | "accessibile" => "accessibility",
            "revisione" | "confrontare" | "confronta" => "compare",
            "orario" | "tempo" => "time",
            "prezzo" | "prezzi" => "price",
            "modulo" | "moduli" => "form",
            "prenotare" | "prenotazione" | "prenotazioni" | "reservation" => "booking",
            "vuoto" | "vuota" | "vuoti" => "empty",
            "errore" | "errori" => "error",
            "carrello" => "cart",
            "lettura" | "leggi" | "leggere" => "read",
            "articolo" | "articoli" => "article",
            "tabella" | "tabelle" => "table",
            "transazione" | "transazioni" => "transactions",
            "galleria" | "gallerie" => "gallery",
            "prodotti" | "prodotto" => "product",
            "servizi" => "service",
            "architettura" => "architecture",
            "tessuti" => "material",
            _ => "",
        };
        if !syn.is_empty() {
            t.insert(syn.to_string());
        }
        t.insert(word);
    }
    t
}
pub(crate) fn overlap(a: &Terms, b: &Terms) -> f64 {
    if a.is_empty() || b.is_empty() {
        return 0.;
    }
    a.intersection(b).count() as f64 / (a.len() as f64 * b.len() as f64).sqrt()
}
