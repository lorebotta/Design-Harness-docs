// Local editorial retrieval, not source acquisition, selection for a project, or a model prompt.
import {captureFiles, categories} from './catalog.js';

// Labels may change; qualified identifiers and the hash of each pictured state are stable.
// A missing facet means 'not documented', including motion: one still is not an interaction test.
const terms = {
  'sector.audiovisual':['Audiovisivo','Audiovisual'],
  'sector.audiovisual.television':['Televisione','Television'],
  'sector.civic':['Servizi pubblici','Civic services'],
  'sector.civic.public-data':['Dati pubblici','Public data'],
  'sector.culture':['Cultura','Culture'],
  'sector.culture.editorial':['Editoria','Editorial publishing'],
  'sector.culture.interactive-stories':['Racconti interattivi','Interactive stories'],
  'sector.creative':['Produzione creativa','Creative production'],
  'sector.creative.tools':['Strumenti creativi','Creative tools'],
  "sector.sport":["Sport", "Sport"],
  "sector.sport.courts":["Campo da tennis", "Tennis court"],
  "task.choose-slot":["Scegliere un orario", "Choose a time slot"],
  "component.calendar":["Calendario", "Calendar"],
  "component.time-zone":["Fuso orario", "Time zone", "Timezone"],
  "actor.customer":["Cliente", "Customer"],
  "flow.slot-selection":["Scelta del giorno", "Date selection"],
  'surface.tv':['TV','TV'],
  'surface.web':['Web','Website'],
  'surface.desktop':['Applicazione desktop','Desktop application'],
  'flow.start':['Schermata iniziale','Start screen'],
  'flow.feedback':['Risposta a una scelta','Choice feedback'],
  'flow.empty':['Stato vuoto','Empty state'],
  'task.compare':['Confrontare dati','Compare data'],
  'task.scope':['Scegliere l’ambito','Choose a scope'],
  'component.episode-strip':['Fila di episodi','Episode strip'],
  'component.object-mask':['Maschera su oggetto','Object mask'],
  'component.scope-selector':['Selettore di ambito','Scope selector'],
  'layout.overlapping-panels':['Pannelli sovrapposti','Overlapping panels'],
  'layout.masthead':['Testata editoriale','Editorial masthead'],
  'layout.table':['Tabella','Table'],
  'layout.workspace':['Area di lavoro','Workspace'],
  'type.display':['Titolo di richiamo','Display typography']
};
// Claims refer to the attributed observation/state/alt already recorded for these exact images.
// Do not label professional quality, clickability, exact font family or an entire customer journey.
const classified = [
  ['we-become-what-we-behold','646dda3a08244dab6008538be530ddb400d95613e7178b00ea8609abd351cd88',['sector.culture.interactive-stories','surface.web','flow.start']],
  ['evolution-of-trust','94442b4db2b98723e198bcba1d6bdccb034314b110561b37adac23e5eaf2205a',['sector.culture.interactive-stories','surface.web','flow.feedback']],
  ['pulse-agencies','977a3f64843989297f03dce7305ac1da9d0302a93adaa6b11c347553a6defd5f',['sector.civic.public-data','surface.web','task.compare','layout.table']],
  ['analytics-usa','fcdf32fdc03efa218503b3e89725dc1345d84524c7012e4e9b948cfd0ee857cf',['sector.civic.public-data','surface.web','task.scope','component.scope-selector']],
  ['pdr-masthead-2012','69ea4d353d6731ce44340d1c6ed16913e8b9efb9c973fe99a9314840fd8319f5',['sector.culture.editorial','surface.web','layout.masthead','type.display']],
  ['godot-empty-editor','6efca3c91797d05e1bdfd4ddcc6a4076921b9e025624c6231dae9a05fde6ac9d',['sector.creative.tools','surface.desktop','layout.workspace','flow.empty']],
  ['kolesidis-portfolio-about','ccb0105f38b58cbaa9943ee4812b63d8cc9d568e7f5d9bca4f87bf56b04cda5a',['sector.creative','surface.web','layout.overlapping-panels']],
  ['lumen-raw-2-1-0-object-mask','d8e444919a2cddeb7eb8426f23a174c86da2336862ea59dca9666806e58be5ac',['sector.creative.tools','surface.desktop','layout.workspace','component.object-mask']],
  ['ocenfin-series-next-episode','ba69c466075d6cf3cef911e747f4f18758a2a11b741cba669260555b18c4ad9b',['sector.audiovisual.television','surface.tv','component.episode-strip']],
  ["odoo-tennis-resource-slot", "4cb9761fa1d3504e731afdb7f7bacb0bbc980915ab1073d0a3ccde36ab377197", ["sector.sport.courts", "surface.web", "task.choose-slot", "component.calendar", "component.time-zone", "actor.customer", "flow.slot-selection"]]
];
export const publishedTaxonomy = Object.freeze({version:1,
  terms:Object.freeze(Object.fromEntries(Object.entries(terms).map(([id,labels])=>[id,Object.freeze(labels)]))),
  captures:Object.freeze(classified.map(([id,sha256,terms])=>Object.freeze({id,sha256,kind:'published',terms:Object.freeze(terms)})))
});

