import {projectProviderFields} from './provider-settings.js';
import {readLibraryForDetail} from './library.js';
import {createClientMemory} from './client-memory.js';
import {writeClipboard} from './clipboard.js';
import {localPlanReadback} from './studio-plan.js';
import {createGallery,explorationError,StudioProposalCallLimit} from './gallery.js';
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
function el(tag,cls='',str=''){const e=document.createElement(tag);if(cls)e.className=cls;if(str)e.textContent=String(str);return e}
function btn(label,fn,cls='secondary'){const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b}
function note(text){return el('p','note',text)}
function array(v){return Array.isArray(v)?v.filter(x=>x&&typeof x==='object'):[]}
const captions={preview:'Anteprima',compare:'Alternative',research:'Ricerca visiva',activity:'Attività',checks:'Verifiche',history:'Cronologia'};
const words={pending:'In attesa',running:'In corso',paused:'In pausa',completed:'Completata',cancelled:'Annullata',failed:'Errore',PASS:'Verificato',OPEN:'Da verificare',FAIL:'Problema rilevato',ERROR:'Errore tecnico',INFO:'Informativo',direct:'Diretto',cross_domain:'Analogia',negative:'Controesempio',owned:'Originale',permitted:'Uso consentito',metadata:'Solo scheda',preflight:'Controllo iniziale',brief:'Obiettivo',research:'Ricerca',concepts:'Direzioni',prototypes:'Prototipi',arena:'Confronto',implement:'Sviluppo',capture:'Acquisizione',critique:'Revisione',decide:'Decisione',finalize:'Chiusura',report:'Rapporto'};
const word=x=>words[x]||x||'';
let model={},p=null,s=null,tab='preview',device='desktop',previewMode='static',tokenReady=false,busy=false,polling=false,epoch=0,fingerprint=null,selectedPreview=null,comparePair=[],toastTimer,modal=null;
const observers=new Set(),pendingWithdrawals=new Set();
const sizes={phone:[390,844],tablet:[768,1024],desktop:[1440,900]};
const paneBySession=new Map(), tabBySession=new Map();
const gallery=createGallery($('#directions'),{el,btn,show,field,action,sessionDialog,siteDialog,toast,draftPair:async input=>{
 const id=crypto.randomUUID(),r=await post('/rpc',{v:1,id,op:'studio.local_drafts',input});
 if(r.v!==1||r.id!==id||r.ok!==true||Object.hasOwn(r,'error')||!r.output)throw Error();
 return r.output;
}});
$('#library-open').onclick=()=>{
 closeRail();
 if($('#library-open').hasAttribute('aria-current'))$('#directions').focus();
 else gallery.openLibrary();
};
const clientMemory=createClientMemory({trigger:$('#client-memory-open'),call:input=>rpc('client_memory.manage',input)});
let displayedKey=null,compareOptionsOpen=false;
function choosePane(which,explicit=true){
 const work=which==='work';
 $('#stage').classList.toggle('show-work',work);
 for(const b of $$('.mobile-switch button'))b.setAttribute('aria-pressed',String((b.dataset.pane==='work')===work));
 if(explicit)paneBySession.set(chatKey(),work?'work':'chat');
}
const drafts=new Map(),briefEdits=new Map(),awaitingStudio=new Map(),previews=new Map(),chatKey=()=>JSON.stringify([p,s]);
// An explicit navigation supersedes only automatic opening from an earlier create.
let workspaceNavigation=Symbol();
const pendingLocalPlans=new Map();
function toast(text){const e=$('#toast');e.textContent=text;e.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>e.hidden=true,3200)}
function fatal(text){const detail=$('#fatal-text'),status=$('#engine-status');if(detail.textContent!==text)detail.textContent=text;$('#fatal').hidden=false;$('#engine-dot').className='dot bad';if(status.textContent!=='Non collegato')status.textContent='Non collegato';status.removeAttribute('title')}
function clearFatal(){$('#fatal').hidden=true;$('#engine-dot').className='dot ok';if($('#engine-status').textContent!=='Studio connesso')$('#engine-status').textContent='Studio connesso';$('#engine-status').title='Lo studio è collegato al servizio su questo dispositivo. Il provider della sessione è nelle impostazioni.'}
const siteErrors={
 RESEARCH_OFFLINE:'Attiva la ricerca online nelle impostazioni del progetto.',
 PUBLIC_PAGE_REQUIRED:'Indica una pagina HTTPS pubblica senza credenziali, parametri o frammenti.',
 RESEARCH_CONFIRM_REQUIRED:'Conferma la lettura dell’indirizzo indicato.',
 RESEARCH_TIMEOUT:'Il sito non ha risposto in tempo. Puoi riprovare.',
 RESEARCH_ROBOTS:'La ricerca estesa si è fermata. Le regole di accesso del sito la escludono o non sono verificabili.',
 RESEARCH_UNAVAILABLE:'Impossibile leggere questa risorsa pubblica. Verifica l’indirizzo o prova un’altra pagina.',
 RESEARCH_UNCHANGED:'La pagina non è cambiata. Consulta i risultati già salvati.',
 RESEARCH_LIMIT:'Hai raggiunto il limite di pagine per questa sessione.',
 MATERIAL_REQUIRED:'Identifica e autorizza i materiali obbligatori prima di avviare lo studio.',
 MATERIAL_MUST_BE_USED:'Inserisci i materiali obbligatori nelle tavole e nel sito.',
 MATERIAL_CHANGED:'L’immagine è cambiata. Richiedi una nuova anteprima.',
 DUPLICATE_SOURCE:'Esiste già una fonte con questo nome.',
 MATERIAL_CONFLICT:'Questa copia coincide con un’immagine già salvata. Verifica le modifiche e il nome.',
 DERIVATION_DENIED:'La copia richiede una foto originale con modifica consentita.',
 INVALID_DERIVATION:'Controlla dimensioni, fuoco e luce della copia.',
 INVALID_MATERIAL:'Verifica identificativo, descrizione del soggetto e permesso d’uso.',
 REQUIRED_MATERIALS_LOCKED:'Dopo il primo studio o la prima tavola non puoi aggiungere materiali obbligatori.'
};
async function post(path,data,planReadback=false){
 const revoking=data.op==='studio.delegation.revoke';
 const planning=data.op==='studio.plan.create';
 const unknownRevoke='Revoca non confermata. Aggiorna la galleria per controllare, senza ripetere la richiesta.';
 const unknownPlan='Salvataggio non confermato. Aggiorna lo studio senza reinviare.';
 let r;try{r=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(data),cache:'no-store'});}
 catch(e){if(revoking)throw Error(unknownRevoke);if(planning)throw Error(unknownPlan);throw e;}
 let result;try{result=await r.json();}catch{throw Error(revoking?unknownRevoke:planning?unknownPlan:'Il servizio locale non ha risposto correttamente.');}
 if(revoking){
  const stale=r.status===503&&result?.ok===false&&result?.error?.code==='WINDOW_GRANT_STALE';
  if(stale)throw Error('Autorizzazione cambiata. Aggiorna la galleria prima di confermare.');
  if(!r.ok||r.status!==200||result?.v!==1||result.id!==data.id||result.ok!==true||Object.hasOwn(result,'error')||
     result.output?.revoked!==true||Object.keys(result.output).length!==1)
   throw Error(unknownRevoke);
 }
 if(planning){
  if(r.status===409&&result?.ok===false&&result?.error?.code==='LOCAL_PLAN_CHANGED')
   throw Error('La direzione, lo studio o il piano è cambiato. Aggiorna prima di riprovare.');
  if(!r.ok||r.status!==200||result?.v!==1||result.id!==data.id||result.ok!==true||Object.hasOwn(result,'error')||
     result.output?.step_count!==data.input?.steps?.length||Object.keys(result.output??{}).length!==1)
   throw Error(unknownPlan);
 }
 if(planReadback&&(path!=='/rpc'||data.op!=='workspace.get'||!r.ok||r.status!==200||
    result?.v!==1||result.id!==data.id||result.ok!==true||Object.hasOwn(result,'error')||
    !result.output||typeof result.output!=='object'||Array.isArray(result.output)))
  throw Error('Lettura del piano non verificabile. Non reinviare.');
 const memoryAction=data.op==='client_memory.manage'?data.input?.command?.action:null;
 const memoryDelete=memoryAction==='delete',memoryList=memoryAction==='list';
 if(memoryDelete||memoryList){
  // Match a destructive ACK and its independent list readback to their own requests.
  if(path!=='/rpc'||!r.ok||r.status!==200||data.v!==1||typeof data.id!=='string'||result?.v!==1||result.id!==data.id||
     (result.ok!==true&&result.ok!==false)||Object.hasOwn(result,result.ok?'error':'output'))
   throw Error(memoryDelete?'Esito dell’eliminazione non verificabile.':'Lettura dell’elenco non verificabile.');
  if(memoryDelete&&!result.ok){
   const code=result.error?.code;
   const deletionRefused=['PROJECT_BUSY','UNKNOWN_PROJECT','INVALID_MEMORY_COMMAND','INVALID_MEMORY_PROFILE_ID',
    'INVALID_MEMORY_REVISION','CONFIRM_REQUIRED','STALE_MEMORY_REVISION','MEMORY_PROFILE_UNAVAILABLE'].includes(code);
   throw Object.assign(Error('Esito dell’eliminazione non confermato.'),{code:deletionRefused?code:undefined,deletionRefused});
  }
 }
 const memoryCreate=data.op==='client_memory.manage'&&data.input?.command?.action==='create';
 // Only an attested reply for this request can allow another creation in its editor.
 if(memoryCreate&&(!r.ok||r.status!==200||data.v!==1||typeof data.id!=='string'||result?.v!==1||result.id!==data.id||
   (result.ok!==true&&result.ok!==false)||Object.hasOwn(result,result.ok?'error':'output')))
  throw Error('Esito della creazione non verificabile.');
 if(!r.ok||result.ok!==true){
  const {code,detail,message}=result.error||{};
  const command=data.op==='studio'?data.input?.command:null;
  // Only a correlated error envelope from the engine (HTTP 200) can prove
  // this ordinary request was refused before creating a run.
  if(path==='/rpc'&&r.ok&&r.status===200&&data.v===1&&typeof data.id==='string'&&
     result.v===1&&result.id===data.id&&result.ok===false&&!Object.hasOwn(result,'output')&&code==='CALL_LIMIT'&&
     command?.action==='explore'&&[undefined,'compact','qwen3_vl'].includes(command.engine)&&
     Number.isSafeInteger(command.max_studies)&&command.max_studies>=1&&command.max_studies<=5&&
     command.max_calls===command.max_studies+1&&Object.keys(command).every(k=>
      ['action','revision','engine','max_studies','max_calls','max_seconds','max_new_tokens'].includes(k))){
   throw new StudioProposalCallLimit();
  }
  if(data.op==='client_memory.manage'){
   const creationRefused=memoryCreate&&['INVALID_MEMORY_PREFERENCES','MEMORY_PROFILE_LIMIT','PROJECT_BUSY','UNKNOWN_PROJECT'].includes(code);
   throw Object.assign(Error('Operazione sulla memoria locale non riuscita.'),{code,creationRefused});
  }
  if(data.input?.command?.action==='explore'||['EXPLORATION_INACTIVE','EXPLORATION_RUNNING','EXPLORATION_LEASE_UNAVAILABLE','EXPLORATION_WORKER_UNCONFIRMED'].includes(code)){
   const detail=explorationError(code);
   if(detail)throw Error(detail);
  }
  if(Object.hasOwn(siteErrors,code))throw Object.assign(Error(siteErrors[code]),{code});
  // The text field counts UTF-16 units; Rust validates the submitted UTF-8 bytes.
  if(data.op==='message.send'){
   if(code==='INVALID_text'&&typeof data.input?.text==='string'&&new TextEncoder().encode(data.input.text).byteLength>16384)
    throw Object.assign(Error('Il brief è troppo lungo. Accorcialo e riprova.'),{code});
   if(code==='INVALID_text'||code==='INVALID_BRIEF')
    throw Object.assign(Error('Controlla il brief e riprova.'),{code});
   if(code==='STUDIO_ALREADY_OPEN')
    throw Object.assign(Error('Lo studio è già aperto per questa sessione. Aggiorna la vista.'),{code});
  }
  const error=detail||message||'Operazione non riuscita.';
  if(code==='PROJECT_BUSY')throw Object.assign(Error('Il progetto è occupato. Riprova tra poco.'),{code});
  if(code==='STALE_STUDIO')throw Error('La sessione è cambiata. Aggiorna la vista prima di confermare.');
  if(code==='CONTRAST_CONFLICT')throw Error('Il giudizio è in conflitto con gli altri confronti della serie. Controlla le coppie già valutate.');
  if(code==='DUPLICATE_STUDY')throw Error('Questa ricerca è già salvata. Cambia la domanda o le parole chiave.');
  throw Error(/EXTERNAL_EDIT_(CONFLICT|PRESERVED)/.test(error)?'Operazione interrotta per proteggere le modifiche esterne. Controlla il registro prima di proseguire.':error);
 }
 return result;
}
const imageRead=command=>['picture','capture','compare','inspect_material'].includes(command.action);
// A public preview holds the project lock. Postpone background refreshes,
// never a user action or the decision to revoke network access.
let materialReads=0;
async function rpc(op,input={}){
 const read=op==='workspace.get'||(op==='library'&&['list','picture','methods','search'].includes(input.command?.action))||(op==='studio'&&imageRead(input.command)&&input.command.action!=='inspect_material');
 for(let attempt=0;;attempt++){
  try{return (await post('/rpc',{v:1,id:crypto.randomUUID(),op,input})).output||{};}
  catch(error){
   if(!read||error.code!=='PROJECT_BUSY'||attempt>=2)throw error;
   await new Promise(resolve=>setTimeout(resolve,300));
  }
 }
}
const context=()=>({...p&&{project_id:p},...s&&{session_id:s}});
const composerEditable=()=>!!p&&!!s&&model.project_id===p&&model.session_id===s&&!model.studio;
const composerReady=()=>composerEditable()&&!awaitingStudio.has(chatKey());
async function refresh(force=false,expectedScope=null,planCheck=null){
 const old=epoch,req={...context()},readKey=chatKey(),observedAck=awaitingStudio.get(readKey);
 let v;
 if(planCheck){
  try{v=(await post('/rpc',{v:1,id:crypto.randomUUID(),op:'workspace.get',input:req},true)).output;}
  catch{if(old!==epoch||!planCheck.current())return;throw Error('Lettura del piano non verificabile. Non reinviare.');}
 }else v=await rpc('workspace.get',req);
 if(old!==epoch||planCheck&&!planCheck.current())return;
 if(!v || !Array.isArray(v.projects)||!Array.isArray(v.sessions)||
    expectedScope&&(v.project_id!==expectedScope.project_id||v.session_id!==expectedScope.session_id))
  throw Error('Il motore non ha restituito lo spazio di lavoro previsto.');
 const key=JSON.stringify([v.project_id??null,v.session_id??null]);
 if(planCheck){
  if(key!==readKey||!localPlanReadback(v.studio,key,planCheck.intent))
   throw Error('Lo stato del piano non è verificabile per questa direzione. Non reinviare.');
  pendingLocalPlans.delete(key);
 }
 if(observedAck&&key===readKey&&awaitingStudio.get(key)===observedAck&&
    v.studio?.project_id===v.project_id&&v.studio?.session_id===v.session_id)awaitingStudio.delete(key);
 if(!awaitingStudio.has(key))clearFatal();
 const snapshot=JSON.stringify(v);if(!force&&snapshot===fingerprint)return;
 const previous=chatKey();const previousText=$('#brief').value;
 if(model.run?.id!==v.run?.id||model.preview_id!==v.preview_id)selectedPreview=null;
 p=v.project_id??null;s=v.session_id??null;model=v;fingerprint=snapshot;
 if(chatKey()!==previous){drafts.set(previous,previousText);$('#brief').value=drafts.get(chatKey())??'';selectedPreview=null;comparePair=[];previews.clear();}
 render();guardRejectDialog();
 if(modal?.purgeScopeIsCurrent&&!modal.submitting&&!modal.purgeScopeIsCurrent()){
  dismiss();toast(purgeChangedMessage());
 }
}
async function load(force=false){try{if(!tokenReady){const t=location.hash.slice(1);if(t){history.replaceState(null,'','/');await post('/session',{ticket:t});}tokenReady=true;}await refresh(force);}catch(e){fatal(e.message)}}
async function mutate(op,data,okText){
 if(busy)throw Error('Attendi il completamento dell’operazione in corso.');
 const createsWorkspace=op==='project.create'||op==='session.create',navigation=workspaceNavigation;
 // A confirmed choice or restore can finish in its own Studio without moving the person back.
 const studioChoiceOrRestore=op==='studio'&&['choose','restore'].includes(data.command?.action);
 const preservesNavigation=createsWorkspace||op==='candidate.reject_all'||studioChoiceOrRestore||op==='studio.delegation.revoke'||op==='studio.plan.create';
 const mayUpdateView=()=>!preservesNavigation||workspaceNavigation===navigation;
 busy=true;epoch++;gallery.clearLibraryCriterion();syncButtons();let output;
 try{
  output=await rpc(op,data);
  // The requested operation can complete, but its response must not select
  // an old context if the person has already moved elsewhere.
  if(!mayUpdateView())return output;
  if(op==='project.create'){drafts.set(chatKey(),$('#brief').value);s=null;}
  if(output.project_id!==undefined)p=output.project_id;
  if(output.session_id!==undefined)s=output.session_id;
  if(createsWorkspace){selectedPreview=null;comparePair=[];$('#brief').value='';}
  if(['candidate.select','candidate.reject_all','history.restore'].includes(op))selectedPreview=null;
  await refresh(true);
  if(mayUpdateView()){if(okText)toast(okText);if(createsWorkspace)closeRail();}
  return output;
 }catch(error){if(['version.apply','version.undo','journal.resume'].includes(op))try{await refresh(true);}catch{}throw error;}
 finally{busy=false;syncButtons();}
}
async function action(fn){try{await fn()}catch(e){toast(e.message)}}
async function submitLocalPlan(key,scope,intent){
 if(busy)throw Error('Attendi il completamento dell’operazione in corso.');
 if(pendingLocalPlans.has(key))throw Error('Verifica prima lo stato del piano. Non reinviare.');
 pendingLocalPlans.set(key,{board_id:intent.board_id,round:intent.round,revision:intent.revision});
 const navigation=workspaceNavigation;
 try{
  const result=await mutate('studio.plan.create',{...scope,...intent},'Piano salvato. Nessuna prova avviata.');
  // Do not lift the barrier of a reopened view from an older navigation.
  if(workspaceNavigation===navigation)pendingLocalPlans.delete(key);
  return result;
 }finally{if(chatKey()===key&&workspaceNavigation===navigation)render();}
}
async function inspectLocalPlan(key,scope,intent,navigation){
 const current=()=>chatKey()===key&&navigation===workspaceNavigation&&pendingLocalPlans.get(key)===intent;
 if(!intent||busy||!current())return;
 // An explicit read, not a poll or dialog re-open, can authorize a new gesture.
 busy=true;epoch++;syncButtons();
 try{await refresh(true,scope,{intent,current});}
 catch(error){if(current())throw error;}
 finally{busy=false;syncButtons();}
}
function syncButtons(){
 $('#library-open').hidden=!p;$('#library-open').disabled=busy;
 $('#client-memory-open').hidden=!p;$('#client-memory-open').disabled=busy;
 $('#new-session').disabled=!p||busy;$('#settings-open').disabled=!p||busy;$('#new-project').disabled=busy;
 const canCompose=composerReady();
 $('#send').disabled=!canCompose||busy||!$('#brief').value.trim();$('#brief').disabled=!composerEditable();
 $('#site-brief').disabled=busy||!canCompose;
 $('#dialog-submit').disabled=busy||!!modal?.submitting||!!modal?.rejectScope?.invalidated||!!modal?.rejectScope?.sent;
}
async function switchContext(pr,se){if(pr===p&&se===s)return;workspaceNavigation=Symbol();gallery.clearLocalDrafts();gallery.clearLibraryCriterion();if(pr!==p){clientMemory.setProject(null);clearTimeout(toastTimer);$('#toast').hidden=true;$('#toast').textContent='';}drafts.set(chatKey(),$('#brief').value);p=pr;s=se;$('#brief').value=drafts.get(chatKey())??'';selectedPreview=null;comparePair=[];previews.clear();epoch++;fingerprint=null;guardRejectDialog();closeRail();await load(true)}
function currentItem(items,id){return array(items).find(i=>i.id===id)}
function renderNav(id,items,current,project){
 const nav=$(id),list=array(items),stamp=JSON.stringify([current,list.map(it=>[it.id,it.name||it.title||it.id])]);
 if(nav.dataset.stamp===stamp)return;nav.dataset.stamp=stamp;
 const html=document.createDocumentFragment(),wasFocused=nav.contains(document.activeElement)?document.activeElement?.dataset.itemId:null;
 if(!list.length)html.append(el('p','empty-note',project?'Nessun progetto':'Nessuna sessione'));
 for(const it of list){const b=btn(it.name||it.title||it.id,()=>switchContext(project?it.id:p,project?null:it.id),'');b.dataset.itemId=it.id;if(it.id===current)b.setAttribute('aria-current','page');html.append(b);}
 nav.replaceChildren(html);
 if(wasFocused){const next=[...nav.querySelectorAll('button')].find(x=>x.dataset.itemId===wasFocused)||$(project?'#new-project':'#new-session');if(!next.disabled)next.focus({preventScroll:true});}
}
function empty(title,details,button=null){const d=el('div','empty'),icon=el('img','print-mark');icon.src='/mark.svg';icon.alt='';d.append(icon,el('h3','',title),el('p','',details));if(button)d.append(button);return d}
function render(){
 const key=chatKey();
 if(key!==displayedKey){displayedKey=key;tab=tabBySession.get(key)||'preview';choosePane(paneBySession.get(key)||(model.preview_id||array(model.candidates).length?'work':'chat'),false);}
 $('.conversation-head').hidden=!p||!s;$('#chat-form').hidden=!p||!s;
 renderNav('#projects',model.projects,p,true);renderNav('#sessions',model.sessions,s,false);
 $('#project-name').textContent=currentItem(model.projects,p)?.name||'Spazio di lavoro';
 clientMemory.setProject(p,currentItem(model.projects,p)?.name);
 $('#session-name').textContent=currentItem(model.sessions,s)?.title||(p?'Sessioni del progetto':'Il tuo studio');
 const scope=context();
 gallery.render(key,model.studio,command=>{
  if(chatKey()!==key)throw Error('La sessione è cambiata. Riapri la galleria.');
  if(command.action==='local_plan_create'){
   const {board_id,round,revision,steps,confirm}=command;
   if(model.studio?.local_plan_start!==true||board_id!==model.studio.chosen||round!==model.studio.round||revision!==model.studio.revision||confirm!==true)
    throw Error('La direzione o la serie è cambiata. Aggiorna prima di riprovare.');
   return submitLocalPlan(key,scope,{board_id,round,revision,steps,confirm:true});
  }
  if(command.action==='revoke_window_grant'){
   if(!scope.project_id||!scope.session_id||command.confirm!==true||command.receipt!==model.studio?.window_revoke_receipt)
    throw Error('Autorizzazione cambiata. Aggiorna la galleria prima di confermare.');
   // This is a separate, revocation-only operation; never forward a renderer command to the CLI.
   return mutate('studio.delegation.revoke',{receipt:command.receipt,confirm:true});
  }
  if(command.action==='explore'){
   return rpc('studio',{...scope,command}).catch(error=>{
    if(chatKey()===key)throw error;
   }).finally(()=>{
    if(chatKey()===key){epoch++;return load(true);}
   });
  }
  if(['survey','inspect_material','accept_material'].includes(command.action)&&!researchEnabled())throw Error(siteErrors.RESEARCH_OFFLINE);
  if(command.action==='inspect_material'){
   materialReads++;
   return rpc('studio',{...scope,command}).finally(()=>{materialReads--;});
  }
  if(imageRead(command))return rpc('studio',{...scope,command});
  return mutate('studio',{...scope,command});
 },()=>load(true),async (command,detailOpen)=>{
  const input={project_id:scope.project_id,command};
  if(command.action==='list'&&typeof detailOpen==='function'){
   return readLibraryForDetail(()=>rpc('library',input),key,chatKey,()=>epoch,detailOpen);
  }
  if(chatKey()!==key)throw Error('La sessione è cambiata. Riapri la biblioteca.');
  if(command.action!=='revoke_codex_vision'){
   if(model.studio?.recovery_notice&&!['list','picture'].includes(command.action))
    throw Error('Per ora puoi consultare i riferimenti e revocare la visione per gli invii futuri.');
   return rpc('library',input);
  }
  const submitter=modal;
  const pending=JSON.stringify([scope.project_id,command.id,command.sha256]);
  if(pendingWithdrawals.has(pending))throw Error('Richiesta già in corso. Controlla lo stato prima di riprovare.');
  pendingWithdrawals.add(pending);
  try{
   const answer=await rpc('library',input);
   if(answer.id!==command.id||answer.sha256!==command.sha256||!Number.isSafeInteger(answer.changed)||answer.changed<0||answer.revoked!==(answer.changed>0))
    throw Error('Revoca non verificata. Aggiorna la biblioteca per controllare lo stato.');
   if(p===scope.project_id){
    gallery.refreshLibrary();
    toast(answer.changed?'Visione Codex revocata per gli invii futuri.':'La visione Codex era già revocata.');
   }
   return answer;
  }catch(error){
   if(p===scope.project_id){
    if(error.code==='MATERIAL_CHANGED')gallery.refreshLibrary();
    if(modal!==submitter||!submitter?.trigger?.isConnected)
     toast('Revoca non confermata. Verifica lo stato nella biblioteca.');
   }
   throw error;
  }finally{pendingWithdrawals.delete(pending);}
 },()=>!busy&&chatKey()===key&&model.studio?.project_id===scope.project_id&&model.studio?.session_id===scope.session_id,
  (model.studio?.local_plan_start===true||pendingLocalPlans.has(key))?((generation,lock)=>({generation,lock,
   unresolved:()=>pendingLocalPlans.has(key),current:()=>workspaceNavigation===generation,
   inspect:()=>inspectLocalPlan(key,scope,lock,generation)}))(workspaceNavigation,pendingLocalPlans.get(key)):null);
 if(model.studio){
  for(const o of observers)o.disconnect();
  observers.clear();view().replaceChildren();view().dataset.render='';
  syncButtons();return;
 }
 const feed=$('#chat-feed'),msgs=array(model.messages),near=feed.scrollHeight-feed.scrollTop-feed.clientHeight<70;
 const chatJSON=JSON.stringify([p,s,msgs,model.preview_id]);if(feed.dataset.state!==chatJSON){const frag=document.createDocumentFragment();
 if(!msgs.length){let d=el('div','welcome');const title=!p?'Che cosa vuoi creare?':!s?'Apri una conversazione.':'Da dove cominciamo?';
 if(!p){const mark=el('img','print-mark');mark.alt='';mark.src='/mark.svg';d.append(mark);}d.append(el('h2','',title),el('p','',!p?'Descrivi una pagina o un’app e guarda le prime proposte. Per iniziare, scegli la cartella di un progetto o creane uno vuoto.':!s?'Ogni sessione conserva il suo obiettivo, le proposte e le verifiche.':'Descrivi chi userà l’interfaccia e cosa deve riuscire a fare. Il resto prende forma qui.'));
 if(!p)d.append(btn('Crea il primo progetto',projectDialog,'primary'));else if(!s)d.append(btn('Crea una sessione',sessionDialog,'primary'));frag.append(d);}
 for(const m of msgs){const role=m.role==='user'?'user':m.role==='assistant'?'assistant':'system';const article=el('article','message '+role);article.append(el('div','speaker',role==='user'?'Tu':role==='system'?'Studio':'Design Harness'),el('div','content',m.text||''));if(role==='assistant'&&m===msgs.at(-1)&&model.preview_id)article.append(btn('Guarda la proposta',()=>{choosePane('work');setTab('preview');view().focus()},'secondary split-jump'));if(role==='assistant'&&m.text)article.append(btn('Copia risposta',()=>action(async()=>toast(await writeClipboard(m.text)?'Risposta copiata.':'Appunti non disponibili. Puoi selezionare e copiare il testo manualmente.')),'quiet'));frag.append(article);}
 feed.replaceChildren(frag);feed.dataset.state=chatJSON;if(near)feed.scrollTop=feed.scrollHeight;}
 if(model.run){const pieces=[word(model.run.phase),word(model.run.state),word(model.run.verdict)].filter(Boolean);const state=$('#run-state');state.textContent=model.run.state==='completed'&&model.run.verdict?(model.run.verdict==='OPEN'?'Verifiche aperte':word(model.run.verdict)):pieces.slice(0,2).join(' · ');state.title=pieces.join(' · ');}else {$('#run-state').textContent='';$('#run-state').removeAttribute('title');}
 renderWork();syncButtons();
}
const view=()=>$('#workspace-view');
const previewIndex=/^\/preview\/[A-Za-z0-9_-]{32}\/index\.html$/;
const previewCapture=/^\/preview\/[A-Za-z0-9_-]{32}\/__capture__\/(phone|tablet|desktop)$/;
const deviceNames={phone:'Telefono',tablet:'Tablet',desktop:'Desktop'};
function modeButtons(where){
 const group=el('div','device-choices');group.setAttribute('aria-label','Origine anteprima');
 for(const [k,v] of [['static','Anteprima senza interazioni'],['capture','Cattura del browser']]){
  const b=btn(v,()=>{previewMode=k;renderWork()},'');b.setAttribute('aria-pressed',String(k===previewMode));group.append(b);
 }
 where.append(group);
}
function previewFrame(id,name,size='phone'){
 const block=el('div','preview-block'), shell=el('div','preview-frame'),txt=note('Caricamento anteprima…');txt.setAttribute('role','status');block.append(shell);shell.append(txt);
 if(!id){txt.textContent='Nessuna anteprima verificabile per questa versione.';return block;}
 const key=JSON.stringify([p,s,id]);const cached=previews.get(key);
 const request=cached||rpc('preview.get',{...context(),candidate_id:id});
 if(!cached){previews.set(key,request);request.catch(()=>previews.delete(key));if(previews.size>9)previews.delete(previews.keys().next().value);}
 const mode=previewMode;
 request.then(result=>{
  if(!shell.isConnected)return;if(Array.isArray(result.warnings)&&result.warnings.length){
   const details=el('details','preview-warnings'),title=el('summary','','Limiti della vista');details.append(title);
   for(const issue of result.warnings)if(typeof issue==='string')details.append(note(issue));block.append(details);
  }
  let frame;
  if(mode==='capture'){
   const url=result.captures?.[size],m=typeof url==='string'?url.match(previewCapture):null;
   if(!m||m[1]!==size){txt.textContent='Nessuna cattura del browser registrata per '+deviceNames[size]+'. Non viene sostituita con una ricostruzione.';return;}
   frame=el('img');frame.src=url;frame.alt='Cattura verificabile · '+name+', '+deviceNames[size];frame.referrerPolicy='no-referrer';
   const [w,h]=sizes[size];const missing=()=>{txt.textContent='Impossibile mostrare la cattura salvata per le dimensioni previste.';shell.replaceChildren(txt);};
   frame.hidden=true;frame.addEventListener('error',missing,{once:true});
   const reveal=()=>{if(frame.naturalWidth===w&&frame.naturalHeight===h)frame.hidden=false;else missing();};
   frame.addEventListener('load',reveal,{once:true});if(frame.complete)queueMicrotask(reveal);
  }else{
   if(typeof result.url!=='string'||!previewIndex.test(result.url)){txt.textContent='Il motore non ha fornito un documento da visualizzare.';return;}
   frame=el('iframe');frame.setAttribute('sandbox','');frame.inert=true;frame.tabIndex=-1;frame.style.pointerEvents='none';frame.referrerPolicy='no-referrer';frame.title=name;frame.src=result.url;frame.loading='eager';
  }
  shell.replaceChildren(frame);
  const [w,h]=sizes[size]||sizes.phone;const fit=()=>{const parent=block.parentElement;if(!parent)return;const max=block.clientWidth;const scale=Math.min(1,Math.max(0.1,max/w));shell.style.width=Math.floor(w*scale)+'px';shell.style.height=Math.ceil(h*scale)+'px';frame.style.width=w+'px';frame.style.height=h+'px';frame.style.transform='scale('+scale+')';};
  fit();const ro=new ResizeObserver(fit);ro.observe(block);observers.add(ro);
 },e=>{txt.textContent=e.message;});
 return block;
}
function sizeLabel(){const [w,h]=sizes[device];return w+' × '+h+' CSS px · '+(previewMode==='static'?'anteprima senza interazioni':'cattura del browser');}
function renderPreview(){
 const selected=selectedPreview||model.preview_id||array(model.candidates).find(c=>c.selected)?.id;
 const tools=el('div','frame-tools');tools.append(el('span','',selected?sizeLabel():'Area di anteprima'));
 const devices=el('div','device-choices');devices.setAttribute('aria-label','Dimensione anteprima');
 for(const [k,v] of Object.entries(deviceNames)){const b=btn(v,()=>{device=k;renderWork()},'');b.setAttribute('aria-pressed',String(k===device));devices.append(b)} tools.append(devices);modeButtons(tools);view().append(tools);
 const canvas=el('div','canvas');canvas.dataset.size=device;
 if(selected)canvas.append(previewFrame(selected,'Anteprima del progetto, '+device,device));else canvas.append(empty('Le idee diventano visibili qui.',p&&s?'Dopo la prima proposta troverai qui il render da confrontare su telefono, tablet e desktop.':'Al primo progetto potrai vedere e confrontare le proposte nelle dimensioni che ti interessano.'));
 view().append(canvas);
}
function list(title,details,data,renderer,target=view()){if(!data.length){target.append(empty(title,details));return;}const ul=el('ul','list');for(const item of data){const li=el('li','entry');renderer(li,item);ul.append(li)}target.append(ul);}
function fields(li,title,detail,tag){const head=el('div','row-head');head.append(el('h3','',title||'Senza titolo'));if(tag)head.append(el('span','pill',tag));li.append(head);if(detail)li.append(el('p','',detail));}
function focusKey(control,key,otherwise=''){
 control.dataset.focusKey=key;
 if(otherwise)control.dataset.focusOtherwise=otherwise;
 return control;
}
// A rationale belongs to its candidate, not to the left or right slot.
const openRationales=new Set();
let rationaleScope=null;
function rememberRationales(view){
 const scope=JSON.stringify([p,s,model.run?.id]);
 if(scope!==rationaleScope){rationaleScope=scope;openRationales.clear();return;}
 // Read the live disclosure state before replacing nodes, even if a toggle event is still queued.
 for(const details of view.querySelectorAll('details[data-rationale]')){
  if(details.open)openRationales.add(details.dataset.rationale);
  else openRationales.delete(details.dataset.rationale);
 }
}
function decisionText(card,c){
 const summary=typeof c.summary==='string'?c.summary.trim():'';
 const reason=typeof c.reason==='string'?c.reason.trim():'';
 const source=summary||reason;
 const limit=155;
 const cut=source.slice(0,limit+1).lastIndexOf(' ');
 const lead=source.length>limit?source.slice(0,cut>115?cut:limit)+'…':source;
 card.append(el('p','compare-difference',lead||'Nessuna differenza descritta per questa direzione.'));
 if(source.length>limit || (summary&&reason&&summary!==reason)){
  const extra=el('details','compare-detail');
  const key=JSON.stringify([rationaleScope,c.id]);
  extra.dataset.rationale=key;extra.open=openRationales.has(key);
  const control=focusKey(el('summary','','Leggi la motivazione'),'compare-rationale:'+key);
  control.setAttribute('aria-label','Leggi la motivazione · '+(c.title||c.id));
  extra.append(control);
  if(source.length>limit)extra.append(note(source));
  if(summary&&reason&&summary!==reason)extra.append(note(reason));
  card.append(extra);
 }
}
function comparisonNeedsDirection(candidates=array(model.candidates)){
 return model.run?.state==='completed'&&model.run?.verdict==='OPEN'&&
   model.run?.attention==='comparison_without_agreement'&&
   new Set(candidates.map(c=>c.id).filter(id=>typeof id==='string'&&id)).size>=2;
}
function compareActions(c,chosen,slot,needsDirection){
 const actions=el('div','actions compare-actions');
 const scope={...context(),candidate_id:c.id};
 const open=focusKey(btn('Apri anteprima',()=>{selectedPreview=c.id;setTab('preview')},'quiet'),'compare-open-'+c.id);
 open.setAttribute('aria-label','Apri anteprima · '+(c.title||c.id));
 actions.append(open);
 if(needsDirection||!chosen){
  const label=needsDirection?'Usa questa direzione':'Preferisci questa';
  const success=needsDirection?'Direzione salvata per il prossimo messaggio.':'Preferenza registrata.';
  const prefer=focusKey(btn(label,()=>action(()=>mutate('candidate.select',scope,success))),'compare-prefer-'+c.id,slot);
  prefer.setAttribute('aria-label',label+' · '+(c.title||c.id));actions.append(prefer);
 }
 if(chosen)actions.append(el('span','compare-chosen',needsDirection?'Anteprima corrente':'Direzione attuale'));
 return actions;
}
function compareEvidence(){
 const pending=array(model.evidence).find(item=>['OPEN','FAIL','ERROR'].includes(item.status));
 const verdict=model.run?.verdict;
 if(!pending&&!['OPEN','FAIL','ERROR','PASS'].includes(verdict))return null;
 const row=el('div','compare-evidence');
 const label=pending?[word(pending.status),pending.label].filter(Boolean).join(' · '):
   verdict==='PASS'?'Verifiche registrate':word(verdict);
 row.append(el('span','',label),focusKey(btn('Apri verifiche',()=>setTab('checks'),'quiet'),'compare-evidence'));
 return row;
}
function renderCompare(){
 const candidates=array(model.candidates);
 const chosen=model.preview_id||candidates.find(c=>c.selected)?.id;
 const needsDirection=comparisonNeedsDirection(candidates);
 if(!candidates.length){
  view().append(empty('Nessuna alternativa per ora.','Le proposte comparabili appariranno dopo la progettazione. Puoi lasciar scegliere al sistema oppure indicare la direzione che preferisci.'));
  return;
 }
 const intro=el('div','compare-intro');
 const title=el('div','compare-context');title.append(el('h3','',candidates.length>1?'Confronta le direzioni':'Direzione disponibile'),note(needsDirection?
  'Il confronto non ha stabilito una preferenza comune. Salva una direzione per il prossimo messaggio: questo non avvia una verifica né cambia i file.':
  'La preferenza non modifica i file.'));
 const reject=rejectSeries();
 intro.append(title);if(reject)intro.append(focusKey(btn('Nessuna di queste proposte',()=>rejectDialog(reject),'secondary'),'compare-reject'));view().append(intro);
 const ids=candidates.map(c=>c.id);
 if(comparePair.length!==2||!comparePair.every(id=>ids.includes(id)))
  comparePair=[...new Set([chosen,...ids].filter(id=>ids.includes(id)))].slice(0,2);
 const renders=el('div','compare-grid');
 for(const [index,id] of (candidates.length>=2?comparePair:ids).entries()){
  const c=candidates.find(x=>x.id===id);
  const card=el('section','compare-card'),slot='compare-direction-'+index;
  if(candidates.length>=2){
   const label=el('label','field');label.htmlFor=slot;
   const ordinal=el('span','direction-ordinal',index===0?'01':'02');ordinal.setAttribute('aria-hidden','true');label.append(ordinal,el('span','sr',index===0?'Prima direzione':'Seconda direzione'));
   const select=focusKey(el('select'),slot);select.id=slot;
   for(const option of candidates){const item=el('option','',option.title||option.id);item.value=option.id;item.selected=option.id===id;select.append(item);}
   select.onchange=()=>{
    const other=1-index;
    if(comparePair[other]===select.value)comparePair[other]=comparePair[index];
    comparePair[index]=select.value;renderWork();
   };
   label.append(select);card.append(label);
  }else{
   card.append(el('h4','',c.title||c.id));
  }
  if(candidates.length>=2){
   const render=el('figure','compare-render');
   const caption=el('figcaption','sr',c.title||c.id);
   render.append(caption,previewFrame(c.id,'Anteprima · '+(c.title||c.id)));card.append(render);
  }
  decisionText(card,c);card.append(compareActions(c,c.id===chosen,slot,needsDirection));renders.append(card);
 }
 if(candidates.length>=2){
  const tools=el('details','compare-render-tools'),summary=focusKey(el('summary','',previewMode==='static'?'Opzioni di anteprima':'Opzioni · cattura del browser'),'compare-source');
  tools.open=compareOptionsOpen;tools.addEventListener('toggle',()=>{if(tools.isConnected)compareOptionsOpen=tools.open;});tools.append(summary,el('p','note','Formato telefono: 390 × 844. La cattura è una prova salvata dal browser, non una vista interattiva.'));modeButtons(tools);intro.append(tools);
 }
 view().append(renders);const evidence=compareEvidence();if(evidence)view().append(evidence);
}
const critiqueDimensions={
 relevance_ux:'Pertinenza e usabilità',composition:'Composizione',identity:'Identità',
 typography:'Tipografia',assets_content:'Asset e contenuti',coherence:'Coerenza',interaction:'Interazione'
};
const critiquePriority={major:'Priorità alta',minor:'Priorità minore',advisory:'Spunto'};
const critiqueDisposition={
 selected_snapshot:'Versione selezionata dalla revisione',
 other_candidate_or_revision:'Altra candidata o revisione',
 not_selected_yet:'Selezione non ancora conclusa'
};
const critiqueCoverage=new Set([
 'legacy_ballot_without_findings','structured_findings_partial','structured_findings_returned'
]);
const critiqueOpen=new Map();
let critiqueContext='';
const critiqueText=(value,limit=500)=>typeof value==='string'?value.trim().slice(0,limit):'';
const critiqueId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value);
const critiqueHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);

