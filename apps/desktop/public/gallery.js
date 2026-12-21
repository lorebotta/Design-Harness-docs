import {browseLibrary,methodPicker,dimensions,referenceRole} from './library.js';
const views={desktop:'Desktop',mobile:'Mobile',interior:'Interno',interaction:'Interazione'};
const ord=n=>String(n+1).padStart(2,'0');

const auditImpacts=Object.freeze({critical:'Critica',serious:'Grave',moderate:'Moderata',minor:'Lieve'});
const auditLabels=Object.freeze({
 'label-content-name-mismatch':['L’etichetta visibile non coincide con il nome accessibile.','Includi nel nome accessibile le parole mostrate sul controllo; aggiungi il contesto dopo di esse.'],
 'button-name':['Un pulsante non ha un nome accessibile.','Dagli un testo visibile o un nome accessibile che descriva l’azione.'],
 'link-name':['Un link non ha un nome accessibile.','Usa un testo che dica dove porta il link.'],
 'image-alt':['Manca il testo alternativo di un’immagine.','Descrivi le immagini informative; per quelle decorative indica che non vanno annunciate.'],
 'color-contrast':['Il contrasto del testo può essere insufficiente.','Aumenta la differenza tra testo e sfondo; ricontrolla anche al focus.']
});
export function openingAccessibilityNotes(technical,step,findings){
 if(technical!=='FAIL'||step)return null;
 const missing=['Dettaglio del controllo automatico non disponibile per questa vista.'];
 if(!Array.isArray(findings)||findings.length>32)return missing;
 if(!findings.length)return ['Nessuna violazione automatica segnalata in questa vista iniziale. Il verdetto della versione non cambia.'];
 const rules=new Set();
 const notes=[];
 for(const finding of findings){
  const {rule,impact,count}=finding||{};
  if(typeof rule!=='string'||!/^[a-z0-9-]{1,64}$/.test(rule)||rules.has(rule)||
   !Object.hasOwn(auditImpacts,impact)||!Number.isInteger(count)||count<1||count>10000)return missing;
  rules.add(rule);
  const known=Object.hasOwn(auditLabels,rule)?auditLabels[rule]:null;
  notes.push(auditImpacts[impact]+' · '+count+(count===1?' elemento':' elementi')+' · '+
   (known?known.join(' '):'Regola '+rule+'. Verifica i controlli in questa vista prima di richiedere una revisione.'));
 }
 return notes;
}
export function explorationError(code){
 switch(code){
  case 'CODEX_TRIAL_ONLY':return 'Codex è abilitato solo nella prova sintetica con il piano ChatGPT.';
  case 'CODEX_PLAN_UNAVAILABLE':return 'La quota inclusa non è confermata. Prova interrotta.';
  case 'CODEX_CANCELLED':return 'Prova Codex interrotta. Verifica consenso, rete e limite di tempo.';
  case 'CODEX_MODEL_CHANGED':case 'CODEX_MODEL_UNAVAILABLE':return 'Il client non conferma GPT-6.2 Sol high. Prova interrotta.';
  case 'DUPLICATE_FRAME':return 'La nuova vista ripete una schermata già salvata. Serve uno stato diverso prima della scelta.';
  case 'EXTERNAL_RESOURCE':return 'Il sito richiama un indirizzo esterno. Usa solo i file locali autorizzati.';
  case 'DYNAMIC_RESOURCE':return 'Non è possibile verificare un percorso creato dal codice. Indica il file direttamente nel documento.';
  case 'INVALID_CSS_RESOURCE':return 'Il foglio di stile contiene una risorsa che il programma non riesce a verificare.';
  case 'INVALID_SCRIPT_RESOURCE':return 'Il programma non riesce a verificare i riferimenti dello script.';
  case 'STATIC_PREVIEW_OPEN':return 'La pagina usa risorse o contenuti incompatibili con l’anteprima isolata.';
  case 'INVALID_IMPLEMENTATION':case 'IMPLEMENTATION_FAILED':return 'Il documento ricevuto non ha superato la preparazione del sito.';
  case 'EXPLORATION_RUNNING':return 'Regia in corso. Attendi la fine o ferma la prova.';
  case 'EXPLORATION_INTERRUPTED':return 'Esplorazione interrotta. I risultati già salvati restano disponibili. Nessuna chiamata riparte automaticamente.';
  case 'EXPLORATION_LEASE_UNAVAILABLE':return 'Il controllo della sessione non è disponibile. Puoi consultare tavole e versioni già salvate. Le nuove attività restano bloccate.';
  case 'EXPLORATION_WORKER_UNCONFIRMED':return 'Non è possibile confermare che il motore si sia fermato. I risultati salvati restano disponibili; non partiranno nuove chiamate.';
  case 'EXPLORATION_INACTIVE':return 'Questa prova è già terminata. Aggiorna la vista.';
  case 'CPU_WORKER_MISSING':return 'Il motore locale per Windows non è disponibile.';
  case 'QWEN_UNAVAILABLE':return 'Il pacchetto locale Qwen3-VL e llama.cpp per Windows non è disponibile.';
  case 'QWEN_INTEGRITY':return 'Il modello, il proiettore visivo o il programma locale sono cambiati. Esecuzione bloccata.';
  case 'MODEL_UNAVAILABLE':case 'VISION_UNAVAILABLE':return 'Il modello locale richiesto non è disponibile.';
  case 'LOCAL_INVALID_DIRECTION':return 'Il modello non ha prodotto una direzione valida.';
  case 'LOCAL_INVALID_ANSWER':case 'LOCAL_PROTOCOL':case 'CPU_INVALID_RESPONSE':return 'Il motore ha restituito una risposta non valida.';
  case 'STUDY_BUDGET':case 'CALL_LIMIT':case 'TURN_LIMIT':case 'COST_LIMIT':return 'I limiti della sessione non consentono questa prova. Riduci il numero di proposte.';
  case 'WORKER_TIMEOUT':case 'TIME_LIMIT':return 'Il tempo previsto per la prova è esaurito o supera il limite della sessione.';
  case 'LOCAL_CONTEXT_LIMIT':case 'TOKEN_LIMIT':return 'Il testo o le immagini superano il limite del modello o della sessione.';
  case 'INFERENCE_FAILED':case 'CPU_WORKER_FAILED':case 'LOCAL_EXPLORATION_FAILED':return 'Il motore non ha completato la prova.';
 }
}

// Group membership comes from the studio. Preserve arrival order within and
// between groups even if two families were merged by a later comparison.
function galleryOrder(boards,groups=[],frame='desktop'){
 const membership=new Map(groups.flatMap(ids=>ids.map(id=>[id,ids])));
 const families=new Map();
 boards.forEach(({id},index)=>{
  const group=membership.get(id)??id;
  if(!families.has(group))families.set(group,[]);
  families.get(group).push(index);
 });
 return [...families.values()].flatMap((indices,group)=>{
  let seen=0;
  return indices.map((index,variant)=>{
  const number=ord(group);
  const label='Direzione '+number+(indices.length>1?' · Variante '+(variant+1)+' di '+indices.length:'');
  const short=number+(indices.length>1?'.'+(variant+1):'');
  // Keep the original label when the first available view is a later variant.
  return {index,rank:boards[index].frames[frame]?seen++:Number.MAX_SAFE_INTEGER,label,short};
  });
 }).sort((a,b)=>a.rank-b.rank);
}

