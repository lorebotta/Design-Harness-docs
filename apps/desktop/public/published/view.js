import {captures,categories} from './catalog.js';
import {buildPublishedIndex,publishedTaxonomy} from './query.js';
const publishedIndex=buildPublishedIndex(captures,publishedTaxonomy);
// Page before creating any image node. No image requests occur while merely typing.
export function publishedPage(matches,requested=0) {
 const pageSize=12,pages=Math.ceil(matches.length/pageSize);
 const page=Math.max(0,Math.min(Number.isSafeInteger(requested)?requested:0,pages-1));
 return {page,pages,group:matches.slice(page*pageSize,(page+1)*pageSize)};
}
const node=(tag,text='',cls='')=>{const el=document.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el;};
function external(label,url){
 const a=node('a',label+' ↗');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';return a;
}
function card(entry,img,inspect){
 const figure=node('figure','','pc-card');const cap=node('figcaption');
 const h=node('h3',entry.title);cap.append(node('p',entry.state,'pc-state'),h,node('p',entry.observation));
 const credits=node('details','','pc-credit'),creditSummary=node('summary','Fonte, attribuzione e limiti');
 creditSummary.append(node('span',' di '+entry.title,'pc-visually-hidden'));
 credits.append(creditSummary,node('p',entry.limits),node('p',entry.credit),node('p','Licenza della cattura: '+entry.license+'. '+(entry.treatment??'Immagine originale non modificata.')));
 // External documents are never loaded by the screen. Reveal actual links only on request.
 const linkBox=node('div','','pc-links');let shown=false;credits.append(linkBox);
 credits.addEventListener('toggle',()=>{if(!credits.open||shown)return;shown=true;
  linkBox.append(node('p','I seguenti link aprono il browser esterno o una nuova scheda. Visitarli non concede altri permessi.'),
   external('Progetto documentato',entry.published),external('Fonte della schermata',entry.source),
   external('Dichiarazione dell’autore',entry.policy),external('Testo della licenza',entry.licenseUrl));
 });
 const frame=node('div','','pc-frame');frame.append(img);
 const examine=node('button','Esamina schermata','pc-action pc-examine');examine.type='button';
 examine.setAttribute('aria-label','Esamina schermata di '+entry.title);
 examine.setAttribute('aria-haspopup','dialog');
 examine.addEventListener('click',()=>inspect(entry,img,frame,examine));
 cap.append(node('p',entry.width+' × '+entry.height+' px','pc-dimensions'),examine,credits);
 figure.append(frame,cap);return figure;
}
export function publishedSection({image=()=>document.createElement('img')}={}){
 if(!document.getElementById('pc-styles')){
  const link=node('link');link.id='pc-styles';link.rel='stylesheet';link.href='/published/published.css';document.head.append(link);
 }
 const section=node('details','','pc-section'), summary=node('summary','Siti e app pubblicati');
 const content=node('div','','pc-content');
 content.append(node('p','Schermate autentiche da consultare in locale, con la loro provenienza. Non fanno parte dei riferimenti di progetto e non vengono inviate ai modelli.','pc-intro'));
 const toolbar=node('div','','pc-toolbar'),label=node('label','Mostra categoria','pc-label'),choose=node('select');
 for(const [key,value] of [['','Tutte le categorie'],...Object.entries(categories)]){
  const option=node('option',value);option.value=key;choose.append(option);
 }
 label.append(choose);const status=node('p','','pc-status');status.setAttribute('role','status');status.tabIndex=-1;
 const grid=node('div','','pc-grid'),again=node('button','Riprova il caricamento','pc-retry');again.type='button';again.hidden=true;
 const form=node('form','','pc-search');form.setAttribute('role','search');form.setAttribute('aria-label','Cerca nelle schermate pubblicate');
 const queryLabel=node('label','Titolo, compito o elemento','pc-label'),query=node('input');query.type='search';query.maxLength=160;query.placeholder='Es. dati pubblici';queryLabel.append(query);
 const sectorLabel=node('label','Settore','pc-label'),sector=node('select');sectorLabel.append(sector);
 const taskLabel=node('label','Compito dell’utente','pc-label'),task=node('select');taskLabel.append(task);
 const surfaceLabel=node('label','Dove si usa','pc-label'),surface=node('select');surfaceLabel.append(surface);
 const detailLabel=node('label','Aspetto da osservare','pc-label'),detail=node('select');detailLabel.append(detail);
 const option=(parent,value,label)=>{const el=node('option',label);el.value=value;parent.append(el);};
 option(sector,'','Tutti i settori');option(task,'','Tutti i compiti');option(surface,'','Tutti gli ambienti');option(detail,'','Qualsiasi aspetto');
 const separate={sector,task,surface};
 const documented=new Set(publishedTaxonomy.captures.flatMap(row=>row.terms));
 // A documented child is also searchable by its sector; unused vocabulary is not coverage.
 for(const id of [...documented])if(id.startsWith('sector.')&&id.split('.').length===3)documented.add(id.slice(0,id.lastIndexOf('.')));
 const dimLabels={flow:'Stato o flusso',component:'Componente',layout:'Composizione',type:'Tipografia',motion:'Movimento documentato',actor:'Persone coinvolte'};
 const groups=new Map();
 for(const [id,[it]] of Object.entries(publishedTaxonomy.terms)){
  if(!documented.has(id))continue;
  const dim=id.split('.')[0];
  if(Object.hasOwn(separate,dim)){option(separate[dim],id,it);continue;}
  if(!groups.has(dim)){const g=node('optgroup');g.label=dimLabels[dim];detail.append(g);groups.set(dim,g);}
  option(groups.get(dim),id,it);
 }
 const submit=node('button','Cerca schermate','pc-action'),clear=node('button','Azzera filtri','pc-action');submit.type='submit';clear.type='button';
 const advanced=node('details','','pc-filter-options'),advancedToggle=node('summary','Combina i filtri');advanced.append(advancedToggle);
 advanced.append(node('p','Puoi lasciare i campi vuoti. Ogni filtro scelto deve corrispondere alla stessa schermata.'));
 const advancedFields=node('div','','pc-refine');advancedFields.append(sectorLabel,taskLabel,surfaceLabel,detailLabel);advanced.append(advancedFields);
 toolbar.append(label,advanced);form.append(queryLabel,submit,clear);
 const pager=node('nav','','pc-pages');pager.setAttribute('aria-label','Pagine delle schermate pubblicate');
 const previous=node('button','Pagina precedente','pc-action'),next=node('button','Pagina successiva','pc-action');previous.type=next.type='button';pager.append(previous,next);pager.hidden=true;
 content.append(form,toolbar,status,grid,again,pager);section.append(summary,content);
 const controls=new Map(Object.entries({summary,query,submit,clear,choose,advancedToggle,sector,task,surface,detail,previous,next,status}));
 const optionExists=(select,value)=>typeof value==='string'&&Array.from(select.options).some(option=>option.value===value);
 const validText=text=>typeof text==='string'&&text.length<=160;
 let inspection=null,disposed=false;
 function closeInspection(fallback){
  if(!inspection)return;
  const {dialog,img,frame}=inspection;
  inspection=null;
  frame.append(img);
  if(dialog.open)dialog.close();
  dialog.remove();
  if(fallback?.isConnected)fallback.focus();
 }
 function inspect(entry,img,frame,trigger){
  if(disposed||inspection||!section.open||!trigger.isConnected)return;
  const dialog=node('dialog','','pc-inspect');
  dialog.setAttribute('aria-label','Esamina schermata di '+entry.title);
  const title=node('h2',entry.title),bar=node('div','','pc-inspect-actions');
  const fit=node('button','Adatta','pc-action'),original=node('button','Dimensione originale','pc-action'),close=node('button','Chiudi','pc-action');
  fit.type=original.type=close.type='button';close.autofocus=true;bar.append(fit,original,close);
  const scroll=node('div','','pc-inspect-scroll');scroll.tabIndex=0;
  scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Area scorrevole della schermata');
  const hint=node('p','Dimensione originale: '+entry.width+' × '+entry.height+' px. Per spostarti nell’immagine ingrandita, porta il focus nell’area della schermata e usa le frecce.','pc-inspect-hint');
  const credit=node('p',entry.credit+' · '+entry.license,'pc-inspect-credit');
  function scale(useOriginal){
   scroll.setAttribute('data-scale',useOriginal?'original':'fit');
   fit.setAttribute('aria-pressed',String(!useOriginal));original.setAttribute('aria-pressed',String(useOriginal));
   scroll.scrollLeft=0;scroll.scrollTop=0;
  }
  function finish(){if(inspection?.dialog===dialog)closeInspection(section.open?(trigger.isConnected?trigger:status):summary);}
  dialog.addEventListener('cancel',e=>{e.preventDefault();finish();});
  dialog.addEventListener('close',finish);
  close.addEventListener('click',finish);
  fit.addEventListener('click',()=>scale(false));original.addEventListener('click',()=>scale(true));
  dialog.append(title,bar,hint,scroll,credit);
  scale(false);content.append(dialog);
  try{dialog.showModal();}
  catch{
   dialog.remove();
   status.textContent='Impossibile aprire la schermata. La scheda è ancora disponibile.';
   trigger.focus();return;
  }
  inspection={dialog,img,frame};
  // Move the existing decoded node rather than duplicating src or making a second request.
  scroll.append(img);close.focus();
 }
 let page=0,appliedText='';
 const facetMenus=[sector,task,surface,detail];
 function currentMatches(){
  const facets={};
  for(const menu of facetMenus){
   const id=menu.value;if(!id)continue;
   if(!optionExists(menu,id))return [];
   facets[id.split('.')[0]]=[id];
  }
  return publishedIndex.search({category:choose.value,text:appliedText,facets});
 }
 // Menus refine the last submitted text; they must never submit a draft in the search box.
 function refilter(){page=0;if(section.open)render();}
 function apply(){appliedText=query.value;refilter();}
 form.addEventListener('submit',e=>{e.preventDefault();apply();});
 clear.addEventListener('click',()=>{for(const menu of [choose,...facetMenus])menu.value='';query.value='';apply();query.focus();});
 for(const control of [choose,...facetMenus])control.addEventListener('change',refilter);
 for(const [control,delta] of [[previous,-1],[next,1]])control.addEventListener('click',()=>{if(section.open&&control.getAttribute('aria-disabled')!=='true'){page+=delta;render();}});
 let version=0,started=false,retrying=false;
 async function render(keepRetry=false){
  if(disposed)return;
  closeInspection(status);
  const token=++version,all=currentMatches(),slice=publishedPage(all,page),{group,pages}=slice;page=slice.page;
  pager.hidden=pages<2;previous.setAttribute('aria-disabled',String(page===0));next.setAttribute('aria-disabled',String(page+1>=pages));
  retrying=keepRetry;
  if(keepRetry)again.setAttribute('aria-disabled','true');else {again.hidden=true;again.removeAttribute('aria-disabled');}
  status.textContent='Caricamento delle schermate…';grid.replaceChildren();
  const results=await Promise.all(group.map(async entry=>{
   try{
    const img=image();img.alt=entry.alt;img.width=entry.width;img.height=entry.height;
    img.src='/published/'+entry.file;await img.decode();
    if(img.naturalWidth!==entry.width||img.naturalHeight!==entry.height)return null;
    return card(entry,img,inspect);
   }catch{return null;}
  }));
  if(token!==version||!section.open)return;
  const ready=results.filter(Boolean),failed=group.length-ready.length;grid.replaceChildren(...ready);
  status.textContent=all.length===0?`Nessuna schermata corrisponde. Schermate nel catalogo locale: ${captures.length}. Rimuovi un filtro, prova un altro termine o azzera i filtri.`:
   (pages>1?'Pagina '+(page+1)+' di '+pages+' ('+all.length+' risultati). ':'')+
   ready.length+(ready.length===1?' schermata disponibile.':' schermate disponibili.')+(failed?' Non caricate: '+failed+'.':'');
  if(keepRetry&&!failed&&document.activeElement===again)status.focus();
  again.removeAttribute('aria-disabled');again.hidden=!failed;retrying=false;
 }
 section.addEventListener('toggle',()=>{if(section.open&&!started){started=true;render();}else if(!section.open){closeInspection(summary);version++;started=false;retrying=false;}});
 again.addEventListener('click',()=>{if(section.open&&!retrying)render(true);});
 // The caller can replay only this editorial control state, never a project
 // reference, a disclosure of rights, or an inspector tied to an old element.
 function snapshot(){
  if(disposed||!section.open||!section.isConnected||!section.getClientRects().length)return null;
  const active=document.activeElement;
  const focus=[...controls].find(([,el])=>el===active)?.[0]??(section.contains(active)?'status':null);
  return {draft:query.value,appliedText,category:choose.value,sector:sector.value,task:task.value,surface:surface.value,detail:detail.value,
   advanced:advanced.open,page,focus};
 }
 function restore(state){
  if(disposed||started||section.open||!state||!validText(state.draft)||!validText(state.appliedText)||
   !optionExists(choose,state.category)||!optionExists(sector,state.sector)||!optionExists(task,state.task)||
   !optionExists(surface,state.surface)||!optionExists(detail,state.detail)||
   typeof state.advanced!=='boolean'||!Number.isSafeInteger(state.page)||state.page<0||
   (state.focus!==null&&!controls.has(state.focus)))return null;
  query.value=state.draft;appliedText=state.appliedText;choose.value=state.category;
  sector.value=state.sector;task.value=state.task;surface.value=state.surface;detail.value=state.detail;advanced.open=state.advanced;page=state.page;
  section.open=true;started=true;render();
  if(state.focus===null)return {focused:false};
  const target=controls.get(state.focus);
  (target.getClientRects().length?target:status).focus({preventScroll:true});
  return {focused:true};
 }
 return {section,snapshot,restore,dispose(fallback){if(disposed)return;disposed=true;version++;closeInspection(fallback);}};
}
