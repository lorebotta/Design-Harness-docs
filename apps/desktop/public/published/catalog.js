export const categories=Object.freeze({
  narrative:'Narrazione interattiva',
  publicData:'Informazione pubblica',
  editorial:'Cultura e riviste',
  creativeTool:'Ambienti creativi',
  portfolio:'Portfolio',
  audiovisual:'Film e TV',
  appointments:'Disponibilità e appuntamenti'
});

const cc0='https://creativecommons.org/publicdomain/zero/1.0/';
const gsa='https://github.com/18F/18f.gsa.gov/blob/292605ab095af8e70e2087aca63c2319ce892a4c/';
const cc='https://commons.wikimedia.org/wiki/File:';
const casePolicy='https://ncase.me/faq/';

// Editorial records only. Not inputs to a project, a provider, a search index or a model.
export const captures=Object.freeze([
  {
    id:'we-become-what-we-behold', category:'narrative', file:'behold-title.png',
    title:'We Become What We Behold', state:'Avvio · gioco narrativo per browser (2016)',
    author:'Nicky Case', credit:'Nicky Case, schermata del gioco; caricamento Wikimedia Commons: LunaEclipse.',
    alt:'Il titolo e il tasto rosso Play si ripetono nel televisore disegnato a destra; a sinistra compaiono durata e avvertenza.',
    observation:'Il televisore ripete la schermata di partenza: il gesto per avviare il gioco introduce già il tema del racconto.',
    limits:'Schermata di apertura, non prova del movimento o del contrasto. Il testo di avvertenza è poco contrastato. Non è un modello da copiare.',
    published:'https://ncase.itch.io/wbwwb', source:cc+'We_Become_What_We_Behold_title_screen.png',
    policy:casePolicy, license:'CC0 1.0', licenseUrl:cc0,
    width:1920,height:1078,bytes:373819,sha256:'646dda3a08244dab6008538be530ddb400d95613e7178b00ea8609abd351cd88'
  },
  {
    id:'evolution-of-trust', category:'narrative', file:'trust-payoff.png',
    title:'The Evolution of Trust', state:'Esito di una scelta · spiegazione interattiva (2017)',
    author:'Nicky Case', credit:'Nicky Case, schermata del gioco; caricamento Wikimedia Commons: Päppi.',
    alt:'Due figure disegnate affiancano una matrice. La figura rossa alza una moneta; due caselle gialle mostrano +3 e −1.',
    observation:'Il cambio di punteggio è anche un gesto dei personaggi. La conseguenza si capisce nel punto stesso in cui avviene la scelta.',
    limits:'Dettaglio della schermata pubblicata: non mostra i comandi che precedono questa risposta. Documenta il feedback, non il flusso completo.',
    published:'https://ncase.me/trust/',source:cc+'The_Evolution_of_Trust_player_cheating.png',
    policy:casePolicy,license:'CC0 1.0',licenseUrl:cc0,
    width:800,height:200,bytes:110838,sha256:'94442b4db2b98723e198bcba1d6bdccb034314b110561b37adac23e5eaf2205a'
  },
  {
    id:'pulse-agencies',category:'publicData',file:'pulse-agencies.png',
    title:'Pulse',state:'Confronto fra agenzie · giugno 2015',author:'18F / U.S. General Services Administration',
    credit:'18F e Office of Government-wide Policy, U.S. General Services Administration. Dal resoconto del lancio, 2 giugno 2015.',
    alt:'Tre righe affiancano il nome di un’agenzia al numero di domini e alla percentuale di adesione, scritta sopra una barra orizzontale.',
    observation:'Numero, percentuale e barra condividono la stessa riga. Il visitatore può distinguere il volume assoluto dal tasso di partecipazione.',
    limits:'Dettaglio storico della tabella, non statistiche attuali. Le frecce suggeriscono ordinamento; la cattura non dimostra l’interazione.',
    published:gsa+'content/posts/2015-06-02-taking-the-pulse-of-the-federal-governments-web-presence.md',source:gsa+'assets/blog/pulse/analytics-agencies.png',
    policy:gsa+'LICENSE.md',license:'CC0 1.0',licenseUrl:cc0,
    width:1130,height:384,bytes:19512,sha256:'977a3f64843989297f03dce7305ac1da9d0302a93adaa6b11c347553a6defd5f'
  },
  {
    id:'analytics-usa',category:'publicData',file:'analytics-scope.png',
    title:'analytics.usa.gov',state:'Filtro di ambito · giugno 2016',author:'U.S. General Services Administration / Digital Analytics Program',
    credit:'Tim Lowden, Digital Analytics Program, e 18F. Cattura dalla nota di aggiornamento del 17 giugno 2016.',
    alt:'In alto il menu All Participating Websites; sotto, il conteggio 207.643. Due frecce rosse editoriali indicano il menu.',
    observation:'La scelta dell’insieme di siti precede il totale. Prima di mostrare un numero grande, rendi riconoscibile che cosa sta contando.',
    limits:'Ritaglio e frecce già presenti nella fonte, non componenti del prodotto. Dati storici, non una lettura in diretta.',
    published:'https://analytics.usa.gov/',source:gsa+'content/posts/2016-06-17-exciting-additions-to-analytics-usa-gov.md',
    policy:gsa+'LICENSE.md',license:'CC0 1.0',licenseUrl:cc0,
    width:623,height:229,bytes:28530,sha256:'fcdf32fdc03efa218503b3e89725dc1345d84524c7012e4e9b948cfd0ee857cf'
  },
  {
    id:'pdr-masthead-2012',category:'editorial',file:'pdr-masthead.png',
    title:'The Public Domain Review',state:'Testata della rivista · 9 dicembre 2012',
    author:'Jonathan Gray',credit:'Jonathan Gray, cofondatore di The Public Domain Review, autore della cattura «Screen Shot of The Public Domain Review». La rivista accredita Kat Braybrooke per il disegno del logo dell’epoca.',
    alt:'Sei voci in maiuscolo sotto la grande testata The Public Domain Review, fra righe di bianco. Una riga corsiva identifica il progetto.',
    observation:'Il titolo usa tre registri tipografici nella stessa riga. Più sotto, le sei voci hanno la medesima scala: l’identità della rivista non compete con la scelta della sezione.',
    limits:'Solo la testata desktop del 2012, non la pagina intera né la grafica attuale. Le scritte più piccole possono non essere leggibili nella miniatura.',
    published:'https://publicdomainreview.org/blog/2021/01/celebrating-a-decade-of-the-public-domain-review/',
    source:'https://commons.wikimedia.org/w/index.php?title=File:Screen_Shot_of_The_Public_Domain_Review.png&oldid=1314262002',
    policy:'https://commons.wikimedia.org/w/index.php?title=File:Screen_Shot_of_The_Public_Domain_Review.png&oldid=1314262002#Licensing',
    license:'CC BY-SA 3.0 Unported',licenseUrl:'https://creativecommons.org/licenses/by-sa/3.0/',
    treatment:'Ritaglio della sola testata dalla schermata originale di Jonathan Gray. Stessa licenza CC BY-SA 3.0; nessun elemento ridisegnato.',
    width:978,height:181,bytes:43545,sha256:'69ea4d353d6731ce44340d1c6ed16913e8b9efb9c973fe99a9314840fd8319f5'
  },
  {
    id:'godot-empty-editor',category:'creativeTool',file:'godot-empty-editor.png',
    title:'Godot Engine',state:'Editor 3D vuoto · versione visibile 4.4.beta1',
    author:'Juan Linietsky, Ariel Manzur and the Godot Engine community',
    credit:'Juan Linietsky, Ariel Manzur and the Godot Engine community, «First look at Godot’s editor», manuale 4.5. Logo incorporato nell’interfaccia: © 2017 Andrea Calabró, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).',
    alt:'Una griglia con tre assi colorati occupa il centro. A sinistra si sceglie quale nodo creare; l’Inspector vuoto resta a destra.',
    observation:'All’apertura, il pannello a sinistra offre le prime quattro azioni mentre il centro resta un’area di lavoro. L’Inspector non inventa proprietà prima che ci sia un oggetto.',
    limits:'È la beta pubblica 4.4.beta1 riprodotta nel manuale 4.5, non una cattura della release 4.5. La schermata mostra la disposizione dei pannelli, non un test del flusso.',
    published:'https://godotengine.org/article/dev-snapshot-godot-4-4-beta-1/',
    source:'https://docs.godotengine.org/en/4.5/getting_started/introduction/first_look_at_the_editor.html#first-look-at-godot-s-editor',
    policy:'https://docs.godotengine.org/en/4.5/about/faq.html#what-can-i-do-with-godot-how-much-does-it-cost-what-are-the-license-terms',
    license:'CC BY 3.0',licenseUrl:'https://creativecommons.org/licenses/by/3.0/',
    treatment:'Dalla cattura WebP ufficiale al formato PNG, senza ritagli né cambiamenti ai pixel RGB.',
    width:1305,height:741,bytes:259845,sha256:'6efca3c91797d05e1bdfd4ddcc6a4076921b9e025624c6231dae9a05fde6ac9d'
  },
  {
    id:"kolesidis-portfolio-about",
    category:"portfolio",
    file:"kolesidis-portfolio-about.png",
    title:"Michael Kolesidis — portfolio",
    state:"Porzione visibile della sezione About · cattura storica",
    author:"Michael Kolesidis",
    credit:"© Michael Kolesidis, autore del portfolio e della schermata. Nessuna affiliazione o approvazione.",
    alt:"Il titolo nero ABOUT su fondo bianco precede tre pannelli sovrapposti, rosa, giallo e turchese, che descrivono ambito, intenzioni e strumenti del designer.",
    observation:"Il titolo resta orizzontale, mentre inclinazione e sovrapposizione danno ritmo ai pannelli. I tre blocchi descrivono ambito, intenzioni e strumenti in una sequenza riconoscibile.",
    limits:"La fonte mostra una porzione della sezione, non la pagina intera né la versione attuale. L’autore offre una versione minimale. La cattura non verifica leggibilità su mobile, tastiera o movimento.",
    published:"https://michaelkolesidis.com/",
    source:"https://github.com/michaelkolesidis/michaelkolesidis.com/blob/604d68c3558624893d7897ad62bd881d0f041a1a/screenshots/about.png",
    policy:"https://github.com/michaelkolesidis/michaelkolesidis.com/blob/604d68c3558624893d7897ad62bd881d0f041a1a/README.md#-license",
    license:"CC BY-SA 4.0",
    licenseUrl:"https://creativecommons.org/licenses/by-sa/4.0/",
    treatment:"PNG originale, non modificato. La porzione di pagina è quella già visibile nella fonte.",
    width:988,
    height:859,
    bytes:65752,
    sha256:"ccb0105f38b58cbaa9943ee4812b63d8cc9d568e7f5d9bca4f87bf56b04cda5a"
  },
  {
    id:"lumen-raw-2-1-0-object-mask",
    category:"creativeTool",
    file:"lumen-raw-2-1-0-object-mask.png",
    title:"LUMEN RAW",
    state:"Maschera su un oggetto · editor fotografico 2.1.0",
    author:"hety0211",
    credit:"LUMEN RAW (hety0211), cattura Object Masks. Foto CC BY-SA 4.0: «cute kitten between some plants» di bestman8, con maschera applicata dall’autore della cattura; «Skagen Lighthouse» di wrjfoto; «Old Mt. Cook NZ» di mino; «Sunset and Dark Skies over Grand Canyon - Arizona, USA» di Laurent (LaurentFromSF). Nessuna affiliazione o approvazione.",
    alt:"Una foto di un gattino tra le foglie ha una maschera viola. A destra è evidenziato Pick Object; in basso sono visibili quattro foto.",
    observation:"L’editor mostra la maschera sulla foto, il comando selezionato a destra e l’immagine attiva nella fila in basso. Si possono distinguere oggetto, azione e file senza guardare lo stesso pannello.",
    limits:"Cattura del produttore: mostra la maschera e i comandi visibili, ma non dimostra accuratezza della selezione, prestazioni, accesso da tastiera o uso effettivo di Annulla. Il testo minuto richiede la vista alla risoluzione originale.",
    published:"https://github.com/hety0211/lumen-raw/releases/tag/v2.1.0",
    source:"https://github.com/hety0211/lumen-raw/blob/ebe7a8ac86a0f56f27232139e4aa4df09a9feefe/docs/screenshots/object-masks-en.png",
    policy:"https://github.com/hety0211/lumen-raw/blob/ebe7a8ac86a0f56f27232139e4aa4df09a9feefe/docs/screenshots/README.md",
    license:"CC BY-SA 4.0",
    licenseUrl:"https://creativecommons.org/licenses/by-sa/4.0/",
    treatment:"PNG originale, non modificato. La maschera di selezione e le anteprime sono già nella cattura del produttore.",
    width:1600,
    height:1000,
    bytes:871293,
    sha256:"d8e444919a2cddeb7eb8426f23a174c86da2336862ea59dca9666806e58be5ac"
  },
  {
    id:"ocenfin-series-next-episode",
    category:"audiovisual",
    file:"ocenfin-series-next-episode.png",
    title:"OcenFin",
    state:"Prossimo episodio evidenziato · pagina della serie per TV",
    author:"seluce",
    credit:"OcenFin (seluce), cattura Series. Immagini Caminandes: Blender Foundation e collaboratori. «Llama Drama», Pablo Vazquez, Beorn Leonard e Francesco Siddi (CC BY 3.0); «Gran Dillama», caminandes.com, Pablo Vazquez, Beorn Leonard e Francesco Siddi (CC BY-SA 3.0); «Llamigos», regia di Pablo Vazquez e produzione di Ton Roosendaal con il team Blender (CC BY 3.0). Crediti completi nel NOTICE e nelle fonti. Nessuna affiliazione o approvazione.",
    alt:"Schermata TV della serie Caminandes: in alto il pulsante Play S1:E2; nella fila dei tre episodi, il secondo è evidenziato con l’etichetta Next Up.",
    observation:"L’episodio proposto è indicato sia nel pulsante di riproduzione sia nella fila di episodi. Il numero nel pulsante permette di anticipare cosa partirà prima di scegliere.",
    limits:"La schermata fissa documenta uno stato evidenziato, non l’uso da telecomando o tastiera, il passaggio del focus, il movimento o la versione attuale.",
    published:"https://github.com/seluce/OcenFin",
    source:"https://github.com/seluce/OcenFin/blob/52dcbae5293c0970ffc9637dfc746318a40ef7e9/docs/screenshots/series.webp",
    policy:"https://github.com/seluce/OcenFin/blob/52dcbae5293c0970ffc9637dfc746318a40ef7e9/README.md#license",
    license:"CC BY-SA 3.0 Unported",
    licenseUrl:"https://creativecommons.org/licenses/by-sa/3.0/",
    treatment:"Ricodifica del WebP originale in PNG, pixel RGBA identici, senza ritagli né ridimensionamento. SHA-256 WebP: 634a8c585a0fb0a3670b7356bbb6856926fb5f2c61d739f1438a492cfdca5fab. La fonte attribuisce ritaglio o scala delle immagini Caminandes al suo autore. Licenza della cattura invariata.",
    width:1600,
    height:900,
    bytes:663718,
    sha256:"ba69c466075d6cf3cef911e747f4f18758a2a11b741cba669260555b18c4ad9b"
  },
  {
    "id": "odoo-tennis-resource-slot",
    "category": "appointments",
    "file": "odoo-tennis-resource-slot.png",
    "title": "Odoo Appointments",
    "state": "Scelta di data e orario · esempio di campo da tennis nel manuale 19.0",
    "author": "Odoo S.A. e collaboratori della documentazione",
    "credit": "Odoo S.A. e collaboratori della documentazione, manuale Appointments 19.0; contributo della schermata jero-odoo. Esempio del produttore, nessuna affiliazione.",
    "alt": "Nel calendario di aprile 2025 è evidenziato il giorno 7. A destra compare un unico orario, 4:00 PM; sotto è visibile il fuso America/New_York.",
    "observation": "Prima dei dettagli, il calendario affianca l’orario offerto al giorno selezionato. Il percorso in alto distingue la scelta corrente dal passaggio finale: una disponibilità non è una prenotazione confermata.",
    "limits": "Il campo da tennis è lo scenario del manuale, non un club identificato. La cattura non mostra incasso, conferma effettiva, posti rimasti, turni dello staff, uso da tastiera o resa mobile. Non prova qualità estetica superiore.",
    "published": "https://github.com/odoo/documentation/blob/913e1087e8fdabb149a56a92e42bfa101f9341e3/content/applications/productivity/appointments.rst",
    "source": "https://github.com/odoo/documentation/blob/913e1087e8fdabb149a56a92e42bfa101f9341e3/content/applications/productivity/appointments/pre-booking-example.png",
    "policy": "https://github.com/odoo/documentation/blob/913e1087e8fdabb149a56a92e42bfa101f9341e3/LICENSE",
    "license": "CC BY-SA 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
    "treatment": "PNG originale della documentazione, byte per byte; nessun ritaglio, ridisegno o ridimensionamento del file. La cattura conserva la licenza della documentazione.",
    "width": 768,
    "height": 544,
    "bytes": 24629,
    "sha256": "4cb9761fa1d3504e731afdb7f7bacb0bbc980915ab1073d0a3ccde36ab377197"
  }
].map(Object.freeze));