export function createGallery(root,{el,btn,show,field,action,sessionDialog,siteDialog,toast}){
 let key,doc,send,reload,frame,mode,pair,queue=Promise.resolve();
 let library,returnMode,libraryPanel,localScope;
 let inspected,viewport,compareVersions,step,previewSite;
 let drawnSession,drawnRound;
 let openingCapture=false,unavailableCapture=false;
 // A late preview failure must never pull someone away from a view or control they chose.
 for(const type of ['focusin','pointerdown','keydown','click']){
  root.addEventListener(type,()=>{openingCapture=false;},true);
 }
 const running=()=>doc?.explorations?.at(-1)?.status==='running';
 const uncertain=()=>!!doc?.recovery_notice;
 const libraryBlocked=()=>running()&&!uncertain();
 const editable=()=>!running()&&!uncertain();
 const images=new Map();
 function render(session,value,request,refresh,readLibrary,isCurrent){
  // Refresh all project-scoped controls. Only the already open editorial
  // view may be replayed, and only across an unchanged scope and policy.
  const samePolicy=!!doc&&!!value&&doc.project_id&&doc.project_id===value.project_id&&
    doc.session_id&&doc.session_id===value.session_id&&session===key&&
    Number.isSafeInteger(doc.round)&&doc.round===value.round&&doc.state===value.state&&
    doc.chosen===value.chosen&&doc.library_revision===value.library_revision&&
    doc.recovery_notice===value.recovery_notice&&running()===(value.explorations?.at(-1)?.status==='running');
  if(doc?.library_revision!==value?.library_revision)images.clear();
  else if((samePolicy&&doc.revision===value.revision&&JSON.stringify(doc.versions)===JSON.stringify(value.versions))||
    (!doc&&!value&&session===key))return;
  library=readLibrary;localScope=isCurrent;
  const libraryRefresh=mode==='library'&&libraryPanel?{
   published:samePolicy?libraryPanel.snapshotPublished():null,
   focus:root.contains(document.activeElement),scrollTop:root.scrollTop
  }:null;
  if(libraryRefresh)libraryPanel.dispose(null);else libraryPanel?.dispose();
  libraryPanel=null;
  root.hidden=!value;
  const entering=!!value&&(session!==key||!doc);
  if(!value||session!==key||doc?.round!==value.round||(!doc?.boards.length&&mode!=='library')){
   openingCapture=false;unavailableCapture=false;
   images.clear();frame='desktop';mode='gallery';pair=null;root.scrollTop=0;
  }
  if(session!==key||doc?.active_version!==value?.active_version){
   openingCapture=false;unavailableCapture=false;
   inspected=value?.active_version;viewport=null;compareVersions=false;step=undefined;
  }
  if(entering&&value.state==='review'&&value.boards.length&&value.chosen&&value.active_version){
   const active=value.versions?.find(v=>v.run_id===value.active_version);
   if(active?.technical){
    if(active.captures?.[0]){mode='versions';openingCapture={shot:active.captures[0].sha256};}
    else unavailableCapture=true;
   }
  }
  key=session;doc=value;send=request;reload=refresh;
  if(!doc){root.replaceChildren();return;}
  if(mode==='library'&&libraryBlocked())mode='research';
  draw(libraryRefresh);
 }
 function openLibrary(){mountLibrary();}
 function mountLibrary(refresh=null){
  openingCapture=false;
  if(libraryBlocked()){toast(explorationError('EXPLORATION_RUNNING'));return;}
  libraryPanel?.dispose();libraryPanel=null;
  if(mode!=='library')returnMode=mode;
  mode='library';root.hidden=false;
  const back=()=>{
   libraryPanel?.dispose();libraryPanel=null;
   mode=returnMode;
   if(doc){draw();root.focus();}
   else{root.replaceChildren();root.hidden=true;root.parentElement.focus();}
  };
  const save=send,current=doc;
  const study=current&&!current.chosen&&editable()?async command=>{
   mode='research';
   try{await save({...command,revision:current.revision});}
   catch(error){mode='library';throw error;}
   root.scrollTop=0;root.focus();
  }:null;
  const scope=localScope;
  const localBrief=study&&scope?{snapshot:current,current:()=>scope()&&editable()?doc:null}:null;
  libraryPanel=browseLibrary(root,library,study,back,{el,control,zoom,field,show,toast,recovery:uncertain(),localBrief});
  const restored=refresh?.published?libraryPanel.restorePublished(refresh.published):null;
  root.scrollTop=restored?refresh.scrollTop:0;
  if(!refresh||refresh.focus&&!restored?.focused)root.focus({preventScroll:true});
 }
 function control(label,fn,cls='quiet',name=label){
  const b=btn(label,fn,cls);
  b.setAttribute('aria-label',name);
  return b;
 }
 function switcher(labels,active,change,cls){
  const strip=el('div',cls);
  for(const [id,title] of Object.entries(labels)){
   const b=control(title,()=>{change(id);draw();},'');
   b.setAttribute('aria-pressed',String(id===active));strip.append(b);
  }
  return strip;
 }
 function draw(libraryRefresh=null){
  previewSite=undefined;
  if(mode==='library'){mountLibrary(libraryRefresh);return;}
  const {boards,chosen,revision,round}=doc;
  // The workspace polls while a keyboard user may be inspecting a card.
  // Titles are not unique; never move focus to a different candidate or project.
  const sameSeries=drawnSession===key&&drawnRound===round;
  const active=sameSeries&&root.contains(document.activeElement)?document.activeElement:null;
  const focusedBoard=active?.closest('article[data-board-id]')?.dataset.boardId;
  const before=active?.getAttribute('aria-label'),summary=active?.matches('.folio-detail > summary');
  const openBoards=sameSeries?new Set([...root.querySelectorAll('article[data-board-id] .folio-detail[open]')]
   .map(d=>d.closest('article').dataset.boardId)):new Set();
  drawnSession=key;drawnRound=round;
  const previous=root.scrollTop;
  const save=send;
  const update=command=>save({...command,revision});
  const research=!boards.length||mode==='research',review=mode==='versions';
  const head=el('header','folio-head'),title=el('div');
  title.append(el('div','folio-edition','Serie '+ord(round-1)),el('h1','',research?'Ricerca visiva':review?'Versioni':'Direzioni visive'));
  title.lastChild.id='gallery-title';
  const options=el('div','folio-options');
  const open=id=>{if(id==='versions')unavailableCapture=false;mode=id;draw();root.scrollTop=0;root.focus();};
  if(research||review){
   if(boards.length)options.append(control('Torna alle tavole',()=>open('gallery')));
  }else{
   options.append(control('Brief e ricerca',()=>open('research')));
   if(doc.versions?.length)options.append(control('Versioni',()=>open('versions'),'primary'));
  }
  options.append(control('Aggiorna',reload,'secondary'));
  head.append(title,options);
  root.replaceChildren(head);
  if(mode==='gallery'&&unavailableCapture){
   const status=el('p','folio-hint','La cattura della versione attiva non è verificabile. Le tavole restano consultabili.');
   status.setAttribute('role','status');root.append(status);
  }
  const notice=doc.recovery_notice&&explorationError(doc.recovery_notice);
  if(notice){
   const status=el('p','folio-hint',notice);
   status.setAttribute('role','status');root.append(status);
  }
  const run=doc.explorations?.at(-1);
  if(run)root.append(...explorationStatus(run));
  if(research)researchView(update);
  else if(review)versionView(update);
  else{
   if(chosen){
    const selected=boards.find(b=>b.id===chosen);
    const status=el('p','folio-choice','Direzione scelta · '+selected.title);
    status.setAttribute('role','status');root.append(status);
   }
   const bar=el('div','folio-tools');
   const modes={gallery:'Galleria'};
   if(boards.length>=2)modes.compare='Confronta';
   bar.append(switcher(modes,mode,id=>mode=id,'folio-modes'),
    switcher(views,frame,id=>frame=id,'folio-views'));
   root.append(bar);
   const comparing=mode==='compare',grid=el('div',comparing?'folio-grid pair':'folio-grid');
   grid.dataset.frame=frame;
   const grouped=doc.direction_groups?.some(ids=>ids.length>1);
   if(grouped){
    const hint=el('p','folio-hint');
    hint.append(el('strong','',doc.direction_groups.length===1?'Direzione 01 · '+boards.length+' varianti':doc.direction_groups.length+' direzioni · '+boards.length+' tavole'),
     'Le varianti di ogni gruppo contano come una sola direzione.');
    if(!chosen&&doc.direction_groups.length===1)hint.append(' ',control('Apri la ricerca',()=>open('research'),'folio-link'),' per esplorare un’alternativa.');
    root.append(hint);
   }
   const order=galleryOrder(boards,doc.direction_groups,frame);
   if(comparing&&(!pair||pair.some(i=>!boards[i]))){
    // Compare different families first. Keep an explicit pair when switching views.
    const first=order[0];
    const group=doc.direction_groups?.find(ids=>ids.includes(boards[first.index].id))||[boards[first.index].id];
    pair=[first.index,(order.find(item=>!group.includes(boards[item.index].id))||order[1]).index];
   }
   const list=comparing?pair.map(i=>order.find(item=>item.index===i)):order;
   for(const [slot,{index,label:caption}] of list.entries()){
    const article=el('article');
    article.dataset.boardId=boards[index].id;
    article.setAttribute('aria-label',caption+' · '+boards[index].title);
    if(comparing){
     const label=slot?'Tavola destra':'Tavola sinistra';
     const picker=el('select');picker.setAttribute('aria-label',label);
     order.forEach(({index:i,short})=>{
      const opt=el('option','',short+'   '+boards[i].title);opt.value=i;
      opt.disabled=pair[1-slot]===i;picker.append(opt);
     });
     picker.value=index;
     picker.onchange=()=>{pair[slot]=Number(picker.value);draw();};
     article.append(picker);
    }
    card(article,boards[index],caption,update);
    if(openBoards.has(boards[index].id))article.querySelector('.folio-detail').open=true;
    grid.append(article);
   }
   const foot=el('footer','folio-foot');
   foot.append(control('Rifiuta tutte',()=>show('Rifiuta tutte le tavole',[
    el('p','','La serie resterà in cronologia. Si riaprirà la ricerca senza una direzione scelta.'),
    field('Cosa deve cambiare?','reason','textarea','',{required:true,max:1024})
   ],'Rifiuta la serie',d=>update({action:'reject_all',reason:d.reason.trim()}))));
   root.append(grid);
   if(comparing&&!running())contrast(boards[pair[0]],boards[pair[1]],update);
   if(editable())root.append(foot);
  }
  root.scrollTop=previous;
  if(before||summary){
   const scope=focusedBoard?[...root.querySelectorAll('article[data-board-id]')].find(a=>a.dataset.boardId===focusedBoard):root;
   const target=summary?scope?.querySelector('.folio-detail > summary'):
    [...scope?.querySelectorAll('[aria-label]')??[]].find(e=>e.getAttribute('aria-label')===before);
   (target??root).focus({preventScroll:true});
  }
 }
 function contrast(a,b,update){
  const matches=(item,left,right)=>item.first===left.id&&item.second===right.id&&
   item.first_sha256===left.frames.desktop.sha256&&item.second_sha256===right.frames.desktop.sha256;
  const saved=doc.contrasts?.find(item=>matches(item,a,b)||matches(item,b,a));
  if(doc.chosen&&!saved)return;
  const panel=el('section','folio-contrast');
  const titles={distinct:'Direzioni diverse',variant:'Varianti della stessa direzione'};
  const own=saved?.author==='user'?saved:null;
  if(saved){
   const details=el('details','folio-detail');
   details.append(el('summary','',own?'Il tuo confronto · '+titles[saved.verdict]:'Parere dell’agente'));
   const ordered=saved.first===a.id?[a,b]:[b,a];
   details.append(el('h3','',ordered.map(item=>item.title).join(' → ')));
   if(!own)details.append(el('p','',titles[saved.verdict]));
   details.append(el('h3','','Osservazione'),el('p','',saved.evidence),el('h3','','Effetto'),el('p','',saved.effect));
   if(saved.next_question)details.append(el('h3','','Prossima domanda'),el('p','',saved.next_question));
   panel.append(details);
  }else panel.append(el('span','note','Nessun confronto salvato per queste tavole.'));
  if(!doc.chosen)panel.append(el('p','note','Il confronto descrive le differenze: non assegna una preferenza e non seleziona nessuna tavola.'));
  if(editable()&&!own&&!doc.chosen)panel.append(control('Chiedi un parere locale',()=>{
   const time=field('Secondi per il confronto','seconds','number',360,{required:true});
   Object.assign(time.querySelector('input'),{min:1,max:900});
   show('Parere sul confronto',[
    el('p','',a.title+' e '+b.title),
    el('p','note','Le due tavole desktop e il brief saranno esaminati da Qwen3-VL 4B su questo computer. Una chiamata, fino a 512 token di risposta. Il modello può raggruppare le varianti. La scelta resta tua.'),
    el('p','note','Occorre il pacchetto locale per Windows. L’isolamento di sistema non è garantito.'),time
   ],'Chiedi parere',d=>{
    action(()=>update({action:'explore',review:[a.id,b.id],engine:'qwen3_vl',max_calls:1,max_studies:0,max_new_tokens:512,max_seconds:+d.seconds}));
   });
  },'secondary'));
  if(editable()&&!doc.chosen)panel.append(control(own?'Modifica confronto':'Valuta la coppia',()=>{
   const verdict=field('Come vedi le due tavole?','verdict','select',own?.verdict||'',{
    required:true,items:[['','Scegli una risposta'],...Object.entries(titles)]
   });
   const question=field('Quale domanda vuoi esplorare?','next_question','textarea',own?.next_question||'',{max:1024});
   const choice=verdict.querySelector('select');
   choice.onchange=()=>{
    question.hidden=choice.value!=='variant';
    question.querySelector('textarea').required=!question.hidden;
   };
   choice.onchange();
   const [first,second]=own?.first===b.id?[b,a]:[a,b];
   show('Confronto fra le tavole',[
    el('p','',first.title+' e '+second.title+'. '+(saved?'Il tuo giudizio sostituirà quello salvato.':'Il confronto vale per tutte le viste.')),
    verdict,field('Che cosa osservi?','evidence','textarea',own?.evidence||'',{required:true,max:1024}),
    field('Quale effetto ha?','effect','textarea',own?.effect||'',{required:true,max:1024}),question
   ],'Salva confronto',d=>{
    const evidence=d.evidence.trim(),effect=d.effect.trim(),next_question=d.verdict==='variant'?d.next_question.trim():'';
    if(!evidence||!effect||d.verdict==='variant'&&!next_question)throw Error('Completa tutti i campi visibili.');
    return update({action:'contrast',assessment:{first:first.id,second:second.id,first_sha256:first.frames.desktop.sha256,
     second_sha256:second.frames.desktop.sha256,author:'user',verdict:d.verdict,evidence,effect,next_question}});
   });
  },'secondary'));
  root.append(panel);
 }
 function card(article,b,caption,update){
  const {title,id,frames,notes}=b,view=frame;
  const heading=el('div','folio-caption');
  heading.append(el('span','folio-number',caption),el('h2','',title));
  const favorite=control(b.favorite?'♥':'♡',()=>action(()=>update({action:'favorite',id,value:!b.favorite})),'folio-heart','Preferita · '+title);
  favorite.title=b.favorite?'Rimuovi dai preferiti':'Aggiungi ai preferiti';
  favorite.setAttribute('aria-pressed',String(b.favorite));if(editable())heading.append(favorite);
  const surface=el('div','folio-surface');
  const controls=el('div','folio-actions');
  article.append(surface,heading);
  if(frames[view]){
   picture(surface,b,view);
   if(editable())controls.append(control('Aggiungi nota',()=>show(title+' · '+views[view],[
    field('Nota per questa vista','text','textarea','',{required:true,max:1024})
   ],'Salva nota',d=>update({action:'note',id,frame:view,text:d.text.trim()})),'quiet','Aggiungi nota · '+title));
  }else{
   surface.append(el('p','',views[view]+' non disponibile'));
   if(!doc.chosen&&editable()&&view!=='desktop')controls.append(control('Componi '+views[view],()=>{
    const time=field('Secondi per la vista','seconds','number',600,{required:true});
    Object.assign(time.querySelector('input'),{min:1,max:900});
    show(title+' · '+views[view],[
     el('p','note','La tavola desktop e i materiali autorizzati di questo studio saranno esaminati da Qwen3-VL 4B su questo computer. Una chiamata, fino a 1536 token di risposta. La vista originale rimarrà intatta.'),
     el('p','note','Occorre il pacchetto locale per Windows. L’isolamento di sistema non è garantito.'),time
    ],'Componi vista',d=>{
     action(()=>update({action:'explore',extend:{id,frame:view},engine:'qwen3_vl',max_calls:1,max_studies:0,max_new_tokens:1536,max_seconds:+d.seconds}));
    });
   },'secondary','Componi '+views[view]+' · '+title));
  }
  const details=el('details','folio-detail');
  details.append(el('summary','','Dettagli'),el('p','folio-concept',b.concept),el('h3','','Da conservare'),el('p','',b.preserve),el('h3','','Comportamento'),el('p','',b.behavior));
  if(frames[view]){
   const receipt=doc.explorations?.flatMap(run=>run.receipts).find(r=>r.status==='accepted'&&
    r.board_id===id&&r.frame===view&&r.frame_sha256===frames[view].sha256);
   const count=receipt?.attachments?.length||0;
   details.append(el('h3','','Origine · '+views[view]),el('p','',receipt?
    'Composta dall’harness · '+receipt.model+(receipt.effort?' · '+receipt.effort:'')+' · '+count+(count===1?' allegato':' allegati'):
    'Composizione senza ricevuta locale'));
  }
  for(const n of notes){
   const line=el('p','folio-note');line.append(el('strong','',views[n.frame]+' · '),document.createTextNode(n.text));article.append(line);
  }
  controls.prepend(details);
  const study=doc.studies.find(s=>s.id===b.study_id);
  for(const entry of b.observations||[]){
   const source=study?.sources.find(s=>s.id===entry.id);
   details.append(el('h3','','Riferimento'),el('p','',source?.title||source?.criterion||entry.id));
   if(source)details.append(el('small','',referenceRole(source.role)+(source.limits?' · Condizioni al momento dello studio: '+source.limits:'')));
   details.append(el('h3','','Dettaglio osservato'),el('p','',entry.detail),el('h3','','Decisione'),el('p','',entry.decision));
  }
  const missing=Object.keys(views).filter(k=>!frames[k]);
  if(doc.chosen===id)controls.append(el('strong','','Scelta'));
  else if(!doc.chosen&&editable()){
   if(missing.length)details.append(el('p','','Per la scelta mancano le viste '+missing.map(k=>views[k]).join(', ')+'.'));
   else if((doc.direction_groups?.length??doc.boards.length)<2&&!study?.sources.some(s=>s.role==='approved_mockup'))details.append(el('p','','Per scegliere serve una seconda direzione.'));
   else controls.append(control('Scegli',()=>show('Scegli «'+title+'»?',[
    el('p','','Solo questa direzione passerà allo sviluppo. La scelta non modifica i file del progetto.')
   ],'Conferma scelta',()=>update({action:'choose',id})),'secondary','Scegli '+title));
  }
  article.append(controls);
 }
 function picture(surface,b,view){
  const meta=b.frames[view],label=b.title+' · '+views[view],request=send;
  const button=control('Caricamento…',()=>zoom(label,button.querySelector('img')),'folio-image','Ingrandisci '+label);
  button.disabled=true;surface.append(button);
  const cached=images.get(meta.sha256);
  if(cached){const img=cached.cloneNode();img.alt=label;button.replaceChildren(img);button.disabled=false;return;}
  // A single outstanding read avoids queuing large PNG replies against the vault lock.
  queue=queue.then(async()=>{
   if(!surface.isConnected)return;
   const picture=await request({action:'picture',id:b.id,frame:view});
   if(!surface.isConnected)return;
   if(picture.sha256&&picture.sha256!==meta.sha256)throw Error();
   const img=el('img');img.alt=label;img.src='data:image/png;base64,'+picture.png;
   await img.decode();
   if(img.naturalWidth!==meta.width||img.naturalHeight!==meta.height)throw Error();
   if(!surface.isConnected)return;
   images.set(meta.sha256,img);
   if(images.size>6)images.delete(images.keys().next().value);
   button.replaceChildren(img);button.disabled=false;
  }).catch(()=>{
   surface.replaceChildren(control('Riprova il caricamento',()=>{surface.replaceChildren();picture(surface,b,view);},'secondary'));
  });
 }
 function zoom(label,original){
  const dialog=el('dialog','folio-zoom'),bar=el('div','folio-zoom-head'),scroll=el('div','folio-scroll');
  const img=original.cloneNode();
  dialog.setAttribute('aria-label',label);
  scroll.tabIndex=0;
  const size=el('output');
  let scale=1;
  function set(value){
   scale=value;img.classList.toggle('fit',!value);
   img.style.width=value?Math.round(original.naturalWidth*value)+'px':'';
   size.textContent=value?Math.round(100*scale)+'%':'Adatta';
  }
  bar.append(el('h2','',label),control('Adatta',()=>set(0)),control('−',()=>set(Math.max(.25,(scale||1)-.25)),'secondary','Riduci'),size,
   control('+',()=>set(Math.min(3,(scale||1)+.25)),'secondary','Aumenta'),control('Chiudi',()=>dialog.close(),'secondary'));
  scroll.append(img);dialog.append(bar,scroll);root.append(dialog);
  dialog.onclose=()=>dialog.remove();dialog.showModal();set(1);scroll.focus();
 }
 function versionView(update){
  const {versions,active_version:active}=doc;
  const no=id=>ord(versions.findIndex(v=>v.run_id===id));
  const version=versions.find(v=>v.run_id===inspected);
  const parent=versions.find(v=>v.run_id===version.parent);
  const current=inspected===active,run_id=version.run_id;
  const bar=el('div','review-actions'),grid=el('div','review-images'),decisions=el('div','review-actions');
  const picker=el('select');picker.setAttribute('aria-label','Versione da esaminare');
  for(const item of versions){
   const opt=el('option','','Versione '+no(item.run_id));opt.value=item.run_id;picker.append(opt);
  }
  picker.value=run_id;
  picker.onchange=()=>{inspected=picker.value;compareVersions=false;draw();};
  bar.append(picker,el('span','','Versione attiva · '+no(active)));
  const judgments=el('div','review-results');
  judgments.append(el('strong','','Verifica tecnica · '+(version.technical||'In attesa di esito')),
   el('span','','Giudizio professionale · '+(version.professional||'Nessun giudizio')),
   el('span','','Gusto personale · '+(version.personal||'Nessun giudizio')));
  // Legacy receipts identify the HTML entry, not changes to a separate stylesheet.
  const unambiguousEntry=typeof version.board_id==='string'&&version.board_id&&
   typeof version.sha256==='string'&&/^[a-f0-9]{64}$/.test(version.sha256)&&
   versions.filter(v=>v.board_id===version.board_id&&v.sha256===version.sha256).length===1;
  const receipts=unambiguousEntry?(doc.explorations??[]).flatMap(run=>run.receipts??[]).filter(r=>
   r?.status==='accepted'&&['developer','reviser'].includes(r.role)&&r.board_id===version.board_id&&r.entry_sha256===version.sha256):[];
  const developer=receipts.length===1?receipts[0]:null;
  if(typeof developer?.model==='string'&&developer.model.trim()){
   const label=developer.role==='reviser'?'Revisione':'Sviluppo';
   const effort=typeof developer.effort==='string'&&developer.effort.trim()?' · '+developer.effort:'';
   judgments.append(el('span','',label+' dell’harness · '+developer.model+effort));
  }
  root.append(bar,judgments,grid,decisions);
  const initial=version.captures.find(c=>c.viewport===viewport)||version.captures[0];
  if(!initial){grid.append(el('p','','Nessuna cattura disponibile per questa versione.'));return;}
  viewport=initial.viewport;
  const sizes=el('select');sizes.setAttribute('aria-label','Dimensioni della cattura');
  for(const shot of version.captures){
   const opt=el('option','',shot.viewport.replace('x',' × '));opt.value=shot.viewport;sizes.append(opt);
  }
  sizes.value=viewport;sizes.onchange=()=>{viewport=sizes.value;compareVersions=false;draw();};
  bar.append(sizes);
  const checkpoint=(v,n)=>v.checkpoints?.find(c=>c.viewport===viewport&&c.step===n);
  if(doc.step_count){
   const steps=el('select');steps.setAttribute('aria-label','Passaggio del piano');
   steps.add(new Option('Vista iniziale',''));
   for(let i=1;i<=doc.step_count;i++)steps.add(new Option('Passo '+i+(checkpoint(version,i)?' · salvato':''),i));
   steps.value=step??'';
   steps.onchange=()=>{step=Number(steps.value)||undefined;compareVersions=false;draw();};
   bar.append(steps);
  }
  const cap=step?checkpoint(version,step):initial;
  if(!cap){
   const status=el('p','','La cattura riproduce il piano fino al passo '+step+' sulla copia privata.');
   status.setAttribute('role','status');
   grid.append(status);
   if(version.technical&&editable()){
    const observe=control('Osserva passo '+step,()=>action(async()=>{
     observe.disabled=true;
     status.textContent='Riproduzione in corso…';
     try{await update({action:'observe',run_id,viewport,step});}
     catch(error){status.textContent='Impossibile salvare la cattura.';observe.disabled=false;throw error;}
    }),'primary');
    decisions.append(observe);
   }
   return;
  }
  const previous=parent&&(step?checkpoint(parent,step):parent.captures.find(c=>c.viewport===viewport));
  const before=previous?.state===cap.state&&previous.route===cap.route&&previous.final_route_sha256===cap.final_route_sha256&&previous;
  const selected=!step&&version.board_id===doc.chosen&&doc.boards.find(b=>b.id===doc.chosen);
  const frame=selected&&['desktop','mobile'].find(key=>{
   const view=selected.frames[key];
   return view?.sha256&&view.width+'x'+view.height===viewport;
  });
  const toggle=(mode,label)=>bar.append(control(compareVersions===mode?'Solo questa versione':label,()=>{
   compareVersions=compareVersions===mode?false:mode;draw();
  },'secondary'));
  if(frame)toggle('board','Confronta con la tavola');
  if(before)toggle('previous','Confronta con la precedente');
  const d=version.diagnosis;
  if(d){
   const info=el('div','review-diagnosis');
   const heading=d.author==='agent'?'Diagnosi dell’agente':current&&doc.state==='revision_requested'?'Revisione richiesta':'Diagnosi registrata';
   info.append(el('h2','',heading),
    el('p','','Vista · '+d.viewport+(d.step?' · Passo '+d.step:'')),el('p','','Problema · '+d.problem),el('p','','Effetto · '+d.effect),el('p','','Da conservare · '+d.preserve));
   root.append(info);
  }
  const both=!!before&&compareVersions==='previous';
  const original=frame&&compareVersions==='board';
  const side=(v,shot,label)=>({v,shot,label:label+'Versione '+no(v.run_id)+(shot.step?' · Passo '+shot.step:'')});
  const sides=both?[side(parent,before,'Prima · '),side(version,cap,'Dopo · ')]:[side(version,cap,'')];
  const request=send;
  const loadImages=async()=>{
   grid.replaceChildren(el('p','','Caricamento delle catture…'));
   const command={action:both?'compare':'capture',run_id,viewport:cap.viewport,step:cap.step};
   // A passive refresh can redraw this grid before its first read has settled.
   const opening=!both&&!original&&!step&&openingCapture?.shot===cap.sha256&&openingCapture;
   const reply=await (opening?(opening.read??=request(command)):request(command));
   if(!grid.isConnected)return;
   const content=document.createDocumentFragment();
   const add=async(raw,label,notes=null)=>{
    const img=el('img');img.alt=label;img.src='data:image/png;base64,'+raw.png;
    await img.decode();
    if(img.naturalWidth+'x'+img.naturalHeight!==cap.viewport)throw Error();
    const panel=el('div'),image=control('',()=>zoom(label,img),'review-image','Ingrandisci '+label);
    image.append(img);
    panel.append(el('h2','',label),image);
    if(notes){
     const issue=el('section','review-diagnosis');
     const heading='Accessibilità automatica · vista iniziale · '+label+' · '+cap.viewport.replace('x',' × ');
     const list=el('ul');for(const note of notes)list.append(el('li','',note));
     issue.append(el('h3','',heading),list);panel.append(issue);
    }
    content.append(panel);
   };
   if(original){
    const raw=await request({action:'picture',id:selected.id,frame});
    if(raw.sha256!==selected.frames[frame].sha256)throw Error();
    await add(raw,'Tavola scelta · '+selected.title);
   }
   for(const [i,{v,shot,label}] of sides.entries()){
    const raw=both?(i?reply.after:reply.before):reply;
    if(raw.run_id!==v.run_id||['sha256','viewport','state','route','step','final_route_sha256'].some(k=>raw[k]!==shot[k]))throw Error();
    await add(raw,label,openingAccessibilityNotes(v.technical,shot.step,raw.opening_accessibility));
   }
   if(!grid.isConnected)return;
   openingCapture=false;unavailableCapture=false;
   grid.replaceChildren(content);
   decisions.append(el('span','',cap.route+' · '+cap.state));
   if(editable()&&current&&doc.state==='review'&&version.technical){
    decisions.append(control('Richiedi revisione',()=>show('Revisione · '+cap.viewport,[
     field('Problema','problem','textarea','',{required:true,max:1024}),
     field('Effetto','effect','textarea','',{required:true,max:1024}),
     field('Da conservare','preserve','textarea','',{required:true,max:1024})
    ],'Salva diagnosi',fields=>update({action:'diagnose',run_id,viewport:cap.viewport,step:cap.step,sha256:cap.sha256,...fields})),'primary'));
   }else if(!current&&editable()){
    decisions.append(control('Ripristina versione',()=>show('Ripristina la versione '+no(run_id),[
     el('p','','Cambia la versione attiva nello studio privato. I file del progetto restano invariati.'),
     field('Motivo del ripristino','reason','textarea','',{required:true,max:1024})
    ],'Conferma ripristino',d=>update({action:'restore',run_id,reason:d.reason.trim()})),'secondary'));
   }
  };
  const load=()=>loadImages().catch(()=>{
   if(!grid.isConnected)return;
   if(openingCapture&&mode==='versions'&&doc.active_version===run_id){
    openingCapture=false;unavailableCapture=true;mode='gallery';draw();return;
   }
   grid.replaceChildren(el('p','','Cattura non verificabile.'),control('Riprova',load));
  });
  load();
 }
 function authorizeMaterial(item,img,save){
  const form=el('div','site-form');
  form.append(img.cloneNode(),el('bdi','material-url',item.url));
  const logo=item.kind==='logo';
  const modify=field('Il permesso comprende modifiche locali alla foto','modify','checkbox');
  if(logo)form.append(el('strong','','Logo · Solo per intero, senza modifiche'));
  else{
   const type=field('Tipo verificato','kind','select','',{required:true,items:[['','Scegli il tipo'],['photo','Foto reale'],['logo','Logo originale, senza modifiche']]});
   modify.hidden=true;
   type.querySelector('select').onchange=e=>{
    modify.hidden=e.target.value!=='photo';
    modify.querySelector('input').checked=false;
   };
   form.append(type,modify);
  }
  form.append(
   field('Identificativo','id','text','',{required:true,max:64,help:'Lettere latine, numeri, trattini e trattini bassi. Il prefisso open- è riservato.'}),
   field('Luogo e soggetto','identification','textarea','',{required:true,max:1024}),
   field('Licenza o permesso','license','textarea','',{required:true,max:1024}),
   el('p','note','Il motore rileggerà questo file e ne importerà una copia privata per lo studio e il sito, con indicizzazione e analisi visiva locali. L’importazione non effettua invii a modelli o redistribuzione.'),
   field('Ho verificato che l’immagine è autentica e corrisponde al luogo o al marchio del progetto.','verified','checkbox',false,{required:true}),
   field('Ho i diritti per questi usi e li autorizzo.','rights','checkbox',false,{required:true}),
   field('I diritti comprendono anche l’analisi visiva con Codex su ChatGPT.','codex_vision','checkbox',false),
   el('p','note','Facoltativo. Registra la possibilità di mostrare al modello la copia di lavoro, il suo identificativo, la descrizione e le viste che la includono. Serve un consenso separato per ogni incarico. Il collegamento è disponibile solo per le prove di sviluppo.')
  );
  show('Autorizza uso',[form],'Rileggi e importa',async d=>{
   const kind=logo?'logo':d.kind,id=d.id.trim(),identification=d.identification.trim(),license=d.license.trim();
   if(!/^[a-zA-Z0-9_-]{1,64}$/.test(id)||id.startsWith('open-'))throw Error('Scegli un identificativo valido.');
   if(!identification||!license||!kind||!d.verified||!d.rights)throw Error('Completa le verifiche e il permesso d’uso.');
   await save({id,kind,identification,license,modify:kind==='photo'&&d.modify==='on',
    ...d.codex_vision==='on'&&{codex_vision:true}});
   toast('Materiale importato nella biblioteca privata.');
  });
 }
 function publicMaterials(update){
  const section=el('section','material-search'),head=el('div','material-heading');
  const required=doc.required_materials||[],reports=doc.surveys||[];
  const locked=!!(doc.boards.length||doc.studies.length);
  const search=()=>siteDialog((page,materials)=>update({action:'survey',page,confirm:true,...materials}),required,locked);
  head.append(el('h2','','Foto e logo'),control('Cerca sul sito',search,'secondary'));
  section.append(head);
  if(required.length){
   const names=types=>types.map(k=>k==='logo'?'Logo originale':'Foto reale').join(' e ');
   section.append(el('strong','','Obbligatori per il sito · '+names(required)));
   if(doc.missing_materials)section.append(el('p','note',doc.missing_materials.length?
    'Da autorizzare · '+names(doc.missing_materials):'Materiali disponibili per lo studio locale'));
  }
  if(!reports.length){
   section.append(el('p','note','Indica una pagina pubblica per cercare i materiali del progetto.'));
   return section;
  }
  section.append(el('p','note','Ogni anteprima contatta solo l’indirizzo indicato. Verifica il soggetto e i diritti prima dell’uso. Escludi i segnaposto.'));
  const sheet=el('section','material-sheet');
  sheet.setAttribute('aria-label','Anteprime da verificare');
  section.append(sheet);
  const labels=new Map([['photo','Possibile foto'],['logo','Logo'],['graphic','Grafica'],['unverified','Da verificare'],['placeholder','Segnaposto'],['social','Profilo social'],['review','Recensioni']]);
  const request=send,revision=doc.revision,candidates=[];
  function row(item,report,index,groups){
   const entry=el('article','material-entry');
   const label=item.kind==='unverified'&&item.via==='review'?'Immagine da recensione · Da verificare':
    item.kind==='unverified'&&item.via==='social'?'Immagine da post social · Da verificare':
    labels.get(item.kind)||'Riferimento';
   const url=el('bdi','material-url',item.url);
   url.id='material-'+index+'-'+report.items.indexOf(item);
   entry.append(el('h3','',label),url);
   if(!['logo','photo','graphic','unverified'].includes(item.kind)
      ||!/^https:\/\/[^/@?#\s\\]+\/[^?#\\\s]*\.(?:jpe?g|png|webp)(?:\?v=[0-9a-f]{1,20})?$/i.test(item.url))return entry;
   const subject={report:report.sha256,page:report.page,url:item.url,confirm:true};
   const result=el('div','material-preview');
   const preview=control('Richiedi anteprima',()=>action(inspect),'secondary');
   async function inspect(){
    if(preview.hidden||preview.disabled)return;
    preview.disabled=true;preview.textContent='Lettura in corso…';
    try{
     const {png,width,height,sha256}=await request({action:'inspect_material',revision,...subject});
     if(!entry.isConnected)return;
     if(!/^[a-f0-9]{64}$/.test(sha256)||!png.startsWith('iVBORw0KGgo'))throw Error('Immagine non verificabile.');
     const img=el('img');img.alt=label;img.src='data:image/png;base64,'+png;
     await img.decode();
     if(img.naturalWidth!==width||img.naturalHeight!==height)throw Error('Dimensioni non verificabili.');
     const enlarge=control('',()=>zoom(label,img),'material-image','Ingrandisci '+label);
     enlarge.append(img);
     const dimensions=width+' × '+height+' px';
     const jump=control('',()=>{
      reveal(entry);
      enlarge.focus();
      entry.scrollIntoView({block:'center'});
     },'material-thumb','Vai alla fonte · '+label+' · '+dimensions+' · '+new URL(item.url).hostname);
     const thumb=img.cloneNode();thumb.alt='';
     jump.append(thumb,el('span','',label),el('small','',dimensions));
     sheet.append(jump);
     let changed=false;
     const approve=control('Autorizza uso',()=>authorizeMaterial(item,img,async material=>{
      if(changed)throw Error('Richiedi una nuova anteprima.');
      try{await update({action:'accept_material',...subject,sha256,material});}
      catch(error){
       if(error.code==='MATERIAL_CHANGED'){changed=true;jump.remove();result.replaceChildren();preview.hidden=false;}
       throw error;
      }
     }),'secondary');
     preview.hidden=true;
     result.replaceChildren(enlarge,el('span','note',dimensions),approve);
    }finally{preview.disabled=false;preview.textContent='Richiedi anteprima';}
   }
   const origin=new URL(item.url).origin;
   if(['logo','photo','unverified'].includes(item.kind)){
    if(!groups.has(origin))groups.set(origin,[]);
    const batch=groups.get(origin);
    const candidate={entry,preview,inspect,item,report,origin};
    candidates.push(candidate);
    if(batch.length<6)batch.push(candidate);
   }
   preview.setAttribute('aria-describedby',url.id);
   entry.append(preview,result);
   return entry;
  }
  function reveal(entry){
   for(let node=entry.parentElement;node&&node!==section;node=node.parentElement){
    if(node.tagName==='DETAILS')node.open=true;
   }
  }
  function previewGroup(panel,batch,host,automatic=false){
   const status=el('span','note');status.setAttribute('role','status');
   let stopped=false;
   const stop=control('Interrompi anteprime',()=>{stopped=true;stop.disabled=true;},'secondary');
   stop.hidden=true;
   const load=()=>action(async()=>{
    start.disabled=true;stop.hidden=false;stop.disabled=false;stopped=false;
    try{
     for(const [i,{inspect,entry}] of batch.entries()){
      if(!panel.isConnected||stopped)break;
      status.textContent='Anteprima '+(i+1)+' di '+batch.length;
      reveal(entry);
      try{await inspect();}catch(e){if(e.code!=='RESEARCH_UNAVAILABLE')throw e;}
     }
     const count=batch.filter(({preview})=>preview.hidden).length;
     status.textContent=stopped?'Caricamento interrotto':count===batch.length?count+' anteprime caricate':count+' di '+batch.length+' anteprime disponibili';
     start.hidden=count===batch.length;
    }catch(e){status.textContent='Caricamento interrotto';throw e;}
    finally{stop.hidden=true;start.disabled=false;}
   });
   const start=control('Mostra '+batch.length+' anteprime '+host,load,'secondary');
   const line=el('div','material-heading');line.append(start,stop,status);
   if(automatic){start.hidden=true;head.after(line);load();}
   return line;
  }
  // The consent is for this submission only. Never replay it at startup or
  // for a previous report, a different origin, or an external image host.
  previewSite=(page,before)=>{
   const origin=new URL(page).origin;
   const fresh=reports.slice(before).filter(r=>new URL(r.page).origin===origin);
   const perPage=fresh.map(r=>candidates.filter(c=>c.report===r&&c.origin===origin));
   const selected=new Map();
   const marks=perPage.flat().filter(c=>c.item.kind==='logo');
   const mark=marks.find(c=>['srcset','img'].includes(c.item.via))??marks[0];
   if(mark)selected.set(mark.item.url,mark);
   // A storefront may also display the host platform's brand. Keep the
   // organization's declared mark next to the one actually used in the page.
   const declared=marks.find(c=>c.item.via==='schema');
   if(declared)selected.set(declared.item.url,declared);
   // Visit each page before taking another image from the same page.
   const rows=perPage.map(group=>group.filter(c=>c.item.kind!=='logo'));
   for(let i=0;selected.size<6&&rows.some(row=>i<row.length);i++){
    for(const row of rows){
     const c=row[i];
     if(c&&!selected.has(c.item.url))selected.set(c.item.url,c);
     if(selected.size===6)break;
    }
   }
   if(selected.size)previewGroup(section,[...selected.values()],'dal sito',true);
   else head.after(el('p','note','Nessuna anteprima compatibile sullo stesso sito. Controlla i riferimenti esterni.'));
  };
  for(const [index,report] of [...reports].reverse().entries()){
   const panel=el(index?'details':'div','material-report');
   const source=el(index?'summary':'div','','Pagina esaminata · ');
   source.append(el('bdi','material-url',report.page));panel.append(source);
   for(const url of report.unavailable||[])panel.append(el('p','material-url','Pagina non disponibile · '+url));
   const groups=new Map();
   const primary=report.items.filter(i=>['photo','logo'].includes(i.kind));
   const other=report.items.filter(i=>!primary.includes(i));
   if(!primary.length)panel.append(el('p','note','La pagina non indica foto o loghi.'));
   panel.append(...primary.slice(0,4).map(item=>row(item,report,index,groups)));
   const rest=primary.slice(4).concat(other);
   if(rest.length){
    const more=el('details');
    more.append(el('summary','','Altri riferimenti · '+rest.length),...rest.map(item=>row(item,report,index,groups)));
    panel.append(more);
   }
   let after=source;
   for(const [origin,batch] of groups){
    if(batch.length<2)continue;
    const host=origin===new URL(report.page).origin?'dal sito':'da '+new URL(origin).hostname;
    const line=previewGroup(panel,batch,host);
    after.after(line);after=line;
   }
   section.append(panel);
  }
  return section;
 }
 function explorationStatus(run){
  const section=el('section','local-progress');
  const status={open:'Prova incompleta',cancelled:run.reserved_seconds?(doc.recovery_notice?'Arresto non confermato':'Arresto richiesto'):'Prova fermata',completed:'Prova terminata',running:doc.recovery_notice?'Stato non confermato':'In corso'}[run.status];
  const bar=el('div','local-state'),title=el('strong','',(run.request.engine==='codex_sol'?'Prova Codex':'Regia locale')+' · '+status);
  title.setAttribute('role','status');
  bar.append(title);
  if(run.status==='running'){
   const request=send;
   const stop=control('Ferma prova',()=>action(async()=>{
    stop.disabled=true;
    try{await request({action:'stop_exploration',id:run.id});}
    finally{stop.disabled=false;}
   }),'secondary');
   bar.classList.add('running');
   bar.append(stop);
  }
  const limits=run.request;
  const seconds=value=>Number.isSafeInteger(value)&&value>0?value:0;
  const held=seconds(run.reserved_seconds), measured=seconds(run.elapsed_seconds);
  section.append(el('span','',run.receipts.length+' di '+limits.max_calls+(limits.max_calls===1?' chiamata · ':' chiamate · ')+
   (measured?measured+' s misurati · ':'')+'limite '+limits.max_seconds+' s'));
  if(held)section.append(el('span','',held+' s accantonati nel budget · non sono tempo trascorso'));
  if(doc.explorations.length>1){
   const receipts=doc.explorations.flatMap(r=>r.receipts);
   const reported=receipts.filter(r=>Number.isSafeInteger(r.tokens));
   const tokens=reported.reduce((sum,r)=>sum+r.tokens,0);
   const elapsed=doc.explorations.reduce((sum,r)=>sum+seconds(r.elapsed_seconds),0);
   const charged=doc.explorations.reduce((sum,r)=>sum+Math.max(seconds(r.elapsed_seconds),seconds(r.reserved_seconds)),0);
   const time=doc.explorations.some(r=>seconds(r.reserved_seconds))?
    (elapsed?elapsed+' s misurati':'Tempo misurato non disponibile')+' · '+charged+' s conteggiati nel budget':
    elapsed+' s';
   section.append(el('span','','Sessione · '+receipts.length+(receipts.length===1?' chiamata · ':' chiamate · ')+time+' · '+tokens+' token registrati'+
    (reported.length===receipts.length?'':' · conteggio incompleto')));
  }
  if(!doc.recovery_notice&&(run.status==='open'||run.reason))section.append(el('p','',explorationError(run.reason)||'La prova si è interrotta. Verifica le chiamate registrate.'));
  if(run.receipts.length){
   const list=el('ol');
   const labels={reserved:'Prenotata',accepted:'Risposta accettata',rejected:'Risposta scartata',interrupted:'Interrotta'};
   for(const r of run.receipts){
    const images=Number.isInteger(r.images)?' · '+r.images+(r.images===1?' immagine':' immagini'):'';
    const usage=Number.isInteger(r.tokens)?' · '+r.tokens+' token':'';
    const role={director:'Regia',reviewer:'Confronto',author:'Tavola',extension:'Vista',developer:'Sviluppo',inspector:'Critica visiva',reviser:'Revisione'}[r.role];
    const verdicts={keep:r.assessment_version===2?' · Nessuna correzione motivata nella vista esaminata':' · Indicazione precedente non verificata',revise:' · Da rivedere',insufficient:' · Prove insufficienti'};
    const decision=r.role==='inspector'&&Object.hasOwn(verdicts,r.verdict)?verdicts[r.verdict]:'';
    const missing=r.role==='inspector'&&r.verdict==='insufficient'&&typeof r.missing==='string'?' · '+r.missing:'';
    list.append(el('li','',role+' · '+r.model+(r.effort?' · '+r.effort:'')+' · '+labels[r.status]+decision+missing+images+usage));
   }
   section.append(list);
  }
  return [bar,section];
 }
 function explorationButton(update,study){
  const label=study?'Componi questo studio':'Prova regia locale';
  const start=control(label,()=>{
   const form=el('div','site-form');
   const number=(label,name,value,max)=>{
    const row=field(label+' · 1–'+max,name,'number',value,{required:true});
    Object.assign(row.querySelector('input'),{min:1,max,step:1});
    return row;
   };
   const studies=number('Proposte massime','max_studies',2,5);
   const calls=el('output');
   const count=studies.querySelector('input');
   const calculate=()=>{calls.textContent=count.validity.valid?'Fino a '+(count.valueAsNumber+1)+' chiamate, inclusa la regia.':'Scegli da 1 a 5 proposte.';};
   count.oninput=calculate;calculate();
   const engine=field('Modello locale','engine','select','compact',{items:[
    ['compact','Qwen2.5-Coder-0.5B e SmolVLM-256M'],['qwen3_vl','Qwen3-VL 4B · llama.cpp']
   ]});
   const tokens=number('Token per risposta','max_new_tokens',512,512);
   engine.querySelector('select').onchange=e=>{
    const multimodal=e.target.value==='qwen3_vl';
    const max=multimodal?2048:512;
    Object.assign(tokens.querySelector('input'),{max,value:multimodal?1536:512});
    tokens.querySelector('span').textContent='Token per risposta · 1–'+max;
   };
   form.append(
    engine,el('p','note','Prova sperimentale su CPU per Windows. Qwen2.5-Coder-0.5B e SmolVLM-256M sono modelli piccoli, adatti alle prove di collegamento. Qwen3-VL 4B riceve anche le immagini nella composizione. Il pacchetto scelto deve essere già presente. Nessun download o passaggio a servizi a pagamento.'),
    el('p','note','Il motore elabora il brief e i riferimenti in locale, senza invii esterni. L’isolamento di sistema non è garantito. Usa preferibilmente dati sintetici.'),
    el('p','note','La prova impegna il computer e può terminare senza tavole valide. La qualità visiva resta da valutare.'),
    ...study?[el('strong','',study.question),el('p','note','Una chiamata per lo studio salvato. Fonti e ipotesi restano invariate.')]:[studies,calls],
    number('Tempo massimo in secondi','max_seconds',600,900),
    tokens
   );
   show('Regia locale',[form],'Avvia prova',d=>{
    start.disabled=true;
    start.textContent='Avvio in corso…';
    action(async()=>{
     const scope=study?{study_id:study.id,max_studies:1,max_calls:1}:{max_studies:+d.max_studies,max_calls:+d.max_studies+1};
     try{await update({action:'explore',...d.engine==='qwen3_vl'&&{engine:d.engine},...scope,max_seconds:+d.max_seconds,max_new_tokens:+d.max_new_tokens});}
     finally{start.disabled=false;start.textContent=label;}
    });
   });
  },'secondary');
  return start;
 }
 function sourceProvenance(source){
  const disclosure=el('details','folio-detail'),status=el('p','note');
  disclosure.append(el('summary','','Provenienza e diritti'),status);
  let generation=0;
  disclosure.ontoggle=async()=>{
   const token=++generation;
   status.replaceChildren();
   if(!disclosure.open)return;
   status.textContent='Verifica nella biblioteca locale…';
   try{
    const {sources}=await library({action:'list'});
    if(token!==generation||!disclosure.isConnected||!disclosure.open)return;
    const match=sources.find(s=>s.id===source.id&&s.role===source.role&&s.sha256===source.sha256&&s.permissions?.local);
    if(!match){status.textContent='La copia dello studio non corrisponde a un riferimento consultabile nella biblioteca attuale.';return;}
    const terms=[['Origine',match.origin],['Licenza dichiarata',match.material?.license||match.license],
     ['Visione Codex · stato attuale',match.material?.report_sha256&&(match.material.codex_vision?'Diritti dichiarati · serve il consenso per ogni incarico':'Invio nei nuovi incarichi non consentito')]];
    const recorded=terms.filter(([,v])=>v);
    status.replaceChildren();
    for(const [key,value] of recorded)status.append(el('span','',key+' · '+value));
    if(!recorded.length)status.textContent='Nessuna provenienza o licenza dichiarata in biblioteca.';
   }catch{
    if(token===generation&&disclosure.isConnected&&disclosure.open)status.textContent='Biblioteca non disponibile. Chiudi e riapri per riprovare.';
   }
  };
  return disclosure;
 }
 function researchView(update){
  const section=el('div','folio-research');
  const intro=el('div');
  intro.append(el('h2','','Obiettivo'),el('p','',doc.brief));
  if(!running()){
   if(!doc.chosen&&editable()){
    const start=explorationButton(update);
    if(doc.missing_materials?.length)start.disabled=true;
    intro.append(start);
   }
   intro.append(control('Esplora la biblioteca',openLibrary,'secondary'),control('Nuova sessione',sessionDialog));
  }
  const history=(doc.history||[]).filter(h=>h.boards);
  if(history.length){
   intro.append(el('h2','','Serie rifiutate'));
   for(const h of [...history].reverse()){
    const archived=el('details','folio-detail folio-archive');
    archived.append(el('summary','','Serie '+ord(h.round-1)+' · '+h.reason));
    // Read only the saved round. Archived boards are not actionable in this round.
    const list=el('ul');
    for(const b of h.boards){
     const item=el('li');
     item.append(el('strong','',b.title));
     if(b.id===h.chosen)item.append(' · Scelta prima del rifiuto');
     if(b.favorite)item.append(' · Contrassegnata come preferita');
     for(const n of b.notes||[])item.append(el('p','folio-note',(views[n.frame]||n.frame)+' · '+n.text));
     list.append(item);
    }
    archived.append(list);intro.append(archived);
   }
  }
  const main=el('div');
  if(editable())main.append(publicMaterials(update));
  if(!doc.chosen&&editable()){
   main.append(el('h2','','Cosa vuoi capire?'),el('p','','Scrivi una domanda e cerca un esempio nella raccolta locale del progetto.'));
   const form=el('form');
   const question=field('Domanda','question','text','',{required:true,max:1024,placeholder:'Come rendere chiara la scala di una stampa?'});
   const dimension=field('Cerca per','dimension','select','task',{items:dimensions});
   const terms=field('Parole chiave','query','text','',{required:true,max:1024,placeholder:'Scegliere il formato'});
   const submit=el('button','primary','Cerca nella raccolta');submit.type='submit';
   const methods=methodPicker(el,library);
   form.append(question,dimension,terms,methods.box,submit);
   form.onsubmit=e=>{
    e.preventDefault();
    const d=Object.fromEntries(new FormData(form));
    action(async()=>{
     if(!d.question.trim()||!d.query.trim())throw Error('Completa domanda e parole chiave.');
     await update({action:'research',question:d.question.trim(),query:{[d.dimension]:d.query.trim()},methods:methods.ids()});
    });
   };
   main.append(form);
  }
  if(doc.studies.length)main.append(el('h2','','Ricerche salvate'));
  for(const study of [...doc.studies].reverse()){
   const entry=el('section','folio-study');
   entry.append(el('h3','',study.question));
   if(study.intent)entry.append(el('p','',study.intent.opening),el('p','',study.intent.action));
   if(!study.sources.length)entry.append(el('p','','Nessun riferimento locale corrispondente.'));
   for(const source of study.sources){
    const row=el('div','folio-source');
    row.append(el('strong','',referenceRole(source.role)),el('p','',source.criterion||source.id));
    if(source.limits)row.append(el('small','','Condizioni al momento dello studio · '+source.limits));
    if(/^[a-f0-9]{64}$/.test(source.sha256))row.append(sourceProvenance(source));
    entry.append(row);
   }
   if(!doc.chosen&&editable()&&!study.text_only&&!doc.boards.some(b=>b.study_id===study.id))entry.append(explorationButton(update,study));
   main.append(entry);
  }
  section.append(intro,main);root.append(section);
 }
 return {render,openLibrary,refreshLibrary:()=>libraryPanel?.refresh(),clearLibraryCriterion:()=>libraryPanel?.clearCriterion(),previewSite:(page,before)=>previewSite?.(page,before)};
}
