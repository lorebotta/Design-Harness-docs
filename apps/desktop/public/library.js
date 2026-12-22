import {publishedSection} from './published/view.js';
import {captures} from './published/catalog.js';

// These local notes are authored comparisons, not Sources, assets or instructions for an agent.
const noteVersion=1;
function localNote(label,id,capture,criterion,sha256){
 const matches=captures.filter(entry=>entry.id===id);
 return Object.freeze({label,id,capture,criterion,source:matches.length===1?matches[0]:null,
  stamp:Object.freeze({version:noteVersion,sha256})});
}
const localNotes=new Map([
 ['empty-editor',localNote('Orientarsi in un editor vuoto','godot-empty-editor',
  '6efca3c91797d05e1bdfd4ddcc6a4076921b9e025624c6231dae9a05fde6ac9d',
  'Si riconosce dove iniziare e si capisce perché non ci sono ancora proprietà da modificare?',
  '8dd3458dde2c92c5ca9886a589e2d77bf216fffaa0b954463a90040b31be9191')],
 ['slot-vs-booking',localNote('Distinguere disponibilità e conferma','odoo-tennis-resource-slot',
  '4cb9761fa1d3504e731afdb7f7bacb0bbc980915ab1073d0a3ccde36ab377197',
  'La schermata mostra giorno, orario e fuso. Quando il fuso può cambiare la scelta, è leggibile vicino all’orario? Dopo aver scelto l’orario, si capisce qual è il prossimo passo senza scambiarlo per una prenotazione confermata?',
  '72e1e2c5c4ca1d0b82b04e362ff0833fe62831064daebdf74c8ebbd849e0a17c')]
]);
export const localCriterionStamp=localNotes.get('empty-editor').stamp;
function noteContent({id,source,criterion}){
 return JSON.stringify([noteVersion,id,source.sha256,source.title,source.state,source.observation,source.limits,criterion]);
}
const validId=value=>typeof value==='string'&&value.length<=128&&/^[a-zA-Z0-9_-]+$/.test(value);
function comparisonScope(doc){
 if(!doc||!validId(doc.project_id)||!validId(doc.session_id)||!Number.isSafeInteger(doc.revision)||doc.revision<0||
    !Number.isSafeInteger(doc.round)||doc.round<1||doc.chosen||doc.recovery_notice||
    (doc.explorations!=null&&!Array.isArray(doc.explorations))||doc.explorations?.at(-1)?.status==='running')return null;
 return JSON.stringify([doc.project_id,doc.session_id,doc.revision,doc.round]);
}
async function reviewDigest(text){
 const buffer=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(buffer),b=>b.toString(16).padStart(2,'0')).join('');
}
export function localCriterionReview(current,hash=reviewDigest,snapshot=current()){
 const bound=comparisonScope(snapshot);let serial=0;
 return {
  clear(){serial++;},
  async run({task,approved,stamp}={}){
   const attempt=++serial;
   if(approved!==true)return {state:'denied'};
   if(!bound||comparisonScope(current())!==bound)return {state:'stale'};
   if(task==='other')return {state:'gap'};
   const note=localNotes.get(task);
   if(!note||stamp?.version!==note.stamp.version||stamp?.sha256!==note.stamp.sha256||
      !note.source||note.source.sha256!==note.capture)return {state:'unavailable'};
   let digest;
   try{digest=await hash(noteContent(note));}catch{return attempt===serial?{state:'unavailable'}:{state:'stale'};}
   const doc=current();
   if(attempt!==serial||comparisonScope(doc)!==bound)return {state:'stale'};
   if(digest!==note.stamp.sha256)return {state:'unavailable'};
   // Do not read the user's brief before explicit approval AND the final scope check.
   const brief=doc.brief;
   if(typeof brief!=='string'||!brief.trim())return {state:'gap'};
   const text=Array.from(brief.trim());
   return {state:'ready',brief:text.length>440?text.slice(0,440).join('')+'…':text.join(''),
    role:'Analogia, non esempio dello stesso progetto',
    title:note.source.title,sourceState:note.source.state,observation:note.source.observation,
    criterion:note.criterion,limit:note.source.limits};
  }
 };
}

