// What the window says, apart from how it draws it. No DOM here: tested in Node.
export const CAPS={propose:8,delegate:1,realize:3,change:1};

const errors={
  AUTH_REQUIRED:'Il programma della tua AI non risulta collegato al tuo account. Accedi lì e riprova.',
  CODEX_CHATGPT_REQUIRED:'Codex deve essere collegato con il tuo account ChatGPT. Accedi da Codex e riprova.',
  AUTH_METHOD_UNVERIFIED:'Non riesco a verificare con quale account è collegata la tua AI, quindi non invio nulla.',
  CLI_MISSING:'Il programma della tua AI non è installato su questo computer.',
  CLI_INCOMPATIBLE:'La versione installata della tua AI non è compatibile. Aggiornala e riprova.',
  CLI_START_FAILED:'La tua AI non si è avviata.',
  QUOTA_EXHAUSTED:'Hai raggiunto il limite di utilizzo della tua AI. Riprova quando si rinnova.',
  CODEX_PLAN_UNAVAILABLE:'Il tuo piano non ha abbastanza utilizzo residuo per questo lavoro.',
  CODEX_MODEL_UNAVAILABLE:'Il modello indicato non è disponibile per il tuo account.',
  INVALID_MODEL:'Il nome del modello non è valido.',
  LOCAL_SERVICE_UNAVAILABLE:'Ollama non risponde. Avvialo e riprova.',
  PROVIDER_TIMEOUT:'La tua AI non ha risposto in tempo.',
  REMOTE_NOT_ALLOWED:'L’invio alla tua AI è spento per questo progetto.',
  PUBLIC_PAGE_REQUIRED:'Scrivi un indirizzo pubblico completo, per esempio https://www.esempio.it.',
  PAGE_UNAVAILABLE:'Il sito non si apre o non risponde. Controlla l’indirizzo.',
  RESEARCH_ROBOTS:'Il sito chiede ai programmi automatici di non leggerlo, quindi mi fermo.',
  CAPTURE_TIMEOUT:'Il sito ha impiegato troppo tempo ad aprirsi.',
  CAPTURE_FAILED:'Non sono riuscito a fotografare la pagina.',
  BROWSER_WORKER_NOT_BUILT:'Manca il browser di controllo. Esegui «design-harness doctor» per sapere cosa installare.',
  NODE_MISSING:'Manca Node.js. Esegui «design-harness doctor» per sapere cosa installare.',
  CANCELLED:'Hai fermato il lavoro. Quello che era già pronto è rimasto.',
  OPEN_PROPOSALS:'Prima scegli o rifiuta le proposte già pronte.',
  MORE_DIRECTIONS_REQUIRED:'Nessuna pagina ha superato i controlli. Prova una nuova serie.',
  NOTHING_RECOMMENDED:'Guardandole di nuovo, nessuna proposta convince. Chiedi una nuova serie oppure scegli tu.',
  ADVICE_REQUIRED:'Manca un parere su queste proposte: scegli tu.',
  PAGE_PROPOSAL_REQUIRED:'Questa proposta è un disegno di una versione precedente e non si può costruire. Chiedi una nuova serie.',
  CORRECTION_INCOMPLETE:'La correzione non è riuscita, quindi ho tenuto la versione precedente.',
  IMPLEMENTATION_FAILED:'La pagina costruita non supera i controlli di base. La proposta scelta è salva.',
  INVENTED_FACT:'La pagina conteneva dati che non sono sul tuo sito, quindi l’ho scartata.',
  TIME_LIMIT:'Il tempo massimo è finito. Quello che era già pronto è rimasto.',
  CALL_LIMIT:'Il numero massimo di richieste è finito. Quello che era già pronto è rimasto.',
  EXPLORATION_RUNNING:'Un lavoro è già in corso.',
  EXPLORATION_INTERRUPTED:'Il lavoro si è interrotto. Quello che era già pronto è rimasto.',
  EXPLORATION_WORKER_UNCONFIRMED:'Il lavoro precedente si è interrotto e non risponde. Riprova tra poco.',
  STALE_STUDIO:'Qualcosa è cambiato nel frattempo. Ho aggiornato la pagina: riprova.',
  PROJECT_BUSY:'Il progetto è occupato da un’altra operazione. Riprova tra poco.',
  CHECKS_IN_PROGRESS:'I controlli sono ancora in corso.',
  EXPORT_DESTINATION_MUST_BE_NEW:'La cartella esiste già. Riprova.',
  STUDIO_EXPORT_UNVERIFIED_FONT:'Questo sito usa un carattere senza una licenza verificata, quindi non posso consegnarlo.',
  INVALID_MEMORY_PREFERENCES:'Usa al massimo 12 righe diverse, brevi.',
  STALE_MEMORY_REVISION:'I gusti sono cambiati nel frattempo. Riapri la finestra.'
};
export function explain(error){
  const code=typeof error==='string'?error:error?.code??'';
  return Object.hasOwn(errors,code)?errors[code]:`Qualcosa non è andato a buon fine (${code||'errore sconosciuto'}). Quello che era già pronto è rimasto.`;
}

