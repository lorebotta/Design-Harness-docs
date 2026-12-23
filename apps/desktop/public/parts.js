// What the window says, apart from how it draws it. No DOM here: tested in Node.
export const CAPS={propose:8,delegate:1,realize:3,change:1};

let english=false;
/** One language for the whole window. Italian until `speak` is told otherwise. */
export const speak=language=>{english=language==='en';};
/** The two versions stay side by side, so neither can be forgotten. */
export const t=(italian,inEnglish)=>english?inEnglish:italian;

const errors={
  SESSION:['Questa finestra è scaduta. Chiudila e apri di nuovo Design Harness.',
    'This window has expired. Close it and open Design Harness again.'],
  ENGINE_UNAVAILABLE:['Il programma non si avvia. Installa di nuovo Design Harness.',
    'The program does not start. Install Design Harness again.'],
  ENGINE_TIMEOUT:['Il programma non ha risposto in tempo. Riprova tra poco.',
    'The program did not answer in time. Try again shortly.'],
  ENGINE_PROTOCOL:['La finestra e il programma sono di versioni diverse. Installa di nuovo Design Harness.',
    'The window and the program are different versions. Install Design Harness again.'],
  BUSY:['Sono in corso altre operazioni. Riprova tra poco.',
    'Other operations are in progress. Try again shortly.'],
  AUTH_REQUIRED:['Il programma della tua AI non risulta collegato al tuo account. Accedi e riprova.',
    'Your AI’s program is not signed in to your account. Sign in and try again.'],
  CODEX_CHATGPT_REQUIRED:['Codex deve essere collegato con il tuo account ChatGPT. Accedi e riprova.',
    'Codex must be signed in with your ChatGPT account. Sign in and try again.'],
  AUTH_METHOD_UNVERIFIED:['Non riesco a verificare con quale account è collegata la tua AI, quindi non invio nulla.',
    'I cannot check which account your AI is signed in with, so I send nothing.'],
  CLI_MISSING:['Il programma della tua AI non è installato su questo computer.',
    'Your AI’s program is not installed on this computer.'],
  CLI_INCOMPATIBLE:['La versione installata della tua AI non è compatibile. Aggiornala e riprova.',
    'The installed version of your AI’s program is not compatible. Update it and try again.'],
  CLI_START_FAILED:['La tua AI non si è avviata.',
    'Your AI did not start.'],
  QUOTA_EXHAUSTED:['Hai raggiunto il limite di utilizzo della tua AI. Riprova quando si rinnova.',
    'You have reached your AI’s usage limit. Try again when it renews.'],
  CODEX_PLAN_UNAVAILABLE:['Il tuo piano non ha abbastanza utilizzo residuo per questo lavoro.',
    'Your plan does not have enough usage left for this work.'],
  CODEX_MODEL_UNAVAILABLE:['Il modello indicato non è disponibile per il tuo account.',
    'That model is not available for your account.'],
  MODEL_UNAVAILABLE:['Il modello scelto non esiste o non è disponibile per il tuo account. Scegline un altro dall’elenco.',
    'The chosen model does not exist or is not available to your account. Choose another one from the list.'],
  PROVIDER_ERROR:['La tua AI ha rifiutato la richiesta. Riprova, oppure scegli un altro modello.',
    'Your AI refused the request. Try again, or choose another model.'],
  PROVIDER_TRANSIENT:['Il servizio della tua AI non è disponibile in questo momento. Riprova tra poco.',
    'Your AI’s service is not available right now. Try again shortly.'],
  INVALID_MODEL:['Il nome del modello non è valido.',
    'The model name is not valid.'],
  LOCAL_SERVICE_UNAVAILABLE:['Ollama non risponde. Avvialo e riprova.',
    'Ollama is not answering. Start it and try again.'],
  PROVIDER_TIMEOUT:['La tua AI non ha risposto in tempo.',
    'Your AI did not answer in time.'],
  REMOTE_NOT_ALLOWED:['L’invio alla tua AI è spento per questo progetto.',
    'Sending to your AI is switched off for this project.'],
  PUBLIC_PAGE_REQUIRED:['Scrivi un indirizzo pubblico completo, per esempio https://www.esempio.it.',
    'Enter a complete public address, for example https://www.example.com.'],
  PAGE_UNAVAILABLE:['Il sito non si apre o non risponde. Controlla l’indirizzo.',
    'The site does not open or does not answer. Check the address.'],
  RESEARCH_ROBOTS:['Il sito chiede ai programmi automatici di non leggerlo, quindi mi fermo.',
    'The site asks automatic programs not to read it, so I stop here.'],
  CAPTURE_TIMEOUT:['Il sito ha impiegato troppo tempo ad aprirsi.',
    'The site took too long to open.'],
  CAPTURE_FAILED:['Non sono riuscito a fotografare la pagina.',
    'I could not photograph the page.'],
  BROWSER_WORKER_NOT_BUILT:['Manca il browser di controllo. Esegui «design-harness doctor» per sapere cosa installare.',
    'The checking browser is missing. Run “design-harness doctor” to see what to install.'],
  NODE_MISSING:['Manca Node.js. Esegui «design-harness doctor» per sapere cosa installare.',
    'Node.js is missing. Run “design-harness doctor” to see what to install.'],
  CANCELLED:['Hai fermato il lavoro. Quello che era già pronto è rimasto.',
    'You stopped the work. Whatever was ready has been kept.'],
  OPEN_PROPOSALS:['Prima scegli o rifiuta le proposte già pronte.',
    'First choose or refuse the proposals that are ready.'],
  MORE_DIRECTIONS_REQUIRED:['Nessuna pagina ha superato i controlli. Prova una nuova serie.',
    'No page passed the checks. Try a new series.'],
  NOTHING_RECOMMENDED:['Guardandole di nuovo, nessuna proposta convince. Chiedi una nuova serie oppure scegli tu.',
    'On a second look no proposal is convincing. Ask for a new series or choose one yourself.'],
  ADVICE_REQUIRED:['Manca un parere su queste proposte: scegli tu.',
    'There is no opinion on these proposals: choose one yourself.'],
  PAGE_PROPOSAL_REQUIRED:['Questa proposta è un disegno di una versione precedente e non si può costruire. Chiedi una nuova serie.',
    'This proposal is a drawing from an earlier version and cannot be built. Ask for a new series.'],
  CORRECTION_INCOMPLETE:['La correzione non è riuscita, quindi ho tenuto la versione precedente.',
    'The correction did not work, so I kept the previous version.'],
  IMPLEMENTATION_FAILED:['La pagina costruita non supera i controlli di base. La proposta scelta è salva.',
    'The page that was built does not pass the basic checks. The proposal you chose is safe.'],
  INVENTED_FACT:['La pagina conteneva dati che non sono sul tuo sito, quindi l’ho scartata.',
    'The page contained facts that are not on your site, so I discarded it.'],
  TIME_LIMIT:['Il tempo massimo è finito. Quello che era già pronto è rimasto.',
    'The maximum time is over. Whatever was ready has been kept.'],
  CALL_LIMIT:['Il numero massimo di richieste è finito. Quello che era già pronto è rimasto.',
    'The maximum number of requests has been used. Whatever was ready has been kept.'],
  EXPLORATION_RUNNING:['Un lavoro è già in corso.',
    'Some work is already in progress.'],
  WORK_STILL_RUNNING:['Questo lavoro è ancora in corso. Fermalo, aspetta qualche secondo e riprova.',
    'This work is still running. Stop it, wait a few seconds and try again.'],
  REMOVAL_INCOMPLETE:['Il lavoro non è più nell’elenco, ma un altro programma teneva aperti alcuni suoi file. Li cancello alla prossima eliminazione.',
    'The work is no longer in the list, but another program was keeping some of its files open. I will delete them at the next deletion.'],
  EXPLORATION_INTERRUPTED:['Il lavoro si è interrotto. Quello che era già pronto è rimasto.',
    'The work was interrupted. Whatever was ready has been kept.'],
  EXPLORATION_WORKER_UNCONFIRMED:['Il lavoro precedente si è interrotto e non risponde. Riprova tra poco.',
    'The previous work was interrupted and is not answering. Try again shortly.'],
  STALE_STUDIO:['Qualcosa è cambiato nel frattempo. Ho aggiornato la pagina: riprova.',
    'Something changed in the meantime. I have updated the page: try again.'],
  PROJECT_BUSY:['Il progetto è occupato da un’altra operazione. Riprova tra poco.',
    'The project is busy with another operation. Try again shortly.'],
  CHECKS_IN_PROGRESS:['I controlli sono ancora in corso.',
    'The checks are still running.'],
  EXPORT_DESTINATION_MUST_BE_NEW:['La cartella esiste già. Riprova.',
    'The folder already exists. Try again.'],
  STUDIO_EXPORT_UNVERIFIED_FONT:['Questo sito usa un carattere senza una licenza verificata, quindi non posso consegnarlo.',
    'This site uses a typeface without a verified licence, so I cannot deliver it.'],
  INVALID_MEMORY_PREFERENCES:['Usa al massimo 12 righe diverse, brevi.',
    'Use at most 12 different, short lines.'],
  STALE_MEMORY_REVISION:['I gusti sono cambiati nel frattempo. Riapri la finestra.',
    'Your tastes changed in the meantime. Open the window again.']
};
export function explain(error){
  const code=typeof error==='string'?error:error?.code??'';
  if(Object.hasOwn(errors,code))return t(...errors[code]);
  const which=code||t('errore sconosciuto','unknown error');
  return t(`Qualcosa non è andato a buon fine (${which}). Quello che era già pronto è rimasto.`,`Something went wrong (${which}). Whatever was ready has been kept.`);
}