function validFinding(record){
 if(!Object.hasOwn(critiqueDimensions,record.dimension)||!critiqueId(record.candidate_id)||
    !critiqueId(record.ballot)||!critiqueHash(record.snapshot)||!critiqueText(record.observation)||
    !critiqueText(record.retest))return false;
 if(record.status==='not_observable')return record.severity==null&&record.evidence==null&&
   record.measurement==='not_observable_from_current_receipts';
 return record.status==='observed'&&record.measurement==='qualitative_not_measured'&&
   Object.hasOwn(critiquePriority,record.severity)&&critiqueText(record.route).startsWith('/')&&
   critiqueText(record.state)&&Array.isArray(record.viewport)&&record.viewport.length===2&&
   record.viewport.every(v=>Number.isSafeInteger(v)&&v>0&&v<=8192)&&
   record.evidence?.kind==='screenshot'&&critiqueId(record.evidence.artifact_id)&&
   critiqueHash(record.evidence.sha256)&&critiqueText(record.impact)&&critiqueText(record.change);
}
function findingTerm(list,label,value){
 if(!value)return;
 const item=el('div','finding-term');
 item.append(el('dt','',label),el('dd','',value));list.append(item);
}
function renderDesignFindings(target,ledger){
 const context=JSON.stringify([p,s,model.run?.id]);
 if(context!==critiqueContext){critiqueContext=context;critiqueOpen.clear();}
 const section=el('section','design-critique');
 section.setAttribute('aria-labelledby','critique-heading');
 const title=el('h3','','Rilievi di design');title.id='critique-heading';
 section.append(title,note('Osservazioni qualitative sulla versione indicata, non esiti dei controlli tecnici né misure di gradimento.'));
 target.append(section);
 if(ledger.coverage==='legacy_ballot_without_findings'){
  section.append(note('La revisione ha registrato una scelta, ma non ha restituito rilievi strutturati.'));
  return;
 }
 if(ledger.coverage==='structured_findings_partial'){
  section.append(note('Solo una parte della revisione ha restituito rilievi strutturati.'));
 }
 const all=array(ledger.findings).slice(0,96);
 const valid=all.filter(validFinding);
 const discarded=Object.values(ledger.discarded||{}).filter(x=>Number.isSafeInteger(x)&&x>0).reduce((a,b)=>a+b,0);
 if(valid.length<all.length||discarded){
  section.append(note('Le note prive di una prova attribuibile o di dati completi non vengono presentate come rilievi.'));
 }
 if(!valid.length){
  section.append(note('Non ci sono rilievi strutturati utilizzabili in questa revisione. Non significa che non ci siano problemi.'));
  return;
 }
 const list=el('ul','critique-rows');section.append(list);
 const rank=record=>record.disposition==='selected_snapshot'?0:record.disposition==='not_selected_yet'?1:2;
 const order=record=>['major','minor','advisory'].indexOf(record.severity)+1 || 4;
 valid.sort((a,b)=>rank(a)-rank(b)||order(a)-order(b));
 const first=valid.find(record=>record.status==='observed'),duplicates=new Map();
 for(const record of valid){
  const item=el('li'), card=el('details','critique-card');
  const unknown=record.status==='not_observable';
  const key=JSON.stringify([record.candidate_id,record.snapshot,record.ballot,record.dimension,record.status,record.observation,record.retest]);
  const occurrence=duplicates.get(key)||0;duplicates.set(key,occurrence+1);
  const recordKey=key+'#'+occurrence;
  card.open=critiqueOpen.get(recordKey)??(record===first);
  card.addEventListener('toggle',()=>{if(card.isConnected)critiqueOpen.set(recordKey,card.open);});
  const summary=focusKey(el('summary','critique-summary'),'critique-'+recordKey);
  const title=el('span','critique-title');
  title.append(el('strong','',critiqueDimensions[record.dimension]),el('span',unknown?'critique-chip unresolved':'critique-chip',unknown?'Non osservabile':critiquePriority[record.severity]));
  const candidate=currentItem(model.candidates,record.candidate_id)||currentItem(model.history,record.candidate_id);
  const version=critiqueText(candidate?.title,140)||'Candidata '+record.candidate_id;
  const assignment=Object.hasOwn(critiqueDisposition,record.disposition)?critiqueDisposition[record.disposition]:'Versione della revisione non specificata';
  summary.append(title,el('span','critique-caption',version+' · '+assignment));
  if(!unknown){
   const state=record.state==='ready'?'Pronta':critiqueText(record.state,70);
   summary.append(el('span','critique-caption',critiqueText(record.route,300)+' · Stato: '+state+' · '+record.viewport.join(' × ')+' CSS px'));
  }
  card.append(summary);
  const terms=el('dl','finding-notes');
  findingTerm(terms,unknown?'Cosa manca':'Cosa si vede',critiqueText(record.observation,420));
  if(!unknown){
   findingTerm(terms,'Conseguenza ipotizzata',critiqueText(record.impact,340));
   findingTerm(terms,'Intervento proposto',critiqueText(record.change,420));
  }
  findingTerm(terms,'Come ricontrollare',critiqueText(record.retest,420));
  card.append(terms);
  if(!unknown){
   const proof=el('p','critique-proof');
   proof.append(el('span','','Cattura di riferimento: '),el('code','',record.evidence.artifact_id),el('span','',' · Snapshot: '),el('code','',record.snapshot.slice(0,12)));
   card.append(proof);
  }
  item.append(card);list.append(item);
 }
}
// A/B positions are local to each observation: never infer a winner from a slot or an absent reading.
function renderVisualComparisons(target,ledger){
 const sides=['left','right'];
 const validSide=side=>critiqueId(side?.candidate_id)&&critiqueHash(side.snapshot)&&critiqueHash(side.sha256);
 const pairs=array(ledger?.visual_comparisons).slice(0,96).filter(pair=>
  critiqueId(pair.pair)&&validSide(pair.left)&&validSide(pair.right)&&pair.left.candidate_id!==pair.right.candidate_id&&
  critiqueText(pair.route,300).startsWith('/')&&critiqueText(pair.state,70)&&Array.isArray(pair.viewport)&&
  pair.viewport.length===2&&pair.viewport.every(n=>Number.isSafeInteger(n)&&n>0&&n<=8192));
 if(!pairs.length)return;
 const section=el('section','visual-readings');section.setAttribute('aria-labelledby','visual-readings-title');
 const h=el('h3','','Confronto delle immagini');h.id='visual-readings-title';section.append(h,note('Due osservazioni distinte sulle immagini. Non misurano il gradimento delle persone né la riuscita di un compito.'));
 const titleFor=id=>critiqueText(currentItem(model.candidates,id)?.title||currentItem(model.history,id)?.title,140)||id;
 for(const pair of pairs){
  const card=el('article','visual-reading'),location=el('h4','',critiqueText(pair.route,300)+' · '+critiqueText(pair.state,70)+' · '+pair.viewport.join(' × ')+' CSS px');
  const pairNames=el('p','note',titleFor(pair.left.candidate_id)+' / '+titleFor(pair.right.candidate_id));card.append(location,pairNames);
  const items=el('dl','finding-notes');
  for(const [key,label] of [['visual_character','Carattere visivo'],['task_affordance','Chiarezza dell’azione visibile']]){
   const r=pair.readings?.[key],observed=critiqueText(r?.observation,420);
   let outcome='';
   if(sides.includes(r?.leans))outcome=titleFor(pair[r.leans].candidate_id);
   if(r?.leans==='no_clear_difference')outcome='Nessuna differenza netta';
   if(r?.leans==='neither')outcome='Nessuna delle due';
   findingTerm(items,label,outcome&&observed?outcome+' · '+observed:'Non osservata');
  }
  card.append(items);section.append(card);
 }
 target.append(section);
}
function renderChecks(){
 if(comparisonNeedsDirection()){
  const section=el('section','comparison-attention');
  section.setAttribute('aria-labelledby','comparison-attention-title');
  const title=el('h3','','Il confronto non ha stabilito una preferenza comune');
  title.id='comparison-attention-title';
  section.append(title,note('Non è stata applicata alcuna modifica. Puoi confrontare le proposte e salvare una direzione come punto di partenza per il prossimo messaggio. La scelta non avvia un’altra verifica e non vale come PASS.'),
    focusKey(btn('Confronta le proposte',()=>setTab('compare'),'secondary'),'comparison-next-step'));
  view().append(section);
 }
 const ledger=model.design_findings;
 const present=ledger?.schema==='design-critique/1'&&critiqueCoverage.has(ledger.coverage);
 if(ledger?.schema==='design-critique/1')renderVisualComparisons(view(),ledger);
 const technical=array(model.evidence);
 const renderTechnical=(item,e)=>{
  fields(item,e.label||e.id,e.detail,word(e.status));
  if(['PASS','OPEN','FAIL','ERROR'].includes(e.status))item.dataset.technicalStatus=e.status;
 };
 if(!present){
  list('Non ci sono ancora verifiche.','I controlli del browser saranno elencati con esito e motivazione. Un controllo mancante non equivale a un passaggio riuscito.',technical,renderTechnical);
  return;
 }
 const technicalArea=el('section','checks-technical');
 technicalArea.setAttribute('aria-labelledby','technical-checks-heading');
 const heading=el('h3','','Controlli tecnici');heading.id='technical-checks-heading';
 technicalArea.append(heading);
 if(technical.length)list('','',technical,renderTechnical,technicalArea);
 else technicalArea.append(note('Non sono ancora registrati esiti tecnici per questa lavorazione.'));
 view().append(technicalArea);
 renderDesignFindings(view(),ledger);
}
function canPurgeEvidence(run){
 return typeof run?.id==='string'&&run.id!==''&&run.can_purge===true&&
  ['completed','failed','cancelled'].includes(run.state)&&!run.applied_journal_id;
}
function purgeChangedMessage(){
 return 'La lavorazione è cambiata. Controlla le verifiche e apri di nuovo la conferma.';
}
function confirmPurgeEvidence(){
 const run=model.run;
 if(!p||!s||!canPurgeEvidence(run))return;
 const scope={...context(),run_id:run.id},state=run.state;
 const same=()=>p===scope.project_id&&s===scope.session_id&&
  model.run?.id===scope.run_id&&model.run.state===state&&canPurgeEvidence(model.run);
 const project=currentItem(model.projects,p)?.name||scope.project_id;
 const session=currentItem(model.sessions,s)?.title||scope.session_id;
 show('Elimina le prove salvate',[
  note('Progetto: '+project+' · Sessione: '+session+' · Lavorazione: '+scope.run_id),
  note('Questa operazione non si può annullare. Chiede al motore di eliminare le prove di questa lavorazione; non modifica i file sorgenti del progetto.')
 ],'Elimina le prove',async()=>{
  if(!same())throw Error(purgeChangedMessage());
  await mutate('evidence.purge',{...scope,confirm:true},'Prove eliminate.');
  previews.clear();
 });
 modal.purgeScopeIsCurrent=same;
}
function renderWork(){
 const v=view(),prev=v.scrollTop,oldFocus=document.activeElement,hasFocus=v.contains(oldFocus);
 const activeState=tab==='preview'?[device,previewMode,selectedPreview,model.preview_id,array(model.candidates).find(c=>c.selected)?.id]:tab==='compare'?[previewMode,comparePair,model.run?.id,model.candidates,model.preview_id,model.evidence,model.run?.verdict,model.run?.state,model.run?.attention,model.run?.can_reject]:tab==='activity'?[model.events,model.run]:tab==='history'?[model.history,model.run,model.preview_id,selectedPreview]:tab==='checks'?[model.evidence,model.run,model.design_findings,model.candidates,model.history]:[model.references];const stamp=JSON.stringify([tab,p,s,activeState]);if(v.dataset.render===stamp)return;v.dataset.render=stamp;rememberRationales(v);for(const o of observers)o.disconnect();observers.clear();v.replaceChildren();$('#work-section').value=tab;$('#work-title').textContent=captions[tab];for(const b of $$('#tabs button')){if(b.dataset.tab===tab)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
 if(tab==='preview')renderPreview();
 if(tab==='compare')renderCompare();
 if(tab==='research')list('La ricerca partirà dal tuo obiettivo.','Qui vedrai le fonti scelte, cosa si può riutilizzare e perché. Una scheda senza immagini non è una prova visiva.',array(model.references),(li,r)=>{fields(li,r.title||r.id,r.summary,word(r.role));li.append(el('small','',[word(r.rights),r.origin].filter(Boolean).join(' · ')));});
 if(tab==='activity'){list('Nessuna attività registrata.','Quando parte una lavorazione vedrai le fasi reali e i relativi esiti.',array(model.events),(li,e)=>fields(li,e.label||word(e.phase),e.detail));if(model.run?.state==='running')v.append(btn('Ferma la lavorazione',()=>action(()=>mutate('run.cancel',{...context(),run_id:model.run.id},'Arresto richiesto.'))));}
 if(tab==='checks')renderChecks();
 if(tab==='checks'&&canPurgeEvidence(model.run)){
  v.append(btn('Elimina le prove salvate',confirmPurgeEvidence,'secondary'));
 }
 if(tab==='history')list('La cronologia è ancora vuota.','Le versioni effettivamente salvate potranno essere ripristinate da qui.',array(model.history),(li,r)=>{fields(li,r.title||r.id,r.detail,r.current?'Attuale':'');if(!r.current)li.append(btn('Ripristina l’anteprima',()=>restoreDialog(r),'quiet'));});
 if(tab==='history'){renderJournals(v);if(model.run?.can_export){const scope={...context(),run_id:model.run.id};v.append(btn('Esporta la guida di design',()=>show('Esporta in una nuova cartella',[note('Include il brief e le decisioni. Conservali in uno spazio privato. Nessun file esistente sarà sostituito.'),field('Percorso assoluto di una nuova cartella','path','text','',{required:true,max:2048,placeholder:'/home/utente/Documenti/Guida progetto'})],'Esporta',d=>mutate('version.export',{...scope,path:d.path.trim(),confirm:true},'Guida e token esportati in una nuova cartella.')),'secondary'));}}
 if(hasFocus&&oldFocus!==v){
  const controls=[...v.querySelectorAll('button,select,summary')];
  const byKey=key=>key?controls.find(x=>x.dataset.focusKey===key):null;
  const match=byKey(oldFocus.dataset.focusKey)||byKey(oldFocus.dataset.focusOtherwise)||
    (oldFocus.dataset.focusKey?null:controls.find(x=>x.textContent===oldFocus.textContent))||navTarget();
  match?.focus({preventScroll:true});
 }
 v.scrollTop=prev;
}
function renderJournals(v){
 const run=model.run;if(!run)return;
 const journals=array(run.journals);
 const blocked=journals.some(j=>j.state==='conflict'||j.state==='prepared');
 const matching=!selectedPreview||selectedPreview===model.preview_id;
 const scoped={...context(),run_id:run.id};
 const open=(title,body,label,op,reply,extra={})=>show(title,[note(body)],label,()=>mutate(op,{...scoped,...extra},reply));
 if(journals.length){
  const area=el('section','version-journals');area.setAttribute('aria-label','Registro delle modifiche ai file');
  const ul=el('ul','list');area.append(el('h3','','Modifiche ai file'),ul);
  for(const journal of journals){
   const li=el('li','entry');
   const kind=journal.kind==='restore'?'Ripristino dei file':'Applicazione ai file';
   const state={prepared:'Interrotta',applied:'Completata',reverted:'Annullata',conflict:'Conflitto'}[journal.state]||'Da verificare';
   const description=journal.state==='conflict'?'Il motore ha rilevato modifiche esterne e ha sospeso questa operazione per preservarle. Nessuna azione automatica disponibile.':journal.state==='prepared'?'L’operazione autorizzata non è terminata. Il motore ricontrollerà lo stato dei file prima di riprenderla.':'';
   fields(li,kind,description,state);
   if(journal.state==='prepared'&&journal.can_resume===true&&!journals.some(j=>j.state==='conflict')){
    li.append(btn('Riprendi operazione',()=>open('Riprendi l’operazione interrotta',
     'Il motore ripete i controlli sui file dell’operazione già autorizzata. Se un file è cambiato esternamente, si ferma e conserva le tue modifiche.',
     'Riprendi ai file','journal.resume','Operazione ripresa.',{journal_id:journal.id}),'secondary'));
   }
   if(!blocked&&journal.can_undo===true&&journal.id===run.applied_journal_id){
    li.append(btn('Annulla l’applicazione ai file',()=>open('Annulla l’applicazione',
     'Ripristina soltanto i file registrati in questa applicazione. Le modifiche successive non saranno sovrascritte in caso di conflitto.',
     'Ripristina i file','version.undo','File ripristinati.',{journal_id:journal.id}),'secondary'));
   }
   ul.append(li);
  }
  v.append(area);
 }
 if(!blocked&&run.can_apply===true){
  if(!matching){v.append(note('Stai esplorando un’altra anteprima: l’applicazione resta disattivata finché non torni alla versione verificata.'));return;}
  v.append(btn('Applica al progetto',()=>open('Applica la versione verificata',
   'Verranno modificati i file autorizzati del progetto. Il motore ricontrolla la versione e le modifiche locali prima di procedere. Se trova un conflitto, si ferma.',
   'Applica ai file','version.apply','Versione applicata al progetto.'),'primary'));
 }
}
function navTarget(){return $('#work-section').getClientRects().length?$('#work-section'):$('#tabs [aria-current]')}
function setTab(k){tab=k;tabBySession.set(chatKey(),k);view().dataset.render='';renderWork();view().scrollTop=0;}
for(const b of $$('#tabs button'))b.onclick=()=>setTab(b.dataset.tab);
$('#work-section').onchange=e=>setTab(e.currentTarget.value);
for(const b of $$('.mobile-switch button'))b.onclick=()=>choosePane(b.dataset.pane);
function closeRail(){const rail=$('#rail');if(rail.classList.contains('open')){$('#rail-open').setAttribute('aria-expanded','false');rail.classList.remove('open');$('#stage').inert=false;$('.topbar').inert=false;$('#rail-open').focus();}}
$('#rail-open').onclick=()=>{$('#rail').classList.add('open');$('#stage').inert=true;$('.topbar').inert=true;$('#rail-open').setAttribute('aria-expanded','true');$('#rail-close').focus()};$('#rail-close').onclick=closeRail;
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('dialog[open]'))closeRail();});
matchMedia('(max-width:850px)').addEventListener('change',ev=>{if(!ev.matches)closeRail();if(document.activeElement===$('#work-section')||$('#tabs').contains(document.activeElement))navTarget()?.focus({preventScroll:true});});
const dialog=$('#dialog');
function dismiss({restoreTrigger=true}={}){
 if(!dialog.open)return;
 const trigger=restoreTrigger?modal?.trigger:null;
 const discardRejectNote=!!modal?.rejectScope;
 modal=null;dialog.close();dialog.returnValue='';
 if(discardRejectNote)$('#dialog-body').replaceChildren();
 syncButtons();
 const returnTo=trigger?.isConnected&&!trigger.disabled&&trigger.getClientRects().length?trigger:
  (!$('#directions').hidden?$('#directions'):navTarget()?.getClientRects().length&&$('#stage').classList.contains('show-work')?navTarget():$('#brief'));
 returnTo?.focus?.();
}
function modalProgress(submitting){
 $('#dialog-cancel').textContent=submitting?'Chiudi finestra':'Annulla';
 $('#dialog-progress').textContent=submitting?'Richiesta in corso. Chiudere la finestra non annulla la richiesta.':
  modal?.rejectScope?.sent?'Controlla lo stato delle proposte prima di decidere di nuovo.':'';
 syncButtons();
}
function field(title,name,type='text',value='',opts={}){const lab=el('label','field'),caption=el('span','',title),uid='field-'+name;caption.id=uid+'-label';lab.htmlFor=uid;lab.append(caption);let c;
 if(type==='select'){c=el('select');for(const [v,t] of opts.items){const o=el('option','',t);o.value=v;c.append(o)}c.value=value;}
 else if(type==='textarea'){c=el('textarea');c.rows=3;c.value=value;}
 else {c=el('input');c.type=type;if(type==='checkbox')c.checked=!!value;else c.value=value;}
 c.name=name;c.id=uid;c.setAttribute('aria-labelledby',caption.id);if(opts.required)c.required=true;if(type==='text'||type==='textarea')c.maxLength=opts.max||500;if(opts.placeholder)c.placeholder=opts.placeholder;lab.append(c);if(opts.help){const hint=el('small','',opts.help);hint.id=uid+'-help';c.setAttribute('aria-describedby',hint.id);lab.append(hint);}return lab;}
