import {localDraftPairPanel} from './draft-pair.js';
import {browseLibrary,methodPicker,dimensions,referenceRole} from './library.js';
import {localPlanTarget,openLocalPlan} from './studio-plan.js';
const views={desktop:'Desktop',mobile:'Mobile',interior:'Interno',interaction:'Interazione'};
const ord=n=>String(n+1).padStart(2,'0');
const materialNames={photo:'foto reale',logo:'logo originale'};
const knownMaterials=list=>Array.isArray(list)&&new Set(list).size===list.length&&
 list.every(k=>typeof k==='string'&&Object.hasOwn(materialNames,k));
// Non-empty requirements must be paired with the current projector's answer.
// Old no-requirement documents never needed a missing_materials field.
function savedStudyMaterials(value){
 const required=value?.required_materials===undefined?[]:value.required_materials;
 if(!knownMaterials(required))return null;
 const missing=value?.missing_materials;
 if(missing===undefined)return required.length?null:[];
 return knownMaterials(missing)&&missing.every(k=>required.includes(k))?missing:null;
}


const auditImpacts=Object.freeze({critical:'Critica',serious:'Grave',moderate:'Moderata',minor:'Lieve'});
const auditLabels=Object.freeze({
 'label-content-name-mismatch':['L’etichetta visibile non coincide con il nome accessibile.','Includi nel nome accessibile le parole mostrate sul controllo; aggiungi il contesto dopo di esse.'],
 'button-name':['Un pulsante non ha un nome accessibile.','Dagli un testo visibile o un nome accessibile che descriva l’azione.'],
 'link-name':['Un link non ha un nome accessibile.','Usa un testo che dica dove porta il link.'],
 'image-alt':['Manca il testo alternativo di un’immagine.','Descrivi le immagini informative; per quelle decorative indica che non vanno annunciate.'],
 'color-contrast':['Il contrasto del testo può essere insufficiente.','Aumenta la differenza tra testo e sfondo; ricontrolla anche al focus.']
});
// studio.get exposes the outcome of an attempt for this round only. A missing
// or unknown reason is neither a failed comparison nor proof of a running job.
const delegationReasons=Object.freeze({
 DELEGATION_NO_UNIQUE_PASS:'dal confronto non emerge un’unica direzione idonea.',
 DELEGATION_EVIDENCE_INCOMPLETE:'le verifiche incomplete non permettono di scegliere.',
 DELEGATION_REVOKED:'l’autorizzazione è stata revocata.',
 DELEGATION_ENVIRONMENT_CHANGED:'l’ambiente di verifica è cambiato.',
 DELEGATION_CONTEXT_CHANGED:'il contesto del confronto è cambiato.',
 DELEGATION_FINAL_RESERVE_UNAVAILABLE:'il tempo riservato alla verifica finale non è sufficiente.'
});
const validDecisionId=id=>typeof id==='string'&&id.length>0&&id.length<=128&&!/[^a-zA-Z0-9_-]/.test(id);
const validDecisionDigest=sha=>typeof sha==='string'&&sha.length===64&&!/[^0-9a-f]/.test(sha);
// Both the actor and its subject must come from the same current Studio document.
// Historical series, favorites and the current report cannot fill a missing actor.
function directionDecision(doc,key){
 if(!validDecisionId(doc.project_id)||!validDecisionId(doc.session_id)||
    key!==JSON.stringify([doc.project_id,doc.session_id])||!Number.isSafeInteger(doc.round)||doc.round<1||
    !Number.isSafeInteger(doc.revision)||doc.revision<1||doc.recovery_notice||
    !['selected','review','revision_requested'].includes(doc.state)||!validDecisionId(doc.chosen))return null;
 const matches=doc.boards.filter(b=>b?.id===doc.chosen);
 if(matches.length!==1)return null;
 const board=matches[0];
 const actor=doc.delegation_armed===true?null:doc.selected_by==='user'?'user':
  doc.selected_by==='system'&&doc.state!=='selected'&&doc.delegation_attempted===true&&
   doc.delegation_armed===false&&doc.delegation_reason===null?'system':null;
 const title=typeof board.title==='string'&&board.title.trim()?board.title:'Tavola senza titolo';
 return {id:board.id,title,actor,round:doc.round,revision:doc.revision};
}
function directionOpening(doc,decision){
 if(!decision?.actor||!Array.isArray(doc.versions)||!validDecisionId(doc.active_version)||
    !['review','revision_requested'].includes(doc.state))return null;
 const roots=doc.versions.filter(v=>v?.board_id===decision.id&&v.parent===null);
 if(roots.length!==1||roots[0].run_id!==doc.active_version||!validDecisionDigest(roots[0].sha256)||
    doc.versions.filter(v=>v?.run_id===doc.active_version).length!==1)return null;
 const version=roots[0];
 if(!Array.isArray(version.captures))return null;
 const opening=version.captures.find(c=>validDecisionDigest(c?.sha256)&&c.state==='ready'&&
  typeof c.route==='string'&&c.route.startsWith('/')&&!c.route.startsWith('//')&&c.step==null&&
  typeof c.viewport==='string'&&/^[1-9][0-9]{0,3}x[1-9][0-9]{0,3}$/.test(c.viewport)&&
  version.captures.filter(v=>v?.viewport===c.viewport).length===1);
 return opening?{run:version.run_id,entry:version.sha256,viewport:opening.viewport,
  sha256:opening.sha256,route:opening.route}:null;
}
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

// Branded by the bridge decoder, never by matching localized error text.
export class StudioProposalCallLimit extends Error {
 constructor(){super(explorationError('CALL_LIMIT'));}
}