const steps={
  propose:[['site','Guardo il tuo sito com’è oggi'],['references','Guardo quattro siti di ottimi studi, scelti per il tuo mestiere'],['direction','Scrivo cinque idee e ne tengo tre'],
    ['openings','Disegno le tre idee come pagine vere'],['refine','Le riguardo accanto ai siti di riferimento e le ridisegno'],['checks','Controllo testi, foto, contrasti e telefono'],['critique','Le confronto alla cieca con l’originale']],
  delegate:[['critique','Le riguardo in ordine invertito']],
  realize:[['develop','Costruisco la pagina completa'],['checks','Controllo testi e materiali'],['verify','La provo a sei larghezze'],
    ['review','La riguardo da capo'],['revise','Correggo quello che non va']]
};
/** Steps of the work in progress, each marked done, now or next. */
export function progress(doc){
  const step=doc.explorations?.at(-1)?.step??null;
  const action=doc.job?.running?doc.job.action:['develop','verify','review','revise'].includes(step)||doc.chosen?'realize':doc.boards?.length?'delegate':'propose';
  const rows=steps[action].filter(([id])=>id!=='site'||step==='site'||doc.atelier?.site||!doc.atelier);
  const at=Math.max(0,rows.findIndex(([id])=>id===step));
  return {action,rows:rows.map(([id,label],i)=>({id,label,state:i<at?'fatto':i===at?'in corso':'da fare'}))};
}
export const running=doc=>!!doc&&(doc.job?.running===true||doc.explorations?.at(-1)?.status==='running');

/** The one thing the window should show for this piece of work. */
export function scene(doc){
  if(!doc)return 'start';
  if(running(doc))return 'work';
  if(doc.active_version)return 'site';
  if(doc.chosen)return 'chosen';
  return doc.boards?.length?'gallery':'ask';
}
/** Recommended first, then the critic's order, then whatever was not judged. */
export function ranked(doc){
  const views=doc.atelier?.advice?.views??[],advised=doc.atelier?.advice?.board_id;
  const place=b=>{if(b.id===advised)return -1;const i=views.findIndex(v=>v.board_id===b.id);return i<0?views.length:i;};
  return [...doc.boards].sort((a,b)=>place(a)-place(b)).map(b=>({...b,advised:b.id===advised,view:views.find(v=>v.board_id===b.id)??null}));
}
export function spent(doc){
  const all=(doc.explorations??[]).flatMap(e=>e.receipts??[]);
  return {calls:all.length,tokens:all.reduce((n,r)=>n+(Number(r.tokens)||0),0)};
}
export const count=n=>new Intl.NumberFormat('it-IT').format(n);

/** Plain words for one failed automatic check, for example `flow-320`. */
export function check(id){
  const [,kind,width]=/^(.*?)-?(\d+)?$/.exec(id);
  const what={flow:'i passi di prova non arrivano in fondo','axe-auto':'il controllo di accessibilità trova un problema serio','axe-reached':'dopo i passi di prova l’accessibilità ha un problema serio',render:'qualcosa esce dal bordo, manca o dà errore'}[kind];
  return what&&width?`A ${width} px ${what}.`:'La verifica non è arrivata in fondo.';
}
export const reviews={
  kept:'Riguardata da capo: non serviva correggere.',
  corrected:'Riguardata da capo e corretta una volta.',
  restored:'La correzione peggiorava la pagina, quindi ho tenuto la versione precedente.',
  unreviewed:'La seconda occhiata non è riuscita: guardala con più attenzione.'
};
/** `esempio.it` is what people type; the engine wants the full address. */
export function address(text){
  const v=text.trim();if(!v)return null;
  let url;try{url=new URL(/^[a-z][a-z0-9+.-]*:/i.test(v)?v:'https://'+v);}catch{return undefined;}
  return ['http:','https:'].includes(url.protocol)&&url.hostname.includes('.')&&!url.username?url.href:undefined;
}
export const projectName=(url,brief)=>url?new URL(url).hostname.replace(/^www\./,''):brief.trim().split(/\s+/).slice(0,6).join(' ').slice(0,60);

/** One remembered taste, short enough for the engine (512 bytes, one line). */
export function taste(liked,reference){
  let text=`${liked?'Mi piace':'Non fa per me'}: ${reference.study} (${reference.url})`.replace(/\p{Cc}/gu,' ');
  while(new TextEncoder().encode(text).length>500)text=text.slice(0,-8).trimEnd();
  return text;
}