const facets = new Set(['sector','task','surface','flow','component','layout','type','motion','actor']);
const dimensionOf = key => key.split('.')[0];
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const words = text => text.normalize('NFKD').toLowerCase().replace(/\p{M}+/gu,'').match(/[\p{L}\p{N}]+/gu) ?? [];
const invalid = () => { throw new Error('Classificazione delle schermate non valida'); };

// Accept only a reviewed, bundled catalog: this API is not an importer. It has no I/O, ranking,
// learning or transfer. Each result remains the original capture with exact credit and limits.
export function buildPublishedIndex(records, taxonomy) {
  captureFiles(records);
  if (!isRecord(taxonomy) || taxonomy.version !== 1 || !isRecord(taxonomy.terms) || !Array.isArray(taxonomy.captures)) invalid();
  const vocab = new Map(Object.entries(taxonomy.terms));
  for (const [id,labels] of vocab) {
    const dim=dimensionOf(id), split=id.split('.');
    if (!facets.has(dim) || !/^[a-z]+(?:\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*){1,2}$/.test(id) ||
      (split.length===3 && (dim!=='sector' || !vocab.has(split.slice(0,2).join('.')))) ||
      !Array.isArray(labels) || !labels.length || !labels.every(s=>typeof s==='string' && words(s).length)) invalid();
  }
  const approved=new Map(records.map(row=>[row.id,row]));
  for(const entry of records) if(Object.hasOwn(entry,'kind') && entry.kind!=='published') invalid();
  const byCapture=new Map();
  for(const record of taxonomy.captures){
    if(!isRecord(record) || record.kind!=='published' || !approved.has(record.id) ||
      approved.get(record.id).sha256!==record.sha256 || byCapture.has(record.id) ||
      !Array.isArray(record.terms) || new Set(record.terms).size!==record.terms.length) invalid();
    const own=new Set();
    for (const id of record.terms){
      if(!vocab.has(id)) invalid();
      own.add(id);
      if(id.split('.').length===3) own.add(id.slice(0,id.lastIndexOf('.')));
    }
    byCapture.set(record.id,own);
  }
  const indexed=records.map(entry=>{
    const tags=byCapture.get(entry.id)??new Set();
    // Do not tokenize caveats/credits/hypotheses: 'non prova del movimento' is not a motion reference.
    const text=[entry.title,categories[entry.category],...Array.from(tags,id=>vocab.get(id)).flat()];
    return {entry,tags,words:new Set(text.flatMap(words))};
  });
  return Object.freeze({
    search(query={}) {
      if(!isRecord(query) || Object.keys(query).some(k=>!['category','text','facets'].includes(k))) return [];
      const {category='',text='',facets:chosen={}}=query;
      if(typeof category!=='string' || (category!=='' && !Object.hasOwn(categories,category)) ||
        typeof text!=='string' || text.length>160 || !isRecord(chosen)) return [];
      const tokens=words(text);
      if(!tokens.length && text.trim()) return [];
      const groups=Object.entries(chosen);
      for(const [dim,ids] of groups){
        if(!facets.has(dim) || !Array.isArray(ids) || !ids.length ||
          ids.some(id=>!vocab.has(id) || dimensionOf(id)!==dim)) return [];
      }
      return indexed.filter(row=>(!category || category===row.entry.category) &&
        groups.every(([,ids])=>ids.some(id=>row.tags.has(id))) &&
        tokens.every(token=>row.words.has(token))).map(row=>row.entry);
    }
  });
}