function show(title,nodes,submit,onSubmit){
 const opened=modal={trigger:document.activeElement,onSubmit,submitting:false};
 $('#dialog-title').textContent=title;$('#dialog-body').replaceChildren(...nodes);
 $('#dialog-submit').textContent=submit;$('#dialog-error').textContent='';modalProgress(false);
 if(!dialog.open)dialog.showModal();
 (dialog.querySelector('input,textarea,select')||$('#dialog-cancel')).focus();
 return ()=>modal===opened&&dialog.open;
}
$('#dialog-x').onclick=$('#dialog-cancel').onclick=dismiss;dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss()});
$('#dialog-form').onsubmit=async e=>{
 e.preventDefault();
 const current=modal;
 if(busy||!current||current.submitting||!guardRejectDialog())return;
 const data=Object.fromEntries(new FormData(e.target));$('#dialog-error').textContent='';
 current.submitting=true;modalProgress(true);
 try{await current.onSubmit(data);if(modal===current)dismiss();}
 catch(x){if(modal===current)$('#dialog-error').textContent=x.message;}
 finally{if(modal===current){current.submitting=false;modalProgress(false);}}
};
function projectDialog(){show('Apri un progetto',[field('Nome','name','text','',{required:true,max:120,placeholder:'Es. Agenda dello studio'}),field('Cartella esistente (facoltativa)','path','text','',{help:'Lascia vuoto per creare uno spazio gestito dall’app. Indica solo una cartella che vuoi autorizzare.',max:2048})],'Apri progetto',async d=>{const name=d.name.trim();if(!name)throw Error('Indica un nome.');await mutate('project.create',{name,...d.path.trim()&&{path:d.path.trim()}},'Progetto aperto.')});}
function sessionDialog(){show('Nuova sessione',[field('Titolo della conversazione','title','text','',{required:true,max:160,placeholder:'Es. Migliorare la pagina appuntamenti'})],'Crea sessione',async d=>{const title=d.title.trim();if(!title)throw Error('Indica un titolo.');await mutate('session.create',{project_id:p,title},'Sessione creata.')});}
function rejectSeries(){
 const run=model.run;
 const validId=id=>typeof id==='string'&&id.length>0&&id.length<=128&&!/[^a-zA-Z0-9_-]/.test(id);
 if(!p||!s||model.project_id!==p||model.session_id!==s||model.studio||
    run?.can_reject!==true||!validId(run.id))return null;
 const candidates=model.candidates;
 if(!Array.isArray(candidates)||!candidates.length||
    candidates.some(c=>!validId(c?.id)||
      typeof c.digest!=='string'||c.digest.length!==64||/[^0-9a-f]/.test(c.digest))||
    new Set(candidates.map(c=>c.id)).size!==candidates.length)return null;
 const pins=candidates.map(c=>[c.id,c.digest]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
 return {scope:context(),key:chatKey(),navigation:workspaceNavigation,series:JSON.stringify([run.id,pins]),
  titles:candidates.map((c,i)=>typeof c.title==='string'&&c.title.trim()?c.title:'Proposta '+(i+1))};
}
const rejectSeriesChanged='Le proposte sono cambiate. Il rifiuto non è stato inviato. Ricontrolla le alternative.';
function sameRejectContext(rejection){
 return chatKey()===rejection.key&&workspaceNavigation===rejection.navigation;
}
function guardRejectDialog(){
 const current=modal,rejection=current?.rejectScope;
 if(!rejection)return true;
 if(!sameRejectContext(rejection)){dismiss({restoreTrigger:false});return false;}
 if(current.submitting)return true;
 if(!rejection.invalidated&&rejectSeries()?.series!==rejection.series){
  rejection.invalidated=true;
  if(!rejection.sent)$('#dialog-error').textContent=rejectSeriesChanged;
  const submitFocused=document.activeElement===$('#dialog-submit');
  syncButtons();
  if(submitFocused)($('#dialog-body').querySelector('textarea')||$('#dialog-cancel')).focus({preventScroll:true});
 }
 return !rejection.invalidated&&!rejection.sent;
}
function rejectDialog(snapshot){
 if(!sameRejectContext(snapshot)){
  toast('La sessione è cambiata. Il rifiuto non è stato inviato. Riapri le alternative correnti.');return;
 }
 if(rejectSeries()?.series!==snapshot.series){toast(rejectSeriesChanged);return;}
 const list=el('ul');
 for(const title of snapshot.titles)list.append(el('li','',title));
 const rejection={...snapshot,invalidated:false,sent:false},many=snapshot.titles.length>1;
 const explanation=many?'Rifiuti l’intera serie ('+snapshot.titles.length+' proposte), anche quelle non affiancate nel confronto.':
  'Rifiuti l’unica proposta di questa serie.';
 show(many?'Rifiuta tutte le proposte':'Rifiuta la proposta',[note(explanation+' Si avvia una nuova ricerca senza selezionare una proposta.'),list,
  field('Nota per l’agente (facoltativa)','reason','textarea','',{max:2000})],many?'Rifiuta tutte':'Rifiuta la proposta',d=>{
  const reason=d.reason.trim();
  rejection.sent=true;
  return mutate('candidate.reject_all',{...rejection.scope,reason},'Alternative rifiutate.');
 });
 modal.rejectScope=rejection;
}
function restoreDialog(r){show('Ripristina l’anteprima',[note('Vuoi rivedere «'+(r.title||r.id)+'»? Cambia soltanto la versione mostrata: i file del progetto non vengono sostituiti.')],'Ripristina',()=>mutate('history.restore',{...context(),revision_id:r.id},'Anteprima ripristinata.'))}
function settingsDialog(){
 const projectId=p;
 if(!projectId||model.project_id!==projectId){toast('Attendi il caricamento del progetto prima di aprire le impostazioni.');return;}
 const cfg=model.settings||{},[motor,modelField]=projectProviderFields(field,cfg,model.providers);
 const profile=field('Profilo','profile','select',cfg.profile||'studio',{items:[['fast','Rapido'],['studio','Studio'],['flagship','Approfondito']]});
 const research=field('Consenti la ricerca online di riferimenti pubblici','online_research','checkbox',cfg.offline===false&&cfg.online_research===true,{help:'Facoltativa: permette al motore una ricerca di metadati pubblici senza account. Non autorizza l’invio di brief o immagini al modello remoto.'});
 const remote=field('Consenti di inviare brief e immagini al provider remoto selezionato','allow_remote','checkbox',cfg.allow_remote===true,{help:'La proposta resta locale se non scegli un provider remoto. La sua quota può essere consumata; nessun passaggio automatico a crediti API.'});
 const initial={provider:motor.querySelector('select').value,model:modelField.querySelector('input').value.trim(),
  profile:profile.querySelector('select').value,research:research.querySelector('input').checked,remote:remote.querySelector('input').checked};
 show('Impostazioni del progetto',[motor,modelField,profile,research,remote],'Salva impostazioni',d=>{
  if(p!==projectId||model.project_id!==projectId)throw Error('Il progetto è cambiato. Chiudi e riapri le sue impostazioni.');
  const chosenModel=d.model.trim(),allow=d.allow_remote==='on',online=d.online_research==='on',changes={};
  // The runtime merges present fields. Do not replay an old form's unrelated values.
  if(d.profile!==initial.profile)changes.profile=d.profile;
  if(online!==initial.research){changes.online_research=online;changes.offline=!online;}
  if(d.provider!==initial.provider||chosenModel!==initial.model||allow&&!initial.remote){
   // Keep the accepted destination and its displayed permission together, as in the full form.
   changes.provider=d.provider;changes.model=chosenModel;changes.allow_remote=allow;
  }else if(!allow&&initial.remote){changes.allow_remote=false;}
  if(Object.keys(changes).length)return mutate('settings.update',{project_id:projectId,...changes},'Impostazioni salvate.');
 });
}
$('#new-project').onclick=projectDialog;$('#new-session').onclick=sessionDialog;$('#settings-open').onclick=settingsDialog;$('#retry').onclick=()=>load(true);
$('#brief').oninput=()=>{const key=chatKey();drafts.set(key,$('#brief').value);briefEdits.set(key,Symbol());syncButtons()};
$('#brief').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!e.repeat&&!$('#send').disabled)$('#chat-form').requestSubmit();}};
const researchEnabled=()=>model.settings?.online_research===true&&model.settings?.offline===false;
// This only fills in the editable address. A brief never grants web access.
function briefPage(){
 if(!researchEnabled())return '';
 const links=$('#brief').value.match(/https:\/\/[^\s<>"'«»]+/gi)||[];
 if(links.length!==1)return '';
 const page=links[0].replace(/[.,;:!)\]]+$/,'');
 return /^https:\/\/[^/@?#\s\\]+(?:\/[^?#\\\s]*)?$/i.test(page)&&page.length<=768&&URL.canParse(page)?page:'';
}
function siteDialog(submit,existing=[],locked=false,initial=false){
 if(!initial&&!researchEnabled()){
  settingsDialog();
  $('#field-online_research').focus();
  return;
 }
 const form=el('div','site-form'),key=chatKey(),navigation=workspaceNavigation;
 const address=field('Pagina pubblica','public_page','url',initial?briefPage():'',{required:!initial,placeholder:'https://…'});
 const consent=field('Autorizzo la lettura di questa pagina','confirm','checkbox');
 const scope=field('Estendi la ricerca sullo stesso sito','explore_site','checkbox',false,
  {help:'Autorizza anche la lettura di robots.txt e fino a tre pagine collegate, ad esempio galleria e sedi. I collegamenti esterni restano da verificare.'});
 const previews=field('Carica fino a 6 anteprime dallo stesso sito','previews','checkbox',false,
  {help:'Cerca prima il marchio e le foto nelle pagine appena lette. Gli altri domini richiedono un consenso separato. Nessuna importazione automatica.'});
 const input=address.querySelector('input'),check=consent.querySelector('input');
 input.maxLength=768;input.autocomplete='off';input.spellcheck=false;
 if(researchEnabled()){
  form.append(note('Cerchiamo metadati pubblici a partire dalla pagina HTTPS indicata. Il sito non riceve il brief. Le immagini si aprono su richiesta.'),address,consent,scope,previews);
 }else{
  form.append(note('La ricerca online è disattivata per questo progetto.'),btn('Apri impostazioni',()=>{dismiss();settingsDialog()}));
 }
 const suggested=new Set();
 if(!locked){
  const group=el('fieldset');
  group.append(el('legend','','Materiali obbligatori per il sito'));
  for(const [kind,label] of [['logo','Logo originale'],['photo','Foto reale']]){
   if(existing.includes(kind))group.append(note('Già obbligatorio · '+label));
   else{
    const option=field(label,kind,'checkbox'),box=option.querySelector('input');
    if(initial){suggested.add(box);box.onchange=()=>suggested.delete(box);}
    group.append(option);
   }
  }
  group.append(note('Prima di creare le tavole dovrai identificare e autorizzare i materiali richiesti.'));
  form.append(group);
 }
 function change(){
  const search=!initial||!!input.value.trim();
  for(const box of suggested)box.checked=search;
  check.checked=false;check.required=search;consent.hidden=!search;
  scope.hidden=!search;scope.querySelector('input').checked=false;
  previews.hidden=!search;previews.querySelector('input').checked=false;
  $('#dialog-submit').textContent=initial?(search?'Invia e cerca':'Invia brief'):'Cerca metadati';
 }
 input.oninput=change;
 show('Sito e materiali',[form],'Invia brief',async d=>{
  const owner=modal;
  if(chatKey()!==key||initial&&navigation!==workspaceNavigation)throw Error('La sessione è cambiata. Riapri la finestra.');
  const page=d.public_page?.trim();
  if(page||!initial){
   if(!researchEnabled())throw Error(siteErrors.RESEARCH_OFFLINE);
   if(!/^https:\/\/[^/@?#\s\\]+(?:\/[^?#\\\s]*)?$/i.test(page))throw Error(siteErrors.PUBLIC_PAGE_REQUIRED);
   if(!d.confirm)throw Error(siteErrors.RESEARCH_CONFIRM_REQUIRED);
  }
  const required_materials=['logo','photo'].filter(kind=>d[kind]);
  const before=model.studio?.surveys?.length||0;
  const confirmed=await submit(page,{...required_materials.length&&{required_materials},...page&&d.explore_site&&{explore_site:true}});
  if(page&&d.previews&&chatKey()===key&&researchEnabled()&&
     (!initial||confirmed===true&&modal===owner&&navigation===workspaceNavigation))gallery.previewSite(page,before);
 });
 change();
}
async function sendBrief(options={}){
 if(busy||!composerReady())return;
 const c=$('#brief'),raw=c.value,text=raw.trim(),key=chatKey();
 if(!text)return;
 const scope=context(),navigation=workspaceNavigation,edit=briefEdits.get(key);
 const ownsView=()=>workspaceNavigation===navigation&&chatKey()===key;
 const fromComposer=$('#chat-form').contains(document.activeElement);
 busy=true;const submittedAt=++epoch;
 gallery.clearLibraryCriterion();syncButtons();
 try{
  let answer;
  try{
   answer=await rpc('message.send',{...scope,text,...options});
   if(answer?.project_id!==scope.project_id||answer.session_id!==scope.session_id||
      answer.brief!==text||answer.state!=='research'||answer.revision!==1||answer.round!==1||answer.view!=='gallery')
    throw Error('UNCONFIRMED_BRIEF');
  }catch(error){
   if(!ownsView())return;
   if(['PROJECT_BUSY','INVALID_text','INVALID_BRIEF','STUDIO_ALREADY_OPEN'].includes(error?.code)||
      Object.hasOwn(siteErrors,error?.code))throw error;
   // A transport error or an incomplete reply is not a recorded refusal.
   throw Error('Invio non confermato. Controlla lo stato dello studio prima di riprovare.');
  }
  // The acknowledged session is already open even if the workspace read fails.
  // Never send a second brief from an older projection of that session.
  awaitingStudio.set(key,Symbol());
  // An acknowledgment commits the submitted text, not the current textarea
  // or another session's draft. Preserve any edits made during the request.
  const currentDraft=key===chatKey()?c.value:drafts.get(key);
  const sameDraft=briefEdits.get(key)===edit&&currentDraft===raw;
  if(sameDraft){
   drafts.delete(key);briefEdits.delete(key);
   if(key===chatKey())c.value='';
  }
  if(!ownsView())return false;
  try{await refresh(true,scope)}
  catch{
   if(ownsView())fatal('Brief inviato. Impossibile aggiornare lo studio. Riprova ad aggiornare, senza inviare di nuovo.');
   return false;
  }
  if(!ownsView())return false;
  if(awaitingStudio.has(key)){
   fatal('Brief inviato. Lo studio non è ancora visibile. Aggiorna la vista, senza inviare di nuovo.');
   return false;
  }
  if(fromComposer&&sameDraft)requestAnimationFrame(()=>setTimeout(()=>{
   // Chromium releases the hidden composer's focus after the frame.
   if(epoch!==submittedAt||!ownsView()||briefEdits.has(key)||$('#dialog').open||document.activeElement!==document.body)return;
   const research=$('#directions');
   if(model.studio&&!research.hidden)research.focus({preventScroll:true});
  },0));
  $('#chat-feed').scrollTop=$('#chat-feed').scrollHeight;
  // Only the original opening can lead to the optional, already-consented preview.
  const opened=model.studio;
  return opened?.brief===text&&opened.state===answer.state&&opened.revision===answer.revision&&
   opened.round===answer.round&&opened.view===answer.view;
 }finally{busy=false;syncButtons();}
}
$('#site-brief').onclick=()=>{
 if(!$('#brief').value.trim()){$('#brief').focus();toast('Scrivi prima il brief.');return;}
 siteDialog((public_page,materials)=>sendBrief({public_page,...materials}),[],false,true);
};
$('#chat-form').onsubmit=e=>{
 e.preventDefault();
 if(busy||!composerReady())return;
 if(briefPage())$('#site-brief').click();
 else action(()=>sendBrief());
};
syncButtons();load();setInterval(async()=>{if(polling||busy||materialReads||!tokenReady||document.visibilityState==='hidden')return;polling=true;try{await refresh()}catch(e){fatal(e.message)}finally{polling=false}},2000);