// The public run projection carries the previous request, not the current
// budget balance. A rejected round retains runs for budget accounting.
const boundedInt=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
function previousLocalRequest(doc,session){
 if(!doc||!doc.project_id||!doc.session_id||session!==JSON.stringify([doc.project_id,doc.session_id])||
    !validDecisionId(doc.project_id)||!validDecisionId(doc.session_id)||
    !Number.isSafeInteger(doc.revision)||doc.revision<2||!Number.isSafeInteger(doc.round)||doc.round<1||
    !['research','gallery'].includes(doc.state)||doc.chosen||doc.recovery_notice||
    doc.missing_materials!=null&&(!Array.isArray(doc.missing_materials)||doc.missing_materials.length)||
    !Array.isArray(doc.explorations)||!Array.isArray(doc.studies)||!Array.isArray(doc.boards))return null;
 const run=doc.explorations.at(-1),req=run?.request;
 if(!run||!validDecisionId(run.id)||run.lease_version!==1||run.reserved_seconds!=null||
    !Number.isSafeInteger(run.elapsed_seconds)||run.elapsed_seconds<1||
    !req||Array.isArray(req)||typeof req!=='object'||
    Object.keys(req).some(name=>!['revision','engine','max_studies','max_calls','max_seconds','max_new_tokens','study_id'].includes(name))||
    // The engine commits creation and settlement; a confirmed stop also
    // commits an intermediate cancellation before the worker acknowledges.
    !boundedInt(req.revision,1,doc.revision-(run.status==='cancelled'?3:2))||!['compact','qwen3_vl'].includes(req.engine)||
    !boundedInt(req.max_studies,1,5)||!boundedInt(req.max_seconds,1,900)||
    !boundedInt(req.max_new_tokens,1,req.engine==='qwen3_vl'?2048:512))return null;
 const explanation=run.status==='cancelled'&&run.reason==null&&run.elapsed_seconds<=req.max_seconds?'La prova precedente è stata fermata.':
  run.status==='open'&&['TIME_LIMIT','WORKER_TIMEOUT'].includes(run.reason)?'La prova precedente si è fermata per tempo esaurito.':null;
 if(!explanation)return null;
 const studyId=req.study_id;
 if(studyId!==undefined){
  if(!validDecisionId(studyId)||req.max_studies!==1||req.max_calls!==1||
     doc.boards.some(b=>b.study_id===studyId))return null;
  const matches=doc.studies.filter(study=>study.id===studyId);
  if(matches.length!==1||matches[0].text_only!==false||typeof matches[0].question!=='string'||!matches[0].question.trim())return null;
 }else if(doc.round!==1||!Array.isArray(doc.history)||doc.history.length||req.max_calls!==req.max_studies+1)return null;
 return {session,round:doc.round,revision:doc.revision,runId:run.id,studyId,explanation,
  engine:req.engine,max_studies:req.max_studies,max_calls:req.max_calls,max_seconds:req.max_seconds,max_new_tokens:req.max_new_tokens};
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

// A shortcut only compares saved opening views. A historical checkpoint
// exposes a step number, not proof that both versions ran the same plan.
function sameSavedOpening(versions,version,format){
 if(typeof format!=='string'||!/^[1-9][0-9]{0,3}x[1-9][0-9]{0,3}$/.test(format)||
    !validDecisionId(version?.run_id)||!validDecisionId(version.parent)||
    version.run_id===version.parent||!validDecisionId(version.board_id))return false;
 const children=versions.filter(v=>v?.run_id===version.run_id);
 const parents=versions.filter(v=>v?.run_id===version.parent);
 if(children.length!==1||children[0]!==version||parents.length!==1||
    parents[0].board_id!==version.board_id)return false;
 const at=v=>{
  const rows=Array.isArray(v?.captures)?v.captures.filter(c=>c?.viewport===format):[];
  return rows.length===1?rows[0]:null;
 };
 const before=at(parents[0]),after=at(version);
 const opening=c=>validDecisionDigest(c?.sha256)&&c.step==null&&c.state==='ready'&&
  typeof c.route==='string'&&c.route.startsWith('/')&&!c.route.startsWith('//')&&!c.route.includes('\\');
 return opening(before)&&opening(after)&&before.route===after.route&&
  before.final_route_sha256===after.final_route_sha256&&
  (before.final_route_sha256===undefined||validDecisionDigest(before.final_route_sha256));
}

// The diagnostic command pins a capture on this version, not anything at a
// similar resolution. Match the ordinary replay used by Version::capture.
function diagnosisShot(doc,version){
 const d=version.diagnosis,step=d?.step??undefined;
 if(!validDecisionId(doc.project_id)||!validDecisionId(doc.session_id)||
    !validDecisionId(version.run_id)||!validDecisionDigest(version.sha256)||
    doc.versions.filter(v=>v?.run_id===version.run_id).length!==1||
    !validDecisionDigest(d?.sha256)||typeof d.viewport!=='string'||
    !/^[1-9][0-9]{0,3}x[1-9][0-9]{0,3}$/.test(d.viewport)||
    (step!==undefined&&(!Number.isSafeInteger(step)||step<1)))return null;
 const images=step===undefined?version.captures:version.checkpoints;
 if(!Array.isArray(images))return null;
 const rows=images.filter(c=>c?.viewport===d.viewport&&(c.step??undefined)===step&&
  (c.reduced_motion===undefined||c.reduced_motion===false));
 if(rows.length!==1)return null;
 const c=rows[0];
 if(c.sha256!==d.sha256||typeof c.route!=='string'||!c.route.startsWith('/')||
    c.route.startsWith('//')||c.route.includes('\\')||typeof c.state!=='string'||!c.state.trim()||
    (step!==undefined&&!validDecisionDigest(c.final_route_sha256)))return null;
 const {sha256,viewport,route,state,final_route_sha256}=c;
 return {sha256,viewport,route,state,step,final_route_sha256};
}
const sameDiagnosisShot=(a,b)=>a&&b&&Object.keys(a).every(k=>a[k]===b[k]);

// A re-opened OPEN version with no recorded views may point to exactly
// one predecessor of the current direction. Do not search the archive.
function previousSavedOpening(doc,key){
 if(!validDecisionId(doc.project_id)||!validDecisionId(doc.session_id)||
    key!==JSON.stringify([doc.project_id,doc.session_id])||
    !Number.isSafeInteger(doc.revision)||doc.revision<1||!Number.isSafeInteger(doc.round)||doc.round<1||
    doc.state!=='review'||!validDecisionId(doc.active_version)||!validDecisionId(doc.chosen)||
    doc.boards.filter(b=>b?.id===doc.chosen).length!==1||
    doc.explorations?.at(-1)?.status==='running')return null;
 const children=doc.versions.filter(v=>v?.run_id===doc.active_version);
 const child=children[0];
 if(children.length!==1||child.board_id!==doc.chosen||!validDecisionDigest(child.sha256)||
    child.technical!=='OPEN'||!Array.isArray(child.captures)||child.captures.length||
    !validDecisionId(child.parent)||child.parent===child.run_id)return null;
 const parents=doc.versions.filter(v=>v?.run_id===child.parent);
 const parent=parents[0],opening=parent?.captures?.[0];
 if(parents.length!==1||parent.board_id!==child.board_id||!validDecisionDigest(parent.sha256)||
    !Array.isArray(parent.captures)||!validDecisionDigest(opening?.sha256)||opening.state!=='ready'||
    opening.step!==undefined||(opening.reduced_motion!==undefined&&opening.reduced_motion!==false)||
    (opening.final_route_sha256!==undefined&&!validDecisionDigest(opening.final_route_sha256))||
    typeof opening.route!=='string'||
    !opening.route.startsWith('/')||opening.route.startsWith('//')||opening.route.includes('\\')||
    typeof opening.viewport!=='string'||!/^[1-9][0-9]{0,3}x[1-9][0-9]{0,3}$/.test(opening.viewport)||
    parent.captures.filter(c=>c?.viewport===opening.viewport).length!==1)return null;
 return {child:child.run_id,run:parent.run_id,snapshot:parent.sha256,sha256:opening.sha256,
  viewport:opening.viewport,route:opening.route,state:opening.state,final_route_sha256:opening.final_route_sha256};
}

export function createGallery(root,{el,btn,show,field,action,sessionDialog,siteDialog,toast,draftPair}){
 let key,doc,send,reload,frame,mode,pair,queue=Promise.resolve();
 let library,returnMode,libraryPanel,localScope,planAuthority;
 let inspected,viewport,compareVersions,step,previewSite,savedParentView;
 let drawnSession,drawnRound,clearDiagnosisEvidence,disposeDraftPair;
 let compositionEpoch=Symbol();
 const sameStudyScope=()=>typeof doc?.project_id==='string'&&!!doc.project_id&&
  typeof doc?.session_id==='string'&&!!doc.session_id&&key===JSON.stringify([doc.project_id,doc.session_id]);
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
 function render(session,value,request,refresh,readLibrary,isCurrent,planScope){
  // Refresh all project-scoped controls. Only the already open editorial
  // view may be replayed, and only across an unchanged scope and policy.
  const samePolicy=!!doc&&!!value&&doc.project_id&&doc.project_id===value.project_id&&
    doc.session_id&&doc.session_id===value.session_id&&session===key&&
    Number.isSafeInteger(doc.round)&&doc.round===value.round&&doc.state===value.state&&
    doc.chosen===value.chosen&&doc.library_revision===value.library_revision&&
    doc.recovery_notice===value.recovery_notice&&running()===(value.explorations?.at(-1)?.status==='running');
  if(doc?.library_revision!==value?.library_revision)images.clear();
  else if((samePolicy&&planAuthority?.generation===planScope?.generation&&planAuthority?.lock===planScope?.lock&&doc.revision===value.revision&&doc.active_version===value.active_version&&
    doc.delegation_attempted===value.delegation_attempted&&doc.delegation_reason===value.delegation_reason&&
    doc.delegation_armed===value.delegation_armed&&doc.window_revoke_receipt===value.window_revoke_receipt&&
    doc.local_draft_pair_receipt===value.local_draft_pair_receipt&&
    doc.local_plan_start===value.local_plan_start&&doc.step_count===value.step_count&&
    JSON.stringify(directionDecision(doc,key))===JSON.stringify(directionDecision(value,session))&&
    JSON.stringify(previousLocalRequest(doc,key))===JSON.stringify(previousLocalRequest(value,session))&&
    JSON.stringify(savedStudyMaterials(doc))===JSON.stringify(savedStudyMaterials(value))&&
    JSON.stringify(doc.versions)===JSON.stringify(value.versions))||
    (!doc&&!value&&session===key))return;
  library=readLibrary;localScope=isCurrent;planAuthority=planScope;
  const libraryRefresh=mode==='library'&&libraryPanel?{
   published:samePolicy?libraryPanel.snapshotPublished():null,
   focus:root.contains(document.activeElement),scrollTop:root.scrollTop
  }:null;
  if(libraryRefresh)libraryPanel.dispose(null);else libraryPanel?.dispose();
  libraryPanel=null;
  root.hidden=!value;
  const entering=!!value&&(session!==key||!doc);
  if(!value||session!==key||doc?.round!==value.round||(!doc?.boards.length&&mode!=='library')){
   openingCapture=false;unavailableCapture=false;savedParentView=undefined;
   images.clear();frame='desktop';mode='gallery';pair=null;root.scrollTop=0;
  }
  if(session!==key||doc?.active_version!==value?.active_version){
   openingCapture=false;unavailableCapture=false;savedParentView=undefined;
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
  if(!doc){disposeDraftPair?.();disposeDraftPair=undefined;root.replaceChildren();return;}
  if(mode==='library'&&libraryBlocked())mode='research';
  draw(libraryRefresh);
 }
 function openLibrary(){mountLibrary();}
 function mountLibrary(refresh=null){
  openingCapture=false;
  if(libraryBlocked()){toast(explorationError('EXPLORATION_RUNNING'));return;}
  disposeDraftPair?.();disposeDraftPair=undefined;
  savedParentView?.invalidate?.();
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
 function decisionPanel(decision){
  const panel=el('section','folio-decision');
  const title=el('h2','','Decisione della serie '+ord(decision.round-1));
  title.id='studio-direction-decision';panel.setAttribute('aria-labelledby',title.id);
  const fields=el('dl');
  const item=(term,value)=>{
   const group=el('div');group.append(el('dt','',term),el('dd','',value));fields.append(group);
  };
  item('Come è stata scelta',decision.actor==='user'?'Scelta manuale':
   decision.actor==='system'?'Selezione automatica tramite Delega':'Autore non attestato');
  panel.append(title,el('p','folio-choice','Direzione scelta · '+decision.title),fields);
  if(decision.actor==='system')panel.append(el('p','note','Questa non è un’approvazione umana.'));
  if(!decision.actor)panel.append(el('p','note','La sessione non consente di attribuire la scelta con certezza.'));
  panel.append(el('p','note','La scelta riguarda la direzione, non la verifica tecnica, il gusto o l’applicazione ai file.'));
  return panel;
 }
 function openFolio(id,previous=undefined){
  savedParentView=previous;
  if(id==='versions'&&!savedParentView)unavailableCapture=false;
  mode=id;draw();root.scrollTop=0;root.focus();
 }
 function previousSavedAction(origin){
  const proof=previousSavedOpening(doc,key),shown=doc,session=key;
  if(!proof||!localScope?.()||(origin==='versions'&&inspected!==proof.child))return null;
  const older=control('Apri la cattura della versione precedente',()=>{
   if(!older.isConnected||doc!==shown||key!==session||mode!==origin||!localScope?.()||
      (origin==='versions'&&inspected!==proof.child)||
      JSON.stringify(previousSavedOpening(doc,key))!==JSON.stringify(proof))return;
   inspected=proof.run;viewport=proof.viewport;step=undefined;compareVersions=false;
   unavailableCapture=true;
   openFolio('versions',{document:shown,session,proof,allowed:true});
  },'secondary');
  return older;
 }
 function draw(libraryRefresh=null){
  disposeDraftPair?.();disposeDraftPair=undefined;
  clearDiagnosisEvidence?.();clearDiagnosisEvidence=undefined;
  previewSite=undefined;
  if(mode==='library'){mountLibrary(libraryRefresh);return;}
  const {boards,chosen,revision,round}=doc;
  // The workspace polls while a keyboard user may be inspecting a card.
  // Titles are not unique; never move focus to a different candidate or project.
  const sameSeries=drawnSession===key&&drawnRound===round;
  const active=sameSeries&&root.contains(document.activeElement)?document.activeElement:null;
  const focusedBoard=active?.closest('article[data-board-id]')?.dataset.boardId;
  const before=active?.getAttribute('aria-label'),summary=active?.matches('.folio-detail > summary');
  const focusedEvidence=active?.dataset.decisionEvidence;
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
  const open=openFolio;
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
   const older=previousSavedAction('gallery');
   if(older)root.append(older);
  }
  const notice=doc.recovery_notice&&explorationError(doc.recovery_notice);
  if(notice){
   const status=el('p','folio-hint',notice);
   status.setAttribute('role','status');root.append(status);
  }
  const run=doc.explorations?.at(-1);
  if(run)root.append(...explorationStatus(run,update));
  const decision=directionDecision(doc,key),opening=directionOpening(doc,decision);
  if(!research&&!review&&decision){
   const panel=decisionPanel(decision);
   if(opening){
    const documentAtRender=doc,session=key;
    const link=control('Apri la cattura della versione iniziale',()=>{
     // This is navigation to an existing capture, not a verification request.
     if(!link.isConnected||!root.contains(link)||doc!==documentAtRender||key!==session||!localScope?.())return;
     const current=directionDecision(doc,key),proof=directionOpening(doc,current);
     if(!current||current.revision!==decision.revision||current.round!==decision.round||
        current.id!==decision.id||current.actor!==decision.actor||!proof||
        JSON.stringify(proof)!==JSON.stringify(opening))return;
     inspected=opening.run;viewport=opening.viewport;step=undefined;compareVersions=false;
     open('versions');
    },'secondary');
    link.dataset.decisionEvidence=JSON.stringify([session,decision.round,decision.id,decision.actor,opening]);
    panel.append(link);
   }
   const owner=doc, eligible=localPlanTarget(owner,key);
   if(planAuthority?.lock&&planAuthority.current()){
    const mounted=planAuthority;
    const inspect=control('Verifica lo stato del piano',()=>{
     if(inspect.isConnected&&root.contains(inspect)&&doc===owner&&planAuthority===mounted&&mounted.current()&&localScope?.())
      return mounted.inspect();
    },'secondary');
    panel.append(el('p','note','Il salvataggio non è confermato. Controlla lo stato prima di preparare un altro piano.'),inspect);
   }else if(eligible&&editable()&&planAuthority?.current?.()){
    const mounted=planAuthority;
    const current=()=>doc===owner&&planAuthority===mounted&&mounted.current()&&!mounted.unresolved()&&localScope?.()&&editable()&&sameStudyScope()&&['gallery','compare'].includes(mode);
    const plan=control('Prepara piano di verifica',()=>{
     if(!plan.isConnected||!root.contains(plan)||!current())return;
     openLocalPlan(eligible,{el,field,show,current,save});
    },'secondary');
    panel.append(el('p','note','Piano guidato: un gesto e un risultato atteso.'),plan);
   }else if(doc.state==='selected'&&Number.isSafeInteger(doc.step_count)&&doc.step_count>=2&&doc.step_count<=40){
    panel.append(el('p','note','Piano di verifica salvato · '+doc.step_count+' passi. Non è un risultato della prova.'));
   }
   root.append(panel);
  }
  let materialFocus;
  if(research)materialFocus=researchView(update);
  else if(review)versionView(update);
  else{
   if(editable()&&sameStudyScope()&&doc.delegation_armed===true&&doc.delegation_attempted===false&&
      !chosen&&doc.state==='gallery'&&typeof doc.window_revoke_receipt==='string'&&/^[A-Za-z0-9_-]{32}$/.test(doc.window_revoke_receipt)){
    const owner=doc,receipt=doc.window_revoke_receipt;
    const current=()=>doc===owner&&sameStudyScope()&&localScope?.()&&editable()&&doc.window_revoke_receipt===receipt;
    const button=control('Revoca Delega',()=>{
     if(!button.isConnected||!root.contains(button)||!current())return;
     let sent=false;
     show('Revocare la Delega per questa serie?',[
      el('p','','La revoca ritira il permesso di scelta automatica per queste due bozze. Le tavole restano disponibili per la scelta manuale.')
     ],'Conferma revoca',async()=>{
      if(sent||!current())throw Error('Conferma non più valida. Chiudi e aggiorna la galleria.');
      sent=true;await save({action:'revoke_window_grant',receipt,confirm:true});
     });
    },'secondary');
    const status=el('div','folio-hint');status.append(el('p','','Delega attiva per questa serie.'),button);root.append(status);
   }
   if(chosen&&!decision){
    root.append(el('p','folio-hint','Decisione della serie corrente non attestata.'));
   }else if(!chosen&&doc.delegation_attempted===true){
    const reason=doc.delegation_reason;
    const message=typeof reason==='string'&&Object.hasOwn(delegationReasons,reason)
     ?delegationReasons[reason]+' La scelta resta a te.'
     :'il tentativo è registrato, ma il suo esito non è confermato. Aggiorna per controllare lo stato.';
    // Passive guidance on reopen, not a new action or a live announcement on every refresh.
    root.append(el('p','folio-hint','Delega: '+message));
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
   const presented=new Map();let syncPair;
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
    const board=boards[index];
    card(article,board,caption,update,decision?.id,comparing&&frame==='desktop'?(img,sha)=>{
     presented.set(board.id,{img,sha});syncPair?.();
    }:null);
    if(openBoards.has(boards[index].id))article.querySelector('.folio-detail').open=true;
    grid.append(article);
   }
   const foot=el('footer','folio-foot');
   foot.append(control('Rifiuta tutte',()=>show('Rifiuta tutte le tavole',[
    el('p','','La serie resterà in cronologia. Si riaprirà la ricerca senza una direzione scelta.'),
    field('Cosa deve cambiare?','reason','textarea','',{required:true,max:1024})
   ],'Rifiuta la serie',d=>update({action:'reject_all',reason:d.reason.trim()}))));
   root.append(grid);
   if(comparing&&editable()&&sameStudyScope()&&boards.length===2&&!chosen&&typeof draftPair==='function'){
    const shown=doc,joined=key;
    const local=localDraftPairPanel({el,btn,receipt:shown.local_draft_pair_receipt,
     boards:list.map(({index})=>boards[index]),run:draftPair,
     current:()=>doc===shown&&key===joined&&mode==='compare'&&sameStudyScope()&&!!localScope?.()});
    if(local){disposeDraftPair=local.dispose;root.append(local.panel);}
   }
   if(comparing&&!running()){syncPair=contrast(boards[pair[0]],boards[pair[1]],update,grid,presented);syncPair?.();}
   if(editable())root.append(foot);
  }
  root.scrollTop=previous;
  if(before||summary){
   const scope=focusedBoard?[...root.querySelectorAll('article[data-board-id]')].find(a=>a.dataset.boardId===focusedBoard):root;
   const target=summary?scope?.querySelector('.folio-detail > summary'):
    [...scope?.querySelectorAll('[aria-label]')??[]].find(e=>e.getAttribute('aria-label')===before&&
     e.dataset.decisionEvidence===focusedEvidence&&e.dataset.savedComposition===active?.dataset.savedComposition);
   const replacement=active?.dataset.savedComposition?materialFocus??(target?.disabled?root:target):target;
   (replacement??root).focus({preventScroll:true});
  }
 }
 function contrast(a,b,update,grid,presented){
  if(!a.frames.desktop||!b.frames.desktop){
   root.append(el('p','folio-hint','Il giudizio sulla coppia non è disponibile: manca una tavola desktop.'));
   return;
  }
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
   details.append(el('p','note',own?'Il giudizio salvato è associato alle due tavole desktop.':'Il parere riguarda soltanto le due tavole desktop.'));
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
  if(!editable()||doc.chosen){root.append(panel);return;}
  if(frame!=='desktop'){
   panel.append(el('p','note','Puoi confrontare questa vista e annotarla. Per registrare un giudizio sulla coppia desktop, apri entrambe le tavole desktop.'),
    control('Apri le tavole desktop',()=>{frame='desktop';draw();root.focus();},'secondary'));
   root.append(panel);return;
  }
  const scope={key,project:doc.project_id,session:doc.session_id,round:doc.round,revision:doc.revision};
  const pinned=[a,b].map(({id,frames:{desktop:{sha256,width,height}}})=>({id,sha256,width,height}));
  // Readiness describes images presented by this gallery, never what a person actually inspected.
  const ready=()=>grid.isConnected&&root.contains(grid)&&mode==='compare'&&frame==='desktop'&&
   key===scope.key&&doc?.project_id===scope.project&&doc.session_id===scope.session&&doc.round===scope.round&&
   doc.revision===scope.revision&&editable()&&!doc.chosen&&pinned.every(({id,sha256,width,height},i)=>{
    const board=doc.boards[pair[i]],shown=presented.get(id),meta=board?.frames.desktop;
    return board?.id===id&&meta&&meta.sha256===sha256&&meta.width===width&&meta.height===height&&
     shown?.sha===sha256&&grid.contains(shown.img)&&shown.img.complete&&shown.img.naturalWidth===width&&shown.img.naturalHeight===height;
   });
  const hint=el('p','note','Per registrare il giudizio devono essere caricate entrambe le tavole desktop di questa coppia.');
  const assess=control(own?'Modifica confronto':'Valuta la coppia',()=>{
   if(!ready()){toast('Riapri la coppia desktop corrente prima di valutarla.');return;}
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
   const [firstPin,secondPin]=first===a?pinned:[pinned[1],pinned[0]];
   show('Confronto fra le tavole',[
    el('p','','Coppia desktop · '+first.title+' e '+second.title+'. '+(saved?'Il tuo giudizio sostituirà quello salvato.':'Il giudizio riguarda queste due immagini. Non verifica il funzionamento delle interazioni.')),
    verdict,field('Che cosa osservi?','evidence','textarea',own?.evidence||'',{required:true,max:1024}),
    field('Quale effetto ha?','effect','textarea',own?.effect||'',{required:true,max:1024}),question
   ],'Salva confronto',d=>{
    if(!ready())throw Error('La coppia desktop è cambiata o non è più disponibile. Riaprila prima di registrare il giudizio.');
    const evidence=d.evidence.trim(),effect=d.effect.trim(),next_question=d.verdict==='variant'?d.next_question.trim():'';
    if(!evidence||!effect||d.verdict==='variant'&&!next_question)throw Error('Completa tutti i campi visibili.');
    return update({action:'contrast',assessment:{first:firstPin.id,second:secondPin.id,first_sha256:firstPin.sha256,
     second_sha256:secondPin.sha256,author:'user',verdict:d.verdict,evidence,effect,next_question}});
   });
  },'secondary');
  panel.append(hint,assess);root.append(panel);
  return ()=>{assess.disabled=!ready();hint.hidden=!assess.disabled;};
 }
 function card(article,b,caption,update,chosenId,onPresented){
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
   picture(surface,b,view,onPresented);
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
  if(chosenId===id)controls.append(el('strong','','Scelta'));
  else if(!doc.chosen&&editable()){
   if(missing.length)details.append(el('p','','Per la scelta mancano le viste '+missing.map(k=>views[k]).join(', ')+'.'));
   else if((doc.direction_groups?.length??doc.boards.length)<2&&!study?.sources.some(s=>s.role==='approved_mockup'))details.append(el('p','','Per scegliere serve una seconda direzione.'));
   else controls.append(control('Scegli',()=>show('Scegli «'+title+'»?',[
    el('p','','Solo questa direzione passerà allo sviluppo. La scelta non modifica i file del progetto.')
   ],'Conferma scelta',()=>update({action:'choose',id})),'secondary','Scegli '+title));
  }
  article.append(controls);
 }
 function picture(surface,b,view,onPresented,allowCache=true){
  const {sha256,width,height}=b.frames[view],label=b.title+' · '+views[view],request=send;
  let verified;
  const button=control('Caricamento…',()=>{if(current()&&verified)zoom(label,verified);},'folio-image','Ingrandisci '+label);
  const current=()=>surface.isConnected&&surface.contains(button);
  button.disabled=true;surface.append(button);
  const cached=allowCache?images.get(sha256):null;
  const load=async()=>{
   if(!current())return;
   let img;
   try{
    if(typeof sha256!=='string'||!/^[a-f0-9]{64}$/.test(sha256)||
     !Number.isSafeInteger(width)||width<=0||!Number.isSafeInteger(height)||height<=0)throw Error();
    if(cached)img=cached.cloneNode();
    else{
     const reply=await request({action:'picture',id:b.id,frame:view});
     if(!current())return;
     if(reply.sha256!==sha256)throw Error();
     img=el('img');img.src='data:image/png;base64,'+reply.png;
    }
    img.alt=label;
    await img.decode();
    if(!current())return;
    if(!img.complete||img.naturalWidth!==width||img.naturalHeight!==height)throw Error();
   }catch{
    if(!current())return;
    if(cached&&images.get(sha256)===cached)images.delete(sha256);
    const retry=control('Riprova il caricamento',()=>{
     if(!surface.isConnected||!surface.contains(retry))return;
     surface.replaceChildren();
     picture(surface,b,view,onPresented,false);
    },'secondary','Riprova il caricamento · '+label);
    surface.replaceChildren(retry);
    return;
   }
   if(!cached){images.set(sha256,img);if(images.size>6)images.delete(images.keys().next().value);}
   verified=img;button.replaceChildren(img);button.disabled=false;
   onPresented?.(img,sha256);
  };
  // Cards are attached to the gallery at the end of draw().
  if(cached)queueMicrotask(load);
  // A single outstanding read avoids queuing large PNG replies against the vault lock.
  else queue=queue.then(load);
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
 function versionDiagnosis(version,opened,owns){
  const d=version.diagnosis,run_id=version.run_id,scope=key;
  const info=el('section','review-diagnosis');
  const current=run_id===opened.active_version;
  const heading=d.author==='agent'?'Diagnosi dell’agente':current&&opened.state==='revision_requested'?'Revisione richiesta':'Diagnosi registrata';
  info.append(el('h2','',heading),el('p','','Vista · '+d.viewport+(d.step?' · Passo '+d.step:'')),
   el('p','','Problema · '+d.problem),el('p','','Effetto · '+d.effect),el('p','','Da conservare · '+d.preserve));
  const shot=diagnosisShot(opened,version),sendCapture=send;
  if(!shot||scope!==JSON.stringify([opened.project_id,opened.session_id])||!owns?.()){
   info.append(el('p','note','La cattura indicata nella diagnosi non è disponibile in questa vista.'));
   return info;
  }
  const actionLabel='Apri la cattura della diagnosi',hideLabel='Nascondi la cattura della diagnosi';
  const trigger=control(actionLabel,toggle,'secondary'),status=el('p','note'),box=el('div');
  status.setAttribute('role','status');
  box.id='studio-diagnosis-evidence';
  trigger.setAttribute('aria-controls',box.id);
  info.append(trigger,status,box);
  let pending=false,showing=false,image=null,epoch=0;
  function paint(show){
   showing=show;box.hidden=!show;box.replaceChildren();
   const label=show?hideLabel:actionLabel;
   trigger.textContent=label;trigger.setAttribute('aria-label',label);
   trigger.setAttribute('aria-expanded',String(show));
   if(show)box.append(el('p','note','Cattura salvata citata nella diagnosi, non una nuova verifica.'),image);
  }
  paint(false);
  clearDiagnosisEvidence=()=>{
   epoch++;image=null;pending=false;trigger.removeAttribute('aria-disabled');status.textContent='';paint(false);
  };
  const isCurrent=()=>info.isConnected&&doc===opened&&key===scope&&inspected===run_id&&
   version.diagnosis===d&&owns?.()&&sameDiagnosisShot(shot,diagnosisShot(opened,version));
  async function toggle(){
   if(pending||!isCurrent())return;
   if(image){status.textContent='';paint(!showing);return;}
   const attempt=++epoch;
   const current=()=>attempt===epoch&&isCurrent();
   pending=true;trigger.setAttribute('aria-disabled','true');
   status.textContent='Lettura della cattura salvata…';
   try{
    const reply=await sendCapture({action:'capture',run_id,viewport:shot.viewport,step:shot.step});
    if(!current())return;
    if(reply?.run_id!==run_id||!sameDiagnosisShot(shot,reply)||
       (reply.reduced_motion!==undefined&&reply.reduced_motion!==false)||
       typeof reply.png!=='string'||!reply.png)throw Error();
    const label='Cattura della diagnosi · '+shot.viewport.replace('x',' × ')+(shot.step?' · Passo '+shot.step:' · Vista iniziale');
    const img=el('img');img.alt=label;img.src='data:image/png;base64,'+reply.png;
    await img.decode();
    if(!current())return;
    if(img.naturalWidth+'x'+img.naturalHeight!==shot.viewport)throw Error();
    image=control('',()=>{if(isCurrent())zoom(label,img);},'review-image','Ingrandisci '+label);
    image.append(img);
    status.textContent='';paint(true);
   }catch{
    if(current())status.textContent='La cattura registrata non è leggibile per questa diagnosi. Non è stato mostrato un sostituto.';
   }finally{
    if(attempt===epoch){
     pending=false;trigger.removeAttribute('aria-disabled');
     if(info.isConnected&&!isCurrent()){
      image=null;paint(false);status.textContent='La vista è cambiata. Riapri la diagnosi per riprovare.';
     }
    }
   }
  }
  return info;
 }
 function versionView(update){
  const {versions,active_version:active}=doc;
  const no=id=>ord(versions.findIndex(v=>v.run_id===id));
  const version=versions.find(v=>v.run_id===inspected);
  if(!version){root.append(el('p','folio-hint','La versione esaminata non è più disponibile.'));return;}
  const opened=doc,owns=localScope,previousView=savedParentView;
  const previousCurrent=()=>!previousView||(savedParentView===previousView&&previousView.allowed&&
   previousView.document===doc&&previousView.session===key&&inspected===previousView.proof.run&&owns?.()&&
   JSON.stringify(previousSavedOpening(doc,key))===JSON.stringify(previousView.proof));
  if(compareVersions?.document&&(compareVersions.document!==opened||!owns?.()))compareVersions=false;
  const fromShortcut=compareVersions?.document===opened;
  const parent=versions.find(v=>v.run_id===version.parent);
  const current=inspected===active,run_id=version.run_id;
  const bar=el('div','review-actions'),grid=el('div','review-images'),decisions=el('div','review-actions');
  const picker=el('select');picker.setAttribute('aria-label','Versione da esaminare');
  for(const item of versions){
   const opt=el('option','','Versione '+no(item.run_id));opt.value=item.run_id;picker.append(opt);
  }
  picker.value=run_id;
  picker.onchange=()=>{savedParentView=undefined;inspected=picker.value;compareVersions=false;draw();};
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
  const decisionSlot=el('div');decisionSlot.hidden=true;
  root.append(bar,decisionSlot,judgments,grid,decisions);
  if(version.diagnosis)root.append(versionDiagnosis(version,opened,owns));
  const initial=version.captures.find(c=>c.viewport===viewport)||version.captures[0];
  if(!initial){
   grid.append(el('p','','Nessuna cattura disponibile per questa versione.'));
   const older=previousSavedAction('versions');
   if(older)decisions.append(older);
   return;
  }
  viewport=initial.viewport;
  const sizes=el('select');sizes.setAttribute('aria-label','Dimensioni della cattura');
  for(const shot of version.captures){
   const opt=el('option','',shot.viewport.replace('x',' × '));opt.value=shot.viewport;sizes.append(opt);
  }
  sizes.value=viewport;sizes.onchange=()=>{savedParentView=undefined;viewport=sizes.value;compareVersions=false;draw();};
  bar.append(sizes);
  // The capture RPC returns only ordinary checkpoints. A legacy omitted flag
  // is false; an ambiguous stored slot is not a request for recapture.
  const ordinary=c=>c.reduced_motion===undefined||c.reduced_motion===false;
  const checkpoint=(v,n)=>{
   if(v.checkpoints!==undefined&&!Array.isArray(v.checkpoints))return null;
   const records=(v.checkpoints??[]).filter(c=>c?.viewport===viewport&&c.step===n&&c.reduced_motion!==true);
   if(!records.length)return undefined;
   return records.length===1&&ordinary(records[0])?records[0]:null;
  };
  if(doc.step_count){
   const steps=el('select');steps.setAttribute('aria-label','Passaggio del piano');
   steps.add(new Option('Vista iniziale',''));
   for(let i=1;i<=doc.step_count;i++)steps.add(new Option('Passo '+i+(checkpoint(version,i)?' · salvato':''),i));
   steps.value=step??'';
   steps.onchange=()=>{savedParentView=undefined;step=Number(steps.value)||undefined;compareVersions=false;draw();};
   bar.append(steps);
  }
  const cap=step?checkpoint(version,step):initial;
  const invalidatePrevious=()=>{
   previousView.allowed=false;decisions.replaceChildren();
   grid.replaceChildren(el('p','note','Consultazione interrotta. Torna alle tavole o scegli una versione per leggere di nuovo le catture.'));
  };
  if(previousView){
   previousView.invalidate=invalidatePrevious;
   if(!previousCurrent()){invalidatePrevious();return;}
  }
  if(!cap){
   const canObserve=cap===undefined&&version.technical&&editable();
   const status=el('p','',cap===null?'Cattura non verificabile.':
    'Non è salvata una cattura ordinaria per il passo '+step+'.'+
    (canObserve?' La cattura riproduce il piano fino al passo '+step+' sulla copia privata.':''));
   status.setAttribute('role','status');
   grid.append(status);
   if(canObserve){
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
  const savedPair=previous&&previous.state===cap.state&&previous.route===cap.route&&
   previous.final_route_sha256===cap.final_route_sha256&&previous;
  const before=!fromShortcut||sameSavedOpening(versions,version,viewport)?savedPair:false;
  const selected=!step&&version.board_id===doc.chosen&&doc.boards.find(b=>b.id===doc.chosen);
  const frame=selected&&['desktop','mobile'].find(key=>{
   const view=selected.frames[key];
   return view?.sha256&&view.width+'x'+view.height===viewport;
  });
  const toggle=(mode,label)=>{
   const showing=compareVersions===mode||(fromShortcut&&mode==='previous');
   bar.append(control(showing?'Solo questa versione':label,()=>{
    savedParentView=undefined;compareVersions=showing?false:mode;draw();
   },'secondary'));
  };
  if(frame)toggle('board','Confronta con la tavola');
  if(before)toggle('previous','Confronta con la precedente');
  else if(version.parent){
   bar.append(el('span','note',step?
    'Questo passaggio non ha una cattura confrontabile della versione precedente in queste dimensioni.':
    'Non si possono affiancare le due versioni in queste dimensioni: manca una coppia salvata dello stesso percorso e stato.'));
   const shownFormat=viewport;
   const available=()=>version.captures.map(c=>c?.viewport).filter(format=>format!==shownFormat&&
    sameSavedOpening(doc.versions,version,format));
   const alternatives=!step&&owns?.()?available():[];
   if(alternatives.length>1){
    bar.append(el('span','note','Scegli le dimensioni nella lista: '+
     alternatives.map(format=>format.replace('x',' × ')).join(', ')+'.'));
   }else if(alternatives.length===1){
    const [alternative]=alternatives;
    bar.append(control('Prova il confronto a '+alternative.replace('x',' × '),()=>{
     if(!bar.isConnected||doc!==opened||inspected!==run_id||viewport!==shownFormat||step||!owns?.())return;
     const current=available();
     if(current.length!==1||current[0]!==alternative)return;
     viewport=alternative;compareVersions={document:opened};draw();
     [...root.querySelectorAll('select')].find(x=>x.getAttribute('aria-label')==='Dimensioni della cattura')?.focus({preventScroll:true});
    },'secondary'));
   }
  }
  const both=!!before&&(compareVersions==='previous'||fromShortcut);
  const original=frame&&compareVersions==='board';
  const side=(v,shot,label)=>({v,shot,label:label+'Versione '+no(v.run_id)+(shot.step?' · Passo '+shot.step:'')});
  const sides=both?[side(parent,before,'Prima · '),side(version,cap,'Dopo · ')]:[side(version,cap,'')];
  const request=send;
  const visible=()=>{
   if(!grid.isConnected)return false;
   if(!previousCurrent()){invalidatePrevious();return false;}
   return !fromShortcut||doc===opened&&owns?.();
  };
  const loadImages=async()=>{
   if(!visible())return;
   grid.replaceChildren(el('p','','Caricamento delle catture…'));
   const command={action:both?'compare':'capture',run_id,viewport:cap.viewport,step:cap.step};
   // A passive refresh can redraw this grid before its first read has settled.
   const opening=!both&&!original&&!step&&openingCapture?.shot===cap.sha256&&openingCapture;
   const reply=await (opening?(opening.read??=request(command)):request(command));
   if(!visible())return;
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
    if(raw.run_id!==v.run_id||['sha256','viewport','state','route','step','final_route_sha256'].some(k=>raw[k]!==shot[k])||
       (step&&!ordinary(raw))||
       (previousView&&(!ordinary(raw)||typeof raw.png!=='string'||!raw.png)))throw Error();
    await add(raw,label,openingAccessibilityNotes(v.technical,shot.step,raw.opening_accessibility));
   }
   if(!visible())return;
   openingCapture=false;if(!previousView)unavailableCapture=false;
   grid.replaceChildren(content);
   if(previousView)decisions.append(el('p','note','Cattura salvata della versione precedente. La versione attiva resta invariata.'));
   const decision=directionDecision(doc,key),choiceCapture=directionOpening(doc,decision);
   // Show the record here only beside the exact saved root capture just read.
   if(choiceCapture?.run===run_id&&!step&&choiceCapture.sha256===cap.sha256&&
      choiceCapture.viewport===cap.viewport&&choiceCapture.route===cap.route){
    decisionSlot.replaceChildren(decisionPanel(decision));decisionSlot.hidden=false;
   }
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
   if(!visible())return;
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
  const required=knownMaterials(doc.required_materials)?doc.required_materials:[],reports=doc.surveys||[];
  const locked=!!(doc.boards.length||doc.studies.length);
  const search=()=>siteDialog((page,materials)=>update({action:'survey',page,confirm:true,...materials}),required,locked);
  head.append(el('h2','','Foto e logo'),control('Cerca sul sito',search,'secondary'));
  section.append(head);
  if(required.length){
   const names=types=>types.map(k=>k==='logo'?'Logo originale':'Foto reale').join(' e ');
   section.append(el('strong','','Obbligatori per il sito · '+names(required)));
   const pending=savedStudyMaterials(doc);
   if(pending)section.append(el('p','note',pending.length?
    'Da autorizzare · '+names(pending):'Materiali disponibili per lo studio locale'));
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
 function explorationStatus(run,update){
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
  const hasTokens=r=>Number.isSafeInteger(r.tokens)&&r.tokens>=0;
  const held=seconds(run.reserved_seconds), measured=seconds(run.elapsed_seconds);
  section.append(el('span','',run.receipts.length+' di '+limits.max_calls+(limits.max_calls===1?' chiamata · ':' chiamate · ')+
   (measured?measured+' s misurati · ':'')+'limite '+limits.max_seconds+' s'));
  if(held)section.append(el('span','',held+' s accantonati nel budget · non sono tempo trascorso'));
  if(doc.explorations.length>1){
   const receipts=doc.explorations.flatMap(r=>r.receipts);
   const reported=receipts.filter(hasTokens);
   const tokens=reported.reduce((sum,r)=>sum+r.tokens,0);
   const elapsed=doc.explorations.reduce((sum,r)=>sum+seconds(r.elapsed_seconds),0);
   const charged=doc.explorations.reduce((sum,r)=>sum+Math.max(seconds(r.elapsed_seconds),seconds(r.reserved_seconds)),0);
   const time=doc.explorations.some(r=>seconds(r.reserved_seconds))?
    (elapsed?elapsed+' s misurati':'Tempo misurato non disponibile')+' · '+charged+' s conteggiati nel budget':
    elapsed+' s';
   const usage=!receipts.length?'nessuna ricevuta':!reported.length?'token non disponibili · conteggio incompleto':
    tokens+' token registrati'+(reported.length===receipts.length?'':' · conteggio incompleto');
   section.append(el('span','','Sessione · '+receipts.length+(receipts.length===1?' chiamata · ':' chiamate · ')+time+' · '+usage));
  }
  if(!doc.recovery_notice&&(run.status==='open'||run.reason))section.append(el('p','',explorationError(run.reason)||'La prova si è interrotta. Verifica le chiamate registrate.'));
  if(run.receipts.length){
   const list=el('ol');
   const labels={reserved:'Prenotata',accepted:'Risposta accettata',rejected:'Risposta scartata',interrupted:'Interrotta'};
   for(const r of run.receipts){
    const images=Number.isInteger(r.images)?' · '+r.images+(r.images===1?' immagine':' immagini'):'';
    const usage=hasTokens(r)?' · '+r.tokens+' token':' · token non disponibili';
    const role={director:'Regia',reviewer:'Confronto',author:'Tavola',extension:'Vista',developer:'Sviluppo',inspector:'Critica visiva',reviser:'Revisione'}[r.role];
    const verdicts={keep:r.assessment_version===2?' · Nessuna correzione motivata nella vista esaminata':' · Indicazione precedente non verificata',revise:' · Da rivedere',insufficient:' · Prove insufficienti'};
    const decision=r.role==='inspector'&&Object.hasOwn(verdicts,r.verdict)?verdicts[r.verdict]:'';
    const missing=r.role==='inspector'&&r.verdict==='insufficient'&&typeof r.missing==='string'?' · '+r.missing:'';
    list.append(el('li','',role+' · '+r.model+(r.effort?' · '+r.effort:'')+' · '+labels[r.status]+decision+missing+images+usage));
   }
   section.append(list);
  }
  const previous=editable()?previousLocalRequest(doc,key):null;
  if(previous){
   const study=previous.studyId===undefined?undefined:doc.studies.find(s=>s.id===previous.studyId);
   section.append(explorationButton(update,study,previous));
  }
  return [bar,section];
 }
 function explorationButton(update,study,previous){
  const label=previous?'Rivedi la richiesta della prova':study?'Componi questo studio':'Prova regia locale';
  const reviewStillCurrent=()=>start.isConnected&&root.contains(start)&&!!localScope?.()&&editable()&&
   JSON.stringify(previousLocalRequest(doc,key))===JSON.stringify(previous);
  const reviewExpired='La prova o la sessione è cambiata. Riapri la richiesta dalla vista aggiornata.';
  const saved=study&&!previous?{document:doc,key,epoch:compositionEpoch}:null;
  const ordinary=!study&&!previous?{document:doc,key}:null;
  const ordinaryCurrent=()=>ordinary.key===key&&ordinary.document===doc&&start.isConnected&&root.contains(start)&&
   sameStudyScope()&&localScope?.()&&editable()&&!doc.chosen;
  const savedStillCurrent=()=>saved.key===key&&saved.epoch===compositionEpoch&&saved.document===doc&&
   start.isConnected&&root.contains(start)&&sameStudyScope()&&localScope?.()&&editable()&&savedStudyMaterials(doc)?.length===0;
  const compositionExpired=()=>saved.key===key&&sameStudyScope()&&savedStudyMaterials(doc)?.length?
   'Mancano materiali obbligatori. Controlla Foto e logo, poi riapri la composizione.':
   'Lo studio o la disponibilità dei materiali è cambiata. Riapri la composizione dalla vista aggiornata.';

  let reviewGesture=0;
  const start=control(label,()=>{
   if(previous&&!reviewStillCurrent()||saved&&!savedStillCurrent()||ordinary&&(start.disabled||!ordinaryCurrent()))return;
   const visit=++reviewGesture,requestedEpoch=compositionEpoch;
   const ownsReview=()=>visit===reviewGesture&&reviewStillCurrent();
   const ownsSaved=()=>visit===reviewGesture&&savedStillCurrent();
   let reviewedSubmission=false,savedSubmission=false;
   const form=el('div','site-form');
   const number=(label,name,value,max)=>{
    const row=field(label+' · 1–'+max,name,'number',value,{required:true});
    Object.assign(row.querySelector('input'),{min:1,max,step:1});
    return row;
   };
   const studies=number('Proposte massime','max_studies',previous?.max_studies??2,5);
   const calls=el('output');
   const count=studies.querySelector('input');
   const calculate=()=>{calls.textContent=count.validity.valid?'Fino a '+(count.valueAsNumber+1)+' chiamate, inclusa la regia.':'Scegli da 1 a 5 proposte.';};
   count.oninput=ordinary?()=>{count.removeAttribute('aria-invalid');calculate();}:calculate;calculate();
   const engine=field('Modello locale','engine','select',previous?.engine??'compact',{items:[
    ['compact','Qwen2.5-Coder-0.5B e SmolVLM-256M'],['qwen3_vl','Qwen3-VL 4B · llama.cpp']
   ]});
   const tokens=number('Token per risposta','max_new_tokens',previous?.max_new_tokens??512,previous?.engine==='qwen3_vl'?2048:512);
   engine.querySelector('select').onchange=e=>{
    const multimodal=e.target.value==='qwen3_vl';
    const max=multimodal?2048:512;
    Object.assign(tokens.querySelector('input'),{max,value:multimodal?1536:512});
    tokens.querySelector('span').textContent='Token per risposta · 1–'+max;
   };
   form.append(
    ...previous?[el('strong','','Nuova prova, non ripresa'),el('p','note',previous.explanation),
     el('p','note','Puoi modificare i limiti richiesti allora. Il modulo non indica quanto budget resta: il motore verifica la nuova richiesta prima di avviarla.'),
     el('p','note','Quando disponibili, gli studi e le tavole già salvati restano nella sessione. Aprire questo modulo non avvia nulla.')]:[],
    engine,el('p','note','Prova sperimentale su CPU per Windows. Qwen2.5-Coder-0.5B e SmolVLM-256M sono modelli piccoli, adatti alle prove di collegamento. Qwen3-VL 4B riceve anche le immagini nella composizione. Il pacchetto scelto deve essere già presente. Nessun download o passaggio a servizi a pagamento.'),
    el('p','note','Il motore elabora il brief e i riferimenti in locale, senza invii esterni. L’isolamento di sistema non è garantito. Usa preferibilmente dati sintetici.'),
    el('p','note','La prova impegna il computer e può terminare senza tavole valide. La qualità visiva resta da valutare.'),
    ...study?[el('strong','',study.question),el('p','note','Una chiamata per lo studio salvato. Fonti e ipotesi restano invariate.')]:[studies,calls],
    number('Tempo massimo in secondi','max_seconds',previous?.max_seconds??600,900),
    tokens
   );
   let isThisModal,ordinaryInFlight=false,ordinaryDone=false,refusedProposals=null;
   const ordinaryExpired='La prova o la sessione è cambiata. Riapri la richiesta dalla vista aggiornata.';
   const ownsOrdinary=()=>visit===reviewGesture&&requestedEpoch===compositionEpoch&&isThisModal?.()&&ordinaryCurrent();
   const limitHelp=n=>n===1?'Anche una proposta supera il limite di chiamate della sessione. La prova non è partita.':
    'Il limite di chiamate della sessione non consente questa prova. Riduci il numero di proposte e conferma di nuovo.';
   const submitOrdinary=async d=>{
    if(ordinaryInFlight||ordinaryDone||!ownsOrdinary())throw Error(ordinaryExpired);
    const n=+d.max_studies, seconds=+d.max_seconds,tokens=+d.max_new_tokens;
    if(!['compact','qwen3_vl'].includes(d.engine)||!boundedInt(n,1,5)||!boundedInt(seconds,1,900)||
       !boundedInt(tokens,1,d.engine==='qwen3_vl'?2048:512))throw Error('Controlla i limiti della prova.');
    if(refusedProposals!==null&&n>=refusedProposals){count.focus();throw Error(limitHelp(refusedProposals));}
    ordinaryInFlight=true;
    start.disabled=true;start.textContent='Avvio in corso…';
    try{
     await update({action:'explore',...d.engine==='qwen3_vl'&&{engine:d.engine},
      max_studies:n,max_calls:n+1,max_seconds:seconds,max_new_tokens:tokens});
     ordinaryDone=true;
    }catch(error){
     if(error instanceof StudioProposalCallLimit&&ownsOrdinary()){
      refusedProposals=n;
      count.setAttribute('aria-invalid','true');count.focus();
      throw Error(limitHelp(n));
     }
     ordinaryDone=true;
     // Keep the existing toast/close path for non-attesting failures, only if still owned.
     if(isThisModal?.()&&requestedEpoch===compositionEpoch&&ordinary.key===key&&sameStudyScope()&&localScope?.()){
      await action(async()=>{throw error;});
     }
    }finally{
     ordinaryInFlight=false;
     if(start.isConnected){start.disabled=false;start.textContent=label;}
    }
   };
   isThisModal=show('Regia locale',[form],previous?'Avvia una nuova prova':'Avvia prova',d=>{
    if(ordinary)return submitOrdinary(d);
    if(saved){
     if(savedSubmission||!ownsSaved())throw Error(compositionExpired());
     savedSubmission=true;
    }
    if(previous){
     if(reviewedSubmission||!ownsReview())throw Error(reviewExpired);
     if(!['compact','qwen3_vl'].includes(d.engine)||!boundedInt(+d.max_seconds,1,900)||
        !boundedInt(+d.max_new_tokens,1,d.engine==='qwen3_vl'?2048:512)||
        (!study&&!boundedInt(+d.max_studies,1,5)))throw Error('Controlla i limiti della nuova prova.');
     reviewedSubmission=true;
    }
    start.disabled=true;
    start.textContent='Avvio in corso…';
    action(async()=>{
     try{
      if(previous&&!ownsReview())throw Error(reviewExpired);
      if(saved&&!ownsSaved())throw Error(compositionExpired());
      const scope=study?{study_id:study.id,max_studies:1,max_calls:1}:{max_studies:+d.max_studies,max_calls:+d.max_studies+1};
      await update({action:'explore',...d.engine==='qwen3_vl'&&{engine:d.engine},...scope,max_seconds:+d.max_seconds,max_new_tokens:+d.max_new_tokens});
     }finally{start.disabled=false;start.textContent=label;}
    });
   });
  },'secondary');
  return start;
 }
 function sourceProvenance(source,study){
  const disclosure=el('details','folio-detail'),status=el('p','note');
  disclosure.append(el('summary','','Provenienza e diritti'),status);
  const opened=doc,session=key,read=library,owns=localScope;
  const validSourceId=id=>typeof id==='string'&&/^[a-zA-Z0-9._-]{1,128}$/.test(id)&&id!=='.'&&id!=='..';
  const canInspect=study.text_only===false&&sameStudyScope()&&
   validDecisionId(study.id)&&opened.studies.filter(row=>row?.id===study.id).length===1&&
   study.sources.filter(row=>row?.id===source.id).length===1&&
   ['inspiration','approved_mockup','asset'].includes(source.role)&&
   validSourceId(source.id)&&validSourceId(source.image_id)&&validDecisionDigest(source.sha256);
  const exact=rows=>{
   if(!canInspect||!Array.isArray(rows))return null;
   const hits=rows.filter(s=>s?.id===source.id);
   const item=hits[0];
   return hits.length===1&&item.client===opened.project_id&&item.role===source.role&&
    item.sha256===source.sha256&&item.image_id===source.image_id&&item.permissions?.local===true&&
    typeof item.origin==='string'&&item.origin.trim()?item:null;
  };
  let generation=0,inspectUI=[];
  const current=token=>token===generation&&disclosure.isConnected&&disclosure.open&&root.contains(disclosure)&&
   key===session&&doc===opened&&sameStudyScope()&&owns?.()===true;
  disclosure.ontoggle=async()=>{
   const token=++generation;
   for(const node of inspectUI)node.remove();inspectUI=[];
   status.replaceChildren();
   if(!current(token))return;
   status.textContent='Verifica nella biblioteca locale…';
   try{
    const reply=await read({action:'list'},()=>current(token));
    if(!current(token)||reply===null)return;
    const match=reply.sources.find(s=>s?.id===source.id&&s.role===source.role&&s.sha256===source.sha256&&s.permissions?.local);
    if(!match){status.textContent='La copia dello studio non corrisponde a un riferimento consultabile nella biblioteca attuale.';return;}
    const terms=[['Origine',match.origin],['Licenza dichiarata',match.material?.license||match.license],
     ['Visione Codex · stato attuale',match.material?.report_sha256&&(match.material.codex_vision?'Diritti dichiarati · serve il consenso per ogni incarico':'Invio nei nuovi incarichi non consentito')]];
    const recorded=terms.filter(([,v])=>v);
    status.replaceChildren();
    for(const [key,value] of recorded)status.append(el('span','',key+' · '+value));
    if(!recorded.length)status.textContent='Nessuna provenienza o licenza dichiarata in biblioteca.';
    const sample=exact(reply.sources);
    if(!sample)return;
    const feedback=el('span','note');feedback.setAttribute('role','status');
    const label='Riferimento dello studio · '+(sample.title||source.criterion||source.id);
    let busy=false;
    const inspect=control('Esamina riferimento salvato',async()=>{
     const attached=()=>current(token)&&inspect.isConnected&&disclosure.contains(inspect);
     if(busy||!attached())return;
     inspect.focus({preventScroll:true});
     const active=()=>attached()&&document.activeElement===inspect;
     if(!active())return;
     busy=true;inspect.setAttribute('aria-disabled','true');feedback.textContent='Verifica del riferimento…';
     try{
      const revalidate=async()=>{
       const reply=await read({action:'list'},active);
       return active()&&exact(reply?.sources)?.origin===sample.origin;
      };
      if(!await revalidate())throw Error();
      if(!active())return;
      const reply=await read({action:'picture',id:source.id});
      if(!active())return;
      if(reply?.sha256!==source.sha256||typeof reply.png!=='string'||!reply.png)throw Error();
      const image=el('img');image.alt=label;image.src='data:image/png;base64,'+reply.png;
      await image.decode();
      if(!active())return;
      const w=image.naturalWidth,h=image.naturalHeight;
      if(!image.complete||!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||w>8192||h>8192||w*h>16_000_000)throw Error();
      // Check the still-permitted source again before displaying any decoded pixels.
      if(!await revalidate())throw Error();
      if(!active())return;
      zoom(label,image);feedback.textContent='';
     }catch{if(active())feedback.textContent='Immagine non consultabile. Verifica il riferimento nella Biblioteca.';}
     finally{
      busy=false;
      if(attached()){
       inspect.removeAttribute('aria-disabled');
       if(!active()&&feedback.textContent==='Verifica del riferimento…')feedback.textContent='Consultazione interrotta.';
      }
     }
    },'secondary','Esamina riferimento salvato · '+(source.criterion||source.id));
    inspect.setAttribute('aria-haspopup','dialog');
    disclosure.append(inspect,feedback);
    inspectUI=[inspect,feedback];
   }catch{
    if(current(token))status.textContent='Biblioteca non disponibile. Chiudi e riapri per riprovare.';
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
  const materialsPanel=editable()?publicMaterials(update):null;
  if(materialsPanel)main.append(materialsPanel);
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
  const canCompose=study=>!doc.chosen&&editable()&&!study.text_only&&!doc.boards.some(b=>b.study_id===study.id);
  const missing=sameStudyScope()?savedStudyMaterials(doc):null;
  const blocked=missing===null||missing.length>0;
  const reasonId='studio-saved-study-material-state';
  let guide;
  if(blocked&&doc.studies.some(canCompose)){
   const reason=el('p','note',missing?
    'Prima della composizione, controlla i materiali obbligatori da autorizzare: '+missing.map(k=>materialNames[k]).join(' e ')+'.':
    'Disponibilità dei materiali non confermata. Usa Aggiorna prima di comporre lo studio.');
   reason.id=reasonId;main.append(reason);
   const target=materialsPanel?.querySelector('h2');
   if(missing&&target){
    const from=doc;
    target.tabIndex=-1;
    guide=control('Vai a Foto e logo',()=>{
     if(doc===from&&root.contains(guide)&&root.contains(target))target.focus();
    },'secondary');
    guide.setAttribute('aria-describedby',reasonId);main.append(guide);
   }
  }
  for(const study of [...doc.studies].reverse()){
   const entry=el('section','folio-study');
   entry.append(el('h3','',study.question));
   if(sameStudyScope()&&study.text_only===true)entry.append(el('p','note',
    'Ricerca solo testo. Il contesto di questo studio non include immagini. Per comporre serve uno studio visivo.'));
   if(study.intent)entry.append(el('p','',study.intent.opening),el('p','',study.intent.action));
   if(!study.sources.length)entry.append(el('p','','Nessun riferimento locale corrispondente.'));
   for(const source of study.sources){
    const row=el('div','folio-source');
    row.append(el('strong','',referenceRole(source.role)),el('p','',source.criterion||source.id));
    if(source.limits)row.append(el('small','','Condizioni al momento dello studio · '+source.limits));
    if(/^[a-f0-9]{64}$/.test(source.sha256))row.append(sourceProvenance(source,study));
    entry.append(row);
   }
   if(canCompose(study)){
    const compose=explorationButton(update,study);
    compose.dataset.savedComposition=study.id;
    if(blocked){
     compose.disabled=true;
     compose.setAttribute('aria-describedby',reasonId);
    }
    entry.append(compose);
   }
   main.append(entry);
  }
  section.append(intro,main);root.append(section);
  return guide;
 }
 // The existing navigation/mutation hook fires before a redraw, including A → B → A.
 return {render,openLibrary,clearLocalDrafts:()=>{disposeDraftPair?.();disposeDraftPair=undefined;},refreshLibrary:()=>libraryPanel?.refresh(),clearLibraryCriterion:()=>{
  compositionEpoch=Symbol();
  libraryPanel?.clearCriterion();clearDiagnosisEvidence?.();savedParentView?.invalidate?.();
 },previewSite:(page,before)=>previewSite?.(page,before)};
}