/** Levels to offer when the AI's program cannot say which ones it has. */
export const BASIC=['low','medium','high'];
/** A level this window has never heard of keeps the name its AI gives it. */
export const level=id=>({low:t('Basso','Low'),medium:t('Medio','Medium'),high:t('Alto','High'),xhigh:t('Molto alto','Very high'),max:t('Massimo','Maximum')})[id]??id[0].toUpperCase()+id.slice(1);

const steps={
  propose:[['site','Guardo il tuo sito com’è oggi','I look at your site as it is today'],['references','Guardo quattro siti di ottimi studi, scelti per il tuo mestiere','I look at four sites by excellent studios, picked for your trade'],['direction','Scrivo cinque idee e ne tengo tre','I write five ideas and keep three'],
    ['openings','Disegno le tre idee come pagine vere','I draw the three ideas as real pages'],['refine','Le riguardo accanto ai siti di riferimento e le ridisegno','I look at them beside the reference sites and redraw them'],['checks','Controllo testi, foto, contrasti e telefono','I check texts, photos, contrast and phone'],['critique','Le confronto alla cieca con l’originale','I compare them blind with the original']],
  delegate:[['critique','Le riguardo in ordine invertito','I look at them again in reverse order']],
  realize:[['develop','Costruisco la pagina completa','I build the complete page'],['checks','Controllo testi e materiali','I check texts and materials'],['verify','La provo a sei larghezze','I test it at six widths'],
    ['review','La riguardo da capo','I look at it afresh'],['revise','Correggo quello che non va','I correct what is wrong']]
};
/** Steps of the work in progress, each marked done, now or next. */
export function progress(doc){
  const step=doc.explorations?.at(-1)?.step??null;
  const action=doc.job?.running?doc.job.action:['develop','verify','review','revise'].includes(step)||doc.chosen?'realize':doc.boards?.length?'delegate':'propose';
  const rows=steps[action].filter(([id])=>id!=='site'||step==='site'||doc.atelier?.site||!doc.atelier);
  const at=Math.max(0,rows.findIndex(([id])=>id===step));
  return {action,rows:rows.map(([id,...label],i)=>({id,label:t(...label),state:i<at?'fatto':i===at?'in corso':'da fare'}))};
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
export const count=n=>new Intl.NumberFormat(t('it-IT','en-GB')).format(n);

/** Plain words for one failed automatic check, for example `flow-320`. */
export function check(id){
  const [,kind,width]=/^(.*?)-?(\d+)?$/.exec(id);
  const what={flow:t('i passi di prova non arrivano in fondo','the test steps do not reach the end'),
    'axe-auto':t('il controllo di accessibilità trova un problema serio','the accessibility check finds a serious problem'),
    'axe-reached':t('dopo i passi di prova l’accessibilità ha un problema serio','after the test steps accessibility has a serious problem'),
    render:t('qualcosa esce dal bordo, manca o dà errore','something runs off the edge, is missing or gives an error')}[kind];
  return what&&width?`${t('A','At')} ${width} px ${what}.`:t('La verifica non è arrivata in fondo.','The check did not reach the end.');
}
export const review=kind=>({
  kept:t('Riguardata da capo: non serviva correggere.','Looked at afresh: nothing needed correcting.'),
  corrected:t('Riguardata da capo e corretta una volta.','Looked at afresh and corrected once.'),
  restored:t('La correzione peggiorava la pagina, quindi ho tenuto la versione precedente.','The correction made the page worse, so I kept the previous version.'),
  unreviewed:t('La seconda occhiata non è riuscita: guardala con più attenzione.','The second look failed: check the page more carefully yourself.')
})[kind];
/** `esempio.it` is what people type; the engine wants the full address. */
export function address(text){
  const v=text.trim();if(!v)return null;
  let url;try{url=new URL(/^[a-z][a-z0-9+.-]*:/i.test(v)?v:'https://'+v);}catch{return undefined;}
  return ['http:','https:'].includes(url.protocol)&&url.hostname.includes('.')&&!url.username?url.href:undefined;
}
export const projectName=(url,brief)=>url?new URL(url).hostname.replace(/^www\./,''):brief.trim().split(/\s+/).slice(0,6).join(' ').slice(0,60);

/** One remembered taste, short enough for the engine (512 bytes, one line). */
export function taste(liked,reference){
  let text=`${liked?t('Mi piace','I like it'):t('Non fa per me','Not for me')}: ${reference.study} (${reference.url})`.replace(/\p{Cc}/gu,' ');
  while(new TextEncoder().encode(text).length>500)text=text.slice(0,-8).trimEnd();
  return text;
}