export function localCriterionPanel({current,snapshot},{el,control,field}){
 const section=el('details','library-local-note');
 section.append(el('summary','','Una nota da confrontare col brief'));
 section.append(el('p','note','Una verifica di lettura per questa sessione. Non avvia uno studio e non invia né salva il brief o la nota.'));
 const task=field('Quale aspetto stai verificando?','library-local-note-task','select','',{items:[
  ['','Scegli un compito'],...[...localNotes].map(([id,note])=>[id,note.label]),['other','Un altro compito']
 ]});
 const select=task.querySelector('select');
 const output=el('div','library-local-note-result'),status=el('p','note');
 status.setAttribute('role','status');
 const check=control('Confronta col brief in locale',inspect,'secondary');
 const hide=control('Nascondi il confronto',()=>{clear();check.focus();},'quiet');
 const actions=el('div','library-local-note-actions');actions.append(check,hide);
 section.append(task,actions,status,output);
 let serial=0,pending=false;
 const review=localCriterionReview(current,undefined,snapshot);
 function clear(){
  serial++;review.clear();output.replaceChildren();status.textContent='';
  pending=false;check.disabled=!select.value;check.removeAttribute('aria-disabled');hide.hidden=true;
 }
 clear();
 async function inspect(){
  if(!section.open||!section.isConnected||!select.value||check.disabled||pending)return;
  clear();
  const attempt=serial;pending=true;check.setAttribute('aria-disabled','true');hide.hidden=false;
  status.textContent='Verifica della nota locale…';
  const answer=await review.run({task:select.value,approved:true,stamp:localNotes.get(select.value)?.stamp});
  if(attempt!==serial||!section.isConnected||!section.open)return;
  pending=false;check.removeAttribute('aria-disabled');
  if(answer.state==='ready'){
   const brief=el('div');
   brief.append(el('h3','','Brief della sessione (estratto)'),el('p','',answer.brief));
   output.append(brief,el('h3','',answer.title),el('p','note',answer.sourceState),el('p','',answer.observation),
    el('h3','','Domanda da portare alla prova'),el('p','',answer.criterion),el('p','note','Limite · '+answer.limit),
    el('p','note','Questa lettura non trasferisce il logo, la schermata o altri asset nel progetto.'));
   status.textContent=answer.role;
  }else if(answer.state==='gap'){
   status.textContent='Nessuna nota applicabile. Questa vista non cerca altri esempi e non crea una proposta.';
  }else if(answer.state==='stale'){
   status.textContent='La sessione è cambiata. Riapri la Biblioteca per riprovare.';
  }else{
   status.textContent='Nota non verificata. Non è stato mostrato il brief.';
  }
 }
 select.addEventListener('change',clear);
 section.addEventListener('toggle',()=>{if(!section.open)clear();});
 return {section,clear};
}