export function captureFiles(records){
  const files=new Map(), ids=new Set();
  for(const entry of records){
    const {id,file,category,width,height,bytes,sha256}=entry;
    if(typeof id!=='string'||typeof file!=='string'||typeof sha256!=='string'||!/^[a-z][a-z0-9-]{0,64}$/.test(id)||ids.has(id)||
       !/^[a-z][a-z0-9-]{0,64}\.png$/.test(file)||files.has(file)||
       !Object.hasOwn(categories,category)||!Number.isSafeInteger(bytes)||bytes<24||bytes>2_000_000||
       ![width,height].every(x=>Number.isSafeInteger(x)&&x>0&&x<=8192)||
       !/^[a-f0-9]{64}$/.test(sha256)) throw Error('Catalogo delle catture non valido');
    for(const k of ['title','state','author','credit','alt','observation','limits','license']){
      if(typeof entry[k]!=='string'||!entry[k].trim())throw Error('Descrizione incompleta');
    }
    if(Object.hasOwn(entry,'treatment')&&(typeof entry.treatment!=='string'||!entry.treatment.trim()))throw Error('Modifica non descritta');
    for(const k of ['source','published','policy','licenseUrl']){
      const u=new URL(entry[k]);
      if(u.protocol!=='https:'||u.username||u.password)throw Error('Fonte non valida');
    }
    ids.add(id);files.set(file,entry);
  }
  return files;
}