export const dimensions=[['task','Compito'],['content','Contenuto'],['behavior','Comportamento'],['relation','Relazione']];
const roles={inspiration:'Ispirazione',approved_mockup:'Mockup approvato',asset:'Materiale di progetto'};
export const referenceRole=role=>Object.hasOwn(roles,role)?roles[role]:'Ruolo non indicato';
// This describes only data from the current local List. The engine is still the
// authority on the selected source at the next explicit study request.
function localAnalysis(source){
 const p=source.permissions,m=source.material;
 if(!p||p.local!==true||!Object.hasOwn(roles,source.role))return {key:'unknown',label:'Permessi non verificabili.'};
 if(p.index===false)return {key:'consult',label:'Sola consultazione locale. Indicizzazione non consentita.'};
 if(p.vision===false)return {key:'consult',label:'Sola consultazione locale. Analisi visiva non consentita.'};
 if(m?.website===false)return {key:'consult',label:'Sola consultazione locale. Sito non autorizzato per questo materiale.'};
 if(p.index!==true||p.vision!==true||(m!=null&&m.website!==true))return {key:'unknown',label:'Permessi non verificabili.'};
 return {key:'recorded',label:'Permessi per analisi locale registrati.'};
}
function icon(d){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 const path=document.createElementNS(svg.namespaceURI,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 path.setAttribute('d',d);svg.append(path);return svg;
}

export function methodPicker(el,read){
 const box=el('details','method-picker');
 box.append(el('summary','','Criteri facoltativi'));
 let loaded=false;
 box.ontoggle=async()=>{
  if(loaded||!box.open)return;
  loaded=true;
  const message=el('p','','Caricamento…');box.append(message);
  try{
   const {methods}=await read({action:'methods'});
   message.remove();
   for(const method of methods){
    const row=el('div'),label=el('label'),check=el('input');
    check.type='checkbox';check.value=method.id;
    label.append(check,document.createTextNode(method.intent));
    const details=el('details');
    details.append(el('summary','','Criterio ed eccezioni'),el('p','',method.criterion),
     el('p','','Eccezioni · '+method.exceptions),el('p','','Verifica · '+method.check),el('small','',method.source));
    row.append(label,details);box.append(row);
   }
  }catch{message.textContent='Criteri non disponibili. Riapri per riprovare.';loaded=false;}
 };
 return {box,ids:()=>Array.from(box.querySelectorAll('input:checked'),input=>input.value)};
}

// Only used for a detail dialog’s local list read. A closed detail or changed
// project/session cannot receive an old success or an error from another scope.
export async function readLibraryForDetail(read,key,currentKey,currentEpoch,stillOpen){
 const at=currentEpoch(),stillCurrent=()=>currentKey()===key&&currentEpoch()===at&&stillOpen();
 if(!stillCurrent())return null;
 try{const answer=await read();return stillCurrent()?answer:null;}
 catch(e){if(stillCurrent())throw e;return null;}
}

function currentWebMaterial(source,rows){
 const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 if(!Array.isArray(rows)||!validId(source.client)||!validId(source.id)||source.role!=='asset'||
    !hash(source.sha256)||!hash(source.material.report_sha256))return null;
 const unique=id=>{
  const hits=rows.filter(s=>s?.id===id&&s.client===source.client);
  return hits.length===1?hits[0]:null;
 };
 const sameScope=(s,sha)=>s?.role===source.role&&s.sha256===sha&&
  s.permissions?.local===true&&s.permissions.external===false&&s.material?.report_sha256===source.material.report_sha256;
 const match=unique(source.id);
 if(!sameScope(match,source.sha256))return null;
 const link=source.derivation;
 if(link==null)return match.derivation==null?match.material:null;
 // A crop must still point to the exact original observed in this project,
 // and that original must still be a unique, locally consultable photo.
 const {parent_id,parent_sha256}=link;
 if(!validId(parent_id)||parent_id===source.id||!hash(parent_sha256)||
    match.derivation?.parent_id!==parent_id||match.derivation?.parent_sha256!==parent_sha256)return null;
 const parent=unique(parent_id);
 if(!sameScope(parent,parent_sha256)||parent.derivation!=null||
    parent.material.kind!=='photo'||parent.material.modify!==true||
    match.material.kind!=='photo'||match.material.modify!==true||
    parent.material.codex_vision!==match.material.codex_vision)return null;
 return match.material;
}

export async function refreshWebVision(source,label,read,stillOpen){
 if(!source.material?.report_sha256||!stillOpen())return;
 label.textContent='Verifica nella biblioteca locale…';
 const unknown='Non verificabile. Chiudi e riapri i dettagli per ricontrollare.';
 try{
  const result=await read({action:'list'},stillOpen);
  if(!stillOpen()||result===null)return;
  // Never infer permission or denial from a saved value or failed lookup.
  const m=currentWebMaterial(source,result?.sources);
  label.textContent=!m?unknown:m.codex_vision===true?'Diritti dichiarati · serve il consenso per ogni incarico':
   (!Object.hasOwn(m,'codex_vision')||m.codex_vision===false)?'Invio nei nuovi incarichi non consentito':unknown;
 }catch{if(stillOpen())label.textContent=unknown;}
}

export function browseLibrary(root,read,study,back,{el,control,zoom,field,show,toast,recovery=false,localBrief=null}){
 const nav=document.querySelector('#library-open');nav.setAttribute('aria-current','page');
 const head=el('header','library-head'),h1=el('h1','','Biblioteca');
 h1.id='gallery-title';
 const exit=control('Torna al lavoro',back,'library-back');
 exit.prepend(icon('M20 12H4m7-7-7 7 7 7'));
 const refresh=control('',load,'library-refresh','Aggiorna');
 refresh.title='Aggiorna';refresh.append(icon('M20 10a8 8 0 1 0-1.6 7M20 4v6h-6'));
 const count=el('span');count.setAttribute('role','status');
 head.append(h1,refresh,exit);
 const projectHead=el('div','library-project-head');projectHead.append(el('h2','','Riferimenti di progetto'),count);
 const search=el('form','library-search');
 const dimension=field('Cerca per','library-dimension','select','task',{items:dimensions});
 const terms=field('Cerca nelle note','library-query','text','',{max:1024,placeholder:'Cerca nelle note'});
 terms.prepend(icon('M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5'));
 const submit=el('button','primary','Cerca');submit.type='submit';
 const reset=control('',()=>{input.value='';filter.value='task';clearSearch();input.focus();},'library-reset','Azzera la ricerca');
 reset.title='Azzera la ricerca';reset.append(icon('M6 6l12 12M18 6 6 18'));reset.hidden=true;
 search.append(terms,reset,dimension,submit);
 const tools=el('div','library-tools'),list=el('div','library-list');
 if(!recovery)tools.append(search);
 const refinements=el('details','library-project-filters');
 refinements.append(el('summary','','Filtra i riferimenti di progetto'));
 const roleField=field('Ruolo','library-role-filter','select','',{items:[['','Tutti i ruoli'],...Object.entries(roles)]});
 const analysisField=field('Permessi per analisi locale','library-analysis-filter','select','',{items:[
  ['','Tutti gli stati'],['recorded','Registrati'],['consult','Sola consultazione'],['unknown','Non verificabili']
 ]});
 const roleMenu=roleField.querySelector('select'),analysisMenu=analysisField.querySelector('select');
 const resetRefinements=control('Azzera filtri dei riferimenti',()=>{
  roleMenu.value=analysisMenu.value='';paint();roleMenu.focus();
 },'secondary');
 refinements.append(roleField,analysisField,resetRefinements,
  el('p','note','Questi filtri valgono solo per i riferimenti di progetto. I permessi locali non autorizzano invii esterni.'));
 roleMenu.addEventListener('change',paint);analysisMenu.addEventListener('change',paint);
 const selected=new Map();
 let sources=[],currentRows=[],ready=false,appliedSearch=false,disposed=false,sequence=0,queue=Promise.resolve();
 const pending=new WeakMap();
 // A context re-read never inherits a thumbnail. Keep a small recent set
 // of validated image nodes so ordinary refinements do not reload them.
 const thumbnailLimit=12;
 let thumbnails=new Map();
 function clearThumbnails(){thumbnails.clear();thumbnails=new Map();}
 const observer=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
   if(!isIntersecting||!target.isConnected)continue;
   observer.unobserve(target);pending.get(target)();
  }
 },{root,rootMargin:'700px 0px'});
 const start=control('Studia selezione',startStudy,'primary');
 const chosen=el('span');chosen.setAttribute('role','status');
 if(recovery)tools.append(el('span','note','Puoi consultare i riferimenti o revocare la visione per i prossimi incarichi. Ricerca e nuove elaborazioni restano bloccate.'));
 else if(study){tools.append(chosen,start);start.disabled=true;}
 else tools.append(el('span','note','Per selezionare riferimenti, apri una sessione in fase di ricerca.'));
 const criterion=localBrief?localCriterionPanel(localBrief,{el,control,field}):null;
 const published=publishedSection();
 root.replaceChildren(head,published.section,...(criterion?[criterion.section]:[]),projectHead,tools,refinements,list);
 const input=terms.querySelector('input'),filter=dimension.querySelector('select');
 function updateSelection(){
  start.hidden=selected.size===0;start.disabled=start.hidden;
  chosen.textContent=selected.size?selected.size+' di 4 selezionati':'Scegli fino a 4 riferimenti';
 }
 function startStudy(){
  const picked=[...selected.values()];
  if(disposed||!study||!picked.length)return;
  const methods=methodPicker(el,read);
  const primary=picked[0];
  const key=input.value.trim()?filter.value:dimensions.find(([k])=>primary[k]?.trim())[0];
  const terms=input.value.trim()||primary[key];
  const order=el('ol','library-order');
  for(const s of picked)order.append(el('li','',s.title||s.criterion));
  show('Studia i riferimenti',[
   order,field('Domanda','question','textarea','',{required:true,max:1024,placeholder:'Quale dettaglio rende chiara la scala?'}),
   field('Cerca per','dimension','select',key,{items:dimensions}),
   field('Parole chiave','query','text',terms,{required:true,max:1024}),methods.box
  ],'Avvia studio',d=>{
   if(disposed||picked.some(ref=>selected.get(ref.id)!==ref))throw Error('I riferimenti sono cambiati. Riapri la selezione.');
   if(!d.question.trim()||!d.query.trim())throw Error('Completa domanda e parole chiave.');
   return study({action:'research',question:d.question.trim(),query:{[d.dimension]:d.query.trim()},
    methods:methods.ids(),source_ids:picked.map(s=>s.id)});
  });
 }
 function variant(source,image){
  const preview=el('canvas','variant-preview');
  preview.setAttribute('aria-label','Anteprima del ritaglio');
  const values=el('div','variant-fields');
  function number(title,name,value,min,max){
   const label=field(title,name,'number',value,{required:true}),input=label.querySelector('input');
   input.min=min;input.max=max;values.append(label);
   return input;
  }
  const w=image.naturalWidth,h=image.naturalHeight;
  const width=number('Larghezza in pixel','width',w,1,8192);
  const height=number('Altezza in pixel','height',h,1,8192);
  const x=number('Fuoco orizzontale (%)','focus_x',50,0,100);
  const y=number('Fuoco verticale (%)','focus_y',50,0,100);
  const light=number('Luce in percentuale','brightness',100,50,150);
  // Match the compositor's crop. Only allocate a small preview in the window.
  function update(){
   if([...values.querySelectorAll('input')].some(i=>!i.validity.valid)){preview.hidden=true;return;}
   const a=width.valueAsNumber,b=height.valueAsNumber,scale=Math.min(w/a,h/b);
   const sw=a*scale,sh=b*scale,ratio=Math.min(720/a,360/b,1);
   const offset=(full,used,focus)=>Math.max(0,Math.min(full-used,full*focus.valueAsNumber/100-used/2));
   preview.width=Math.max(1,Math.round(a*ratio));preview.height=Math.max(1,Math.round(b*ratio));
   const ctx=preview.getContext('2d');
   ctx.filter='brightness('+light.value+'%)';
   ctx.drawImage(image,offset(w,sw,x),offset(h,sh,y),sw,sh,0,0,preview.width,preview.height);
   preview.hidden=false;
  }
  values.oninput=update;update();
  const name=field('Nome della variante','id','text','',{max:124,required:true,help:'Lettere senza accenti, numeri, trattini e trattini bassi.'});
  const note=el('p','note','Originale di '+w+' × '+h+' px. Il fuoco va da sinistra a destra e dall’alto in basso. Ingrandire non recupera dettagli. La copia mantiene i permessi della foto.');
  let saving=false;
  show('Crea variante',[preview,note,name,values],'Salva copia',async data=>{
   if(saving)throw Error('Salvataggio in corso.');
   const id=data.id.trim();
   if(!/^[a-zA-Z0-9_-]{1,124}$/.test(id)||id.startsWith('open-'))throw Error('Usa un nome valido senza il prefisso open-.');
   if(sources.some(s=>s.id===id))throw Error('Questo nome è già in uso.');
   if(data.width*data.height>16_000_000)throw Error('Riduci la copia a un massimo di 16 milioni di pixel.');
   saving=true;
   try{
    await read({action:'derive',parent_id:source.id,id,width:+data.width,height:+data.height,
     focus_x:data.focus_x/100,focus_y:data.focus_y/100,brightness:+data.brightness});
    if(head.isConnected){await load();toast('Copia salvata in biblioteca.');}
   }finally{saving=false;}
  });
 }
 function item(s){
  const row=el('article'),caption=el('div','library-caption');
  const label=(s.title||s.criterion)+(s.derivation?' · '+s.id:''),author=[s.author,s.year].filter(Boolean).join(' · ');
  const image=control('Caricamento…',details,'library-image','Dettagli · '+label);
  image.setAttribute('aria-haspopup','dialog');
  image.disabled=true;
  const loadPicture=()=>{
   const page=thumbnails;
   const current=()=>!disposed&&page===thumbnails;
   queue=queue.then(async()=>{
    if(!current()||!row.isConnected)return;
    let img=page.get(s);
    if(!img){
     const picture=await read({action:'picture',id:s.id});
     if(!current())return;
     if(picture.sha256!==s.sha256)throw Error();
     img=el('img');img.alt=label;img.src='data:image/png;base64,'+picture.png;
     await img.decode();
     if(!current())return;
    }
    page.delete(s);page.set(s,img);
    if(page.size>thumbnailLimit)page.delete(page.keys().next().value);
    if(!row.isConnected)return;
    image.replaceChildren(img);image.disabled=false;
   }).catch(()=>{
    if(current()&&row.isConnected)image.replaceWith(control('Riprova il caricamento',e=>{e.currentTarget.replaceWith(image);loadPicture();},'secondary'));
   });
  };
  caption.append(el('h2','',label));
  if(author)caption.append(el('p','',author));
  const analysis=localAnalysis(s),eligible=analysis.key==='recorded';
  caption.append(el('p','note',referenceRole(s.role)),el('p','note',analysis.label));
  const select=control('',toggle,'library-select','Seleziona '+label);
  const detailSelect=control('',toggle,'secondary');
  function toggle(){
    if(disposed||!row.isConnected||!study||!eligible)return;
    if(selected.has(s.id))selected.delete(s.id);
    else if([...selected.values()].some(item=>item.sha256===s.sha256))return toast('Questa immagine è già nella selezione.');
    else if(selected.size<4)selected.set(s.id,s);
    else return toast('Seleziona al massimo quattro riferimenti.');
    sync();updateSelection();
  }
  function sync(){
   const active=selected.has(s.id);
   select.setAttribute('aria-pressed',String(active));
   select.replaceChildren(icon(active?'M4 12l5 5L20 6':'M5 12h14M12 5v14'));
   select.title=active?'Rimuovi dalla selezione':'Seleziona';
   detailSelect.textContent=select.title;detailSelect.setAttribute('aria-label',select.title);
  }
  function details(){
   const dialog=el('dialog','library-detail'),notes=el('section','library-notes');
   dialog.setAttribute('aria-label',label);
   const close=control('',()=>dialog.close(),'library-close','Chiudi dettagli');
   close.append(icon('M6 6l12 12M18 6 6 18'));close.autofocus=true;
   const enlarge=control('',()=>zoom(label,image.firstChild),'library-large','Ingrandisci '+label);
   enlarge.append(image.firstChild.cloneNode(),icon('M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6M7 10h6M10 7v6'));
   notes.append(el('div','library-role',roles[s.role]),el('h2','',label));
   if(author)notes.append(el('p','note',author));
   if(study&&eligible)notes.append(detailSelect);
   notes.append(el('p','note',analysis.label));
   if(s.title)notes.append(el('p','',s.criterion));
   const labels=el('dl');
   const m=s.material,d=s.derivation;
   if(!recovery&&s.role==='asset'&&m?.kind==='photo'&&m.modify&&!d){
    notes.append(control('Crea variante',()=>{dialog.close();variant(s,image.firstChild);},'secondary'));
   }
   const rights=m?['Sito','Modifica','Redistribuzione'].map((l,i)=>l+([m.website,m.modify,m.distribute][i]?' sì':' no')).join(' · '):'';
   for(const [term,value] of [[m?.report_sha256?'Condizioni registrate all’importazione':'Limiti',s.limits],['Provenienza',s.origin],['Licenza',m?.license||s.license],
    [m?.kind==='logo'?'Logo':'Foto',m?.identification],['Fonte',m?.metadata_url],['Permessi',rights],
    ['Derivato',d&&d.parent_id+' · '+d.width+' × '+d.height+' px · luce '+d.brightness+'%'],
    ...dimensions.map(([k,name])=>[name,s[k]])]){
    if(value)labels.append(el('dt','',term),el('dd','',value));
   }
   const vision=m?.report_sha256?el('dd'):null;
   if(vision){vision.setAttribute('role','status');labels.append(el('dt','','Visione Codex · verifica all’apertura'),vision);}
   notes.append(labels);dialog.append(close,enlarge,notes);root.append(dialog);
   dialog.onclose=()=>dialog.remove();dialog.showModal();
   if(vision)void refreshWebVision(s,vision,read,()=>dialog.open&&dialog.isConnected&&row.isConnected);
  }
  const material=s.material;
  if(material?.report_sha256&&material.codex_vision!==true)caption.append(el('p','note','Visione Codex non consentita'));
  if(s.role==='asset'&&!s.derivation&&material?.report_sha256&&material.codex_vision===true){
   // Revocation stays reachable even when the PNG failed to load.
   const revoke=control('Revoca visione Codex',()=>{
    let stale=false;
    show('Revoca visione Codex',[
     el('p','',label),
     el('p','','Per i prossimi incarichi, né questa immagine né le sue varianti potranno essere inviate a Codex. I file locali restano intatti. La revoca non ritira copie già inviate e non interrompe automaticamente incarichi già avviati.')
    ],'Conferma revoca',async()=>{
     if(stale)throw Error('Riapri il riferimento aggiornato prima di confermare.');
     try{await read({action:'revoke_codex_vision',id:s.id,sha256:s.sha256,confirm:true});}
     catch(error){
      if(error.code==='MATERIAL_CHANGED'){
       stale=true;
       throw Error('Il riferimento è cambiato. Chiudi questa finestra e controlla la voce aggiornata.');
      }
      throw error;
     }
    });
   },'quiet','Revoca visione Codex · '+label);
   caption.append(revoke);
  }
  if(study&&eligible){sync();caption.append(select);}
  row.append(image,caption);
  pending.set(image,loadPicture);observer.observe(image);
  return row;
 }
 function paint(){
  if(disposed||!ready)return;
  observer.disconnect();
  const rows=currentRows.filter(s=>(!roleMenu.value||s.role===roleMenu.value)&&
   (!analysisMenu.value||localAnalysis(s).key===analysisMenu.value));
  count.textContent=rows.length===1?'1 riferimento del progetto':rows.length+' riferimenti del progetto';
  list.replaceChildren(...rows.map(item));
  if(!rows.length){
   const onlyLocal=appliedSearch&&['consult','unknown'].includes(analysisMenu.value);
   const empty=onlyLocal?'La ricerca nelle note usa solo riferimenti con permessi per analisi locale. Azzera la ricerca per vedere i riferimenti in sola consultazione o con permessi non verificabili.':
    sources.length?'Nessun riferimento corrisponde. Rimuovi un filtro o azzera la ricerca.':
    'Non ci sono immagini consultabili. Chiedi all’agente di importare i riferimenti autorizzati per questo progetto.';
   list.append(el('p','note',empty));
  }
 }
 function clearSearch(){
  sequence++;clearThumbnails();currentRows=sources;appliedSearch=false;ready=true;reset.hidden=true;paint();
 }
 async function load(){
  criterion?.clear();
  const token=++sequence;
  observer.disconnect();clearThumbnails();
  input.value='';filter.value='task';reset.hidden=true;selected.clear();updateSelection();
  sources=[];currentRows=[];ready=false;appliedSearch=false;submit.disabled=true;
  count.textContent='Caricamento dei riferimenti di progetto…';list.replaceChildren();
  try{
   const result=await read({action:'list'});
   if(token!==sequence||!head.isConnected)return;
   sources=result.sources.filter(s=>Object.hasOwn(roles,s?.role)&&s?.permissions?.local===true);
   currentRows=sources;submit.disabled=false;ready=true;paint();
  }catch{if(token===sequence)count.textContent='Riferimenti di progetto non disponibili. Usa Aggiorna per riprovare.';}
 }
 search.onsubmit=async e=>{
  e.preventDefault();
  if(disposed||submit.disabled)return;
  const term=input.value.trim();
  if(!term)return clearSearch();
  reset.hidden=false;appliedSearch=true;ready=false;
  const token=++sequence;
  count.textContent='Ricerca…';
  // Pending responses never repopulate another project or override a clear.
  observer.disconnect();clearThumbnails();list.replaceChildren();
  try{
   const {matches}=await read({action:'search',query:{[filter.value]:term}});
   if(token!==sequence||!head.isConnected)return;
   const byId=new Map(sources.filter(s=>localAnalysis(s).key==='recorded').map(s=>[s.id,s]));
   currentRows=matches.filter(m=>byId.get(m.id)?.sha256===m.sha256).map(m=>byId.get(m.id));
   ready=true;paint();
  }catch{if(token===sequence)count.textContent='Ricerca non disponibile. Riprova.';}
 };
 load();
 return {refresh:load,clearCriterion:()=>criterion?.clear(),snapshotPublished:published.snapshot,restorePublished:published.restore,
  dispose:(fallback=root)=>{disposed=true;clearThumbnails();published.dispose(fallback);criterion?.clear();sequence++;observer.disconnect();nav.removeAttribute('aria-current');}};
}
