import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as Gallery from '../public/gallery.js';
const {createGallery}=Gallery;

class Element {
 constructor(tag,cls='',str=''){
  Object.assign(this,{tag,className:cls,textContent:str,children:[],handlers:{},attrs:{},dataset:{},open:false,hidden:false,value:'',parent:null});
 }
 *tree(){yield this;for(const child of this.children)if(child instanceof Element)yield* child.tree();}
 append(...items){for(const i of items){if(i instanceof Element)i.parent=this;this.children.push(i);}}
 prepend(...items){for(const i of items)if(i instanceof Element)i.parent=this;this.children.unshift(...items);}
 replaceChildren(...items){for(const child of this.children)if(child instanceof Element)child.parent=null;this.children=[];this.append(...items);}
 get lastChild(){return this.children.at(-1);}
 get isConnected(){return this.tag==='body'||!!this.parent?.isConnected;}
 get options(){return this.querySelectorAll('option');}
 getClientRects(){return this.isConnected&&!this.hidden?[{}]:[];}
 contains(x){return [...this.tree()].includes(x);}
 matches(s){return s==='[aria-label]'?Object.hasOwn(this.attrs,'aria-label'):this.tag===s;}
 closest(){return null;}
 querySelectorAll(s){return [...this.tree()].slice(1).filter(x=>x.matches(s));}
 querySelector(s){return this.querySelectorAll(s)[0]??null;}
 addEventListener(k,f){this.handlers[k]=f;}
 dispatch(k,e){return this.handlers[k]?.(e);}
 setAttribute(k,v){this.attrs[k]=v;}
 removeAttribute(k){delete this.attrs[k];}
 getAttribute(k){return this.attrs[k];}
 focus(){document.activeElement=this;}
 reset(){}
 async decode(){const x=captures.find(r=>'/published/'+r.file===this.src);assert.ok(x);this.naturalWidth=x.width;this.naturalHeight=x.height;}
}

function fixture(t,{deferAction=false,reply=null}={}){
 const el=(...args)=>{const e=new Element(...args);e.classList={add(){}};return e;};
 const btn=(label,fn,cls)=>{const b=el('button',cls,label);b.addEventListener('click',fn);return b;};
 const field=(title,name,type,value,{items=[]}={})=>{
  const label=el('label');label.append(el('span','',title));
  const input=el(type==='select'?'select':'input');input.name=name;input.value=value;
  input.validity={valid:true};input.valueAsNumber=+value;
  for(const [key,text] of items){const o=el('option','',text);o.value=key;input.append(o);}
  label.append(input);return label;
 };
 const previous=globalThis.document; t.after(()=>{globalThis.document=previous;});
 const root=el('body');globalThis.document={activeElement:null,createElement:n=>new Element(n),createElementNS:(_,n)=>new Element(n)};
 const sent=[],dialogs=[],errors=[];
 const request=async command=>{sent.push(command);return await reply?.(command);};
 const actions=[];
 const invoke=async fn=>{try{await fn();}catch(e){errors.push(e.message);}};
 const action=fn=>deferAction?actions.push(fn):invoke(fn);
 const flush=()=>invoke(actions.shift());
 let openModal;
 const show=(...args)=>{dialogs.push(args);openModal=args;return ()=>openModal===args;};
 const gal=createGallery(root,{el,btn,show,field,action,toast:msg=>errors.push(msg)});
 const base={project_id:'project',session_id:'session',revision:4,round:1,state:'research',library_revision:1,history:[],
   brief:'Brief di collaudo',boards:[],studies:[],versions:[]};
 let live=true;
 const update=(patch={})=>{const d={...base,...patch};gal.render(JSON.stringify([d.project_id,d.session_id]),d,request,()=>{},async()=>assert.fail('no library RPC'),()=>live);};
 const find=label=>root.querySelectorAll('button').find(b=>b.getAttribute('aria-label')===label);
 return {root,sent,dialogs,errors,update,find,flush,closeModal:()=>{openModal=null;},replaceModal:()=>{openModal=Symbol();},invalidate:()=>gal.clearLibraryCriterion(),setLive:value=>{live=value;}};
}
const previousRun=(patch={})=>({
 id:'open-last',status:'open',lease_version:1,elapsed_seconds:128,reason:'TIME_LIMIT',receipts:[],
 request:{revision:2,engine:'qwen3_vl',max_studies:3,max_calls:4,max_seconds:121,max_new_tokens:777},...patch
});
const lastButton='Rivedi la richiesta della prova';
const values=nodes=>Object.fromEntries(nodes.flatMap(node=>[...node.tree()]).filter(n=>n.name).map(n=>[n.name,n.value]));
const text=nodes=>nodes.flatMap(node=>[...node.tree()]).map(n=>n.textContent).join(' ');
const open=(f,button=lastButton)=>{const item=f.find(button);assert.ok(item,button);item.dispatch('click');return f.dialogs.at(-1);};
const tick=()=>new Promise(ok=>setImmediate(ok));

test('a known prior local timeout offers only an editable new attempt with the actual prior limits',async t=>{
 const f=fixture(t);
 f.update({explorations:[previousRun()]});
 assert.equal(f.dialogs.length,0);assert.deepEqual(f.sent,[]);
 const [,nodes,label,confirm]=open(f);
 assert.equal(label,'Avvia una nuova prova');
 assert.match(text(nodes),/Nuova prova, non ripresa/);
 assert.match(text(nodes),/tempo/i);
 assert.match(text(nodes),/non indica quanto.*resta/i);
 assert.deepEqual(values(nodes),{engine:'qwen3_vl',max_studies:3,max_seconds:121,max_new_tokens:777});
 assert.deepEqual(f.sent,[]);
 const chosen={...values(nodes),max_seconds:'103'};
 await confirm(chosen);await tick();
 assert.deepEqual(f.sent,[{action:'explore',engine:'qwen3_vl',max_studies:3,max_calls:4,max_seconds:103,max_new_tokens:777,revision:4}]);
 await assert.rejects(async()=>confirm(chosen),/Riapri/);
 assert.equal(f.sent.length,1);
});

test('confirmed cancellation may refer only to the same uncomposed Studio research and preserves its selected engine',async t=>{
 const f=fixture(t);
 const study={id:'known-study',question:'Orientarsi nel catalogo',sources:[],text_only:false};
 const run=previousRun({status:'cancelled',reason:null,request:{revision:17,engine:'compact',study_id:study.id,max_studies:1,max_calls:1,max_seconds:210,max_new_tokens:128}});
 f.update({round:2,revision:20,history:[{round:1,reason:'Serie precedente'}],explorations:[run],studies:[study]});
 const [,nodes,,confirm]=open(f);
 assert.deepEqual(values(nodes),{engine:'compact',max_seconds:210,max_new_tokens:128});
 assert.match(text(nodes),/Orientarsi nel catalogo/);
 assert.match(text(nodes),/fermat/i);
 assert.equal(f.sent.length,0);
 await confirm(values(nodes));await tick();
 assert.deepEqual(f.sent,[{action:'explore',study_id:study.id,max_studies:1,max_calls:1,max_seconds:210,max_new_tokens:128,revision:20}]);
});

test('invalid, obsolete, unsupported, or unsettled outcomes have no recovery-form action',t=>{
 const f=fixture(t),req=previousRun().request;
 const cases=[
  {explorations:[]},{explorations:[previousRun({status:'running'})]},
  {explorations:[previousRun({status:'completed'})]},{recovery_notice:'EXPLORATION_LEASE_UNAVAILABLE'},
  {explorations:[previousRun({status:'cancelled',reason:null,reserved_seconds:180})]},
  {explorations:[previousRun({status:'cancelled',reason:null,elapsed_seconds:0})]},
  {explorations:[previousRun({reason:'EXPLORATION_WORKER_UNCONFIRMED'})]},
  {explorations:[previousRun({lease_version:9})]},
  {explorations:[previousRun({reason:'CALL_LIMIT'})]},
  {explorations:[previousRun({request:{...req,engine:'codex_sol'}})]},
  {explorations:[previousRun({request:{...req,review:['a','b']}})]},
  {explorations:[previousRun({request:{...req,extend:{id:'b'}}})]},
  {explorations:[previousRun({request:{...req,develop:'b'}})]},
  {explorations:[previousRun({request:{...req,codex_materials:[]}})]},
  {explorations:[previousRun({request:{...req,max_calls:8}})]},
  {explorations:[previousRun({request:{...req,max_seconds:'110'}})]},
  {explorations:[previousRun({request:{...req,revision:200}})]},
  {explorations:[previousRun({request:{...req,study_id:'missing',max_studies:1,max_calls:1}})]},
  {explorations:[previousRun({request:{...req,study_id:'text',max_studies:1,max_calls:1}})],studies:[{id:'text',question:'test',sources:[],text_only:true}]},
  {explorations:[previousRun({request:{...req,study_id:'conteso',max_studies:1,max_calls:1}})],
   studies:Array.from({length:2},()=>({id:'conteso',question:'Non riusare',sources:[],text_only:false}))},
  {missing_materials:['logo']},{chosen:'saved'},{state:'review'},{round:'2'},{round:2,history:[{round:1,reason:'Serie respinta'}]},
 ];
 for(const [idx,patch] of cases.entries()){
  f.update({revision:50+idx,explorations:[previousRun()],...patch});
  assert.equal(f.find(lastButton),undefined,'unexpected action in case '+idx);
 }
 assert.deepEqual(f.sent,[]);
});

test('a context, series, selection, prior attempt or revision change invalidates a held confirmation',async t=>{
 const f=fixture(t);
 for(const [i,patch] of [{project_id:'other'},{session_id:'other'},{round:3},{revision:5},{chosen:'picked'},
   {explorations:[previousRun({id:'replaced'})]},{recovery_notice:'EXPLORATION_WORKER_UNCONFIRMED'}].entries()){
  f.update({revision:100+i,explorations:[previousRun()]});
  const old=f.find(lastButton),[,nodes,,confirm]=open(f);
  f.update({revision:100+i,explorations:[previousRun()],...patch});
  const before=f.dialogs.length;old.dispatch('click');
  assert.equal(f.dialogs.length,before);
  await assert.rejects(async()=>confirm(values(nodes)),/Riapri/);
 }
 assert.deepEqual(f.sent,[]);
 f.update({revision:222,explorations:[previousRun()]});const [,nodes,,confirm]=open(f);f.setLive(false);
 await assert.rejects(async()=>confirm(values(nodes)),/Riapri/);
});

test('normal new local request remains usable with its original defaults when there is no compatible prior record',async t=>{
 const f=fixture(t);f.update({explorations:[]});
 assert.equal(f.find(lastButton),undefined);
 const [,nodes,label,confirm]=open(f,'Prova regia locale');assert.equal(label,'Avvia prova');
 assert.deepEqual(values(nodes),{engine:'compact',max_studies:2,max_seconds:600,max_new_tokens:512});
 assert.deepEqual(f.sent,[]);
 await confirm(values(nodes));await tick();
 assert.deepEqual(f.sent,[{action:'explore',max_studies:2,max_calls:3,max_seconds:600,max_new_tokens:512,revision:4}]);
});


test('a freshly opened post-rejection series never offers its archived generic request; an exact current study still can',async t=>{
 const f=fixture(t),prior=previousRun();
 f.update({explorations:[prior]});
 const [,priorNodes,,priorConfirm]=open(f);
 const current={id:'current-study',question:'Mostrare il totale della fattura',sources:[],text_only:false};
 const archive=[{round:1,reason:'Serie respinta',boards:[]}];
 f.update({revision:9,round:2,history:archive,explorations:[prior],studies:[current]});
 assert.equal(f.find(lastButton),undefined);
 await assert.rejects(async()=>priorConfirm(values(priorNodes)),/Riapri/);
 assert.equal(f.sent.length,0);
 const review=previousRun({id:'local-on-current',status:'cancelled',reason:null,elapsed_seconds:92,request:{revision:9,engine:'compact',
  study_id:current.id,max_studies:1,max_calls:1,max_seconds:100,max_new_tokens:200}});
 f.update({revision:12,round:2,history:archive,explorations:[prior,review],studies:[current]});
 const [,nodes,,confirm]=open(f);
 assert.match(text(nodes),/Mostrare il totale della fattura/);
 assert.doesNotMatch(text(nodes),/Serie respinta/);
 assert.equal(f.sent.length,0);
 f.update({revision:13,round:2,history:archive,explorations:[prior,review],studies:[{...current,id:'replacement'}]});
 await assert.rejects(async()=>confirm(values(nodes)),/Riapri/);
 assert.equal(f.sent.length,0);
});


test('leaving and reopening the identical reply or replacing a dialog never reuses the old confirmation',async t=>{
 const f=fixture(t),prior=previousRun(),first={explorations:[prior]};
 f.update(first);
 const [,nodes,,confirm]=open(f);
 f.update({project_id:'intermediate',session_id:'second'});
 f.update(first);
 await assert.rejects(async()=>confirm(values(nodes)),/Riapri/);
 assert.equal(f.sent.length,0);
 const [,obsoleteNodes,,obsolete]=open(f);
 const [,freshNodes,,fresh]=open(f);
 await assert.rejects(async()=>obsolete(values(obsoleteNodes)),/Riapri/);
 assert.equal(f.sent.length,0);
 await fresh(values(freshNodes));await tick();
 assert.equal(f.sent.length,1);assert.equal(f.sent[0].revision,4);
});

test('a queued confirmation is abandoned if its original view detaches before invoking the engine',async t=>{
 const f=fixture(t,{deferAction:true}),prior=previousRun(),first={explorations:[prior]};
 f.update(first);
 const [,nodes,,confirm]=open(f);
 await confirm(values(nodes));
 assert.equal(f.sent.length,0);
 f.update({project_id:'intermediate',session_id:'second'});
 f.update(first);
 await f.flush();
 assert.deepEqual(f.sent,[]);
 assert.match(f.errors.at(-1),/Riapri/);
 const [,activeNodes,,active]=open(f);
 await active(values(activeNodes));await f.flush();
 assert.equal(f.sent.length,1);assert.equal(f.sent[0].revision,4);
});

test('recognizes only settled revision and elapsed limits from the producer, not fabricated cancellation',t=>{
 const f=fixture(t),req=previousRun().request;
 f.update({revision:4,explorations:[previousRun({request:{...req,revision:3}})]});
 assert.equal(f.find(lastButton),undefined,'no persisted creation and settlement');
 f.update({revision:6,explorations:[previousRun({status:'cancelled',reason:null,elapsed_seconds:23,request:{...req,revision:4}})]});
 assert.equal(f.find(lastButton),undefined,'no persisted cancellation and worker acknowledgement');
 f.update({revision:7,explorations:[previousRun({status:'cancelled',reason:null,elapsed_seconds:122,request:{...req,revision:4}})]});
 assert.equal(f.find(lastButton),undefined,'elapsed after confirmed stop is clamped by producer');
 f.update({revision:8,explorations:[previousRun({status:'cancelled',reason:null,elapsed_seconds:121,request:{...req,revision:4}})]});
 assert.ok(f.find(lastButton));
 assert.deepEqual(f.sent,[]);
});

const savedCompose='Componi questo studio';
const materialGuide='Vai a Foto e logo';
const savedStudy={id:'open-study',question:'Rendere leggibile il catalogo',sources:[],text_only:false};
const materialScenario={studies:[savedStudy],required_materials:['logo','photo']};
const regularCompose={engine:'compact',max_seconds:'10',max_new_tokens:'100'};
const readReason=f=>f.root.querySelectorAll('p').find(n=>n.id==='studio-saved-study-material-state');
const savedCall={action:'explore',study_id:savedStudy.id,max_studies:1,max_calls:1,max_seconds:10,max_new_tokens:100,revision:4};

test('the saved-study action respects both known missing required materials and has one local focus path',t=>{
 const f=fixture(t);
 f.update({...materialScenario,missing_materials:['logo','photo']});
 assert.ok(f.find('Prova regia locale').disabled);
 const b=f.find(savedCompose);assert.ok(b.disabled);
 const reason=readReason(f);assert.ok(reason);
 assert.match(reason.textContent,/logo originale e foto reale/i);
 assert.equal(b.getAttribute('aria-describedby'),reason.id);
 const guide=f.find(materialGuide);assert.ok(guide);
 guide.dispatch('click');assert.equal(document.activeElement?.textContent,'Foto e logo');
 assert.equal(document.activeElement.tabIndex,-1);
 b.dispatch('click');assert.deepEqual(f.dialogs,[]);assert.deepEqual(f.sent,[]);
});

test('same revision and catalogue count refresh a blocked saved study when the material becomes available',async t=>{
 const f=fixture(t);
 f.update({...materialScenario,missing_materials:['photo']});
 const b=f.find(savedCompose);assert.ok(b.disabled);
 assert.match(readReason(f).textContent,/foto reale/i);
 assert.doesNotMatch(readReason(f).textContent,/logo originale/i);
 f.update({...materialScenario,missing_materials:[]});
 assert.equal(b.isConnected,false);
 assert.equal(f.find(materialGuide),undefined);
 assert.ok(!f.find(savedCompose).disabled);
 const [,fields,title,confirm]=open(f,savedCompose);
 assert.equal(title,'Avvia prova');assert.equal(f.sent.length,0);
 assert.match(text(fields),/Una chiamata per lo studio salvato/);
 await confirm(regularCompose);await tick();
 assert.deepEqual(f.sent,[savedCall]);
});

test('held confirmation cannot send when the authoritative materials change with the same revision and count',async t=>{
 const f=fixture(t);
 f.update({...materialScenario,missing_materials:[]});
 const [,,,confirm]=open(f,savedCompose);
 f.find(savedCompose).focus();
 f.update({...materialScenario,missing_materials:['logo']});
 assert.ok(f.find(savedCompose).disabled);
 assert.equal(document.activeElement?.textContent,materialGuide);
 await assert.rejects(async()=>confirm(regularCompose),/Foto e logo/);
 await tick();assert.deepEqual(f.sent,[]);
});

test('missing or malformed authoritativeness never creates a sent request or implies which asset is missing',t=>{
 const f=fixture(t);
 for(const material of [
  {required_materials:['logo']},
  {required_materials:['logo'],missing_materials:null},
  {required_materials:['logo'],missing_materials:'logo'},
  {required_materials:['logo'],missing_materials:['photo']},
  {required_materials:['logo'],missing_materials:['logo','logo']},
  {required_materials:['placeholders'],missing_materials:[]},
  {required_materials:null,missing_materials:[]}
 ]){
  f.update({studies:[savedStudy],...material});
  assert.ok(f.find(savedCompose).disabled);
  assert.match(readReason(f).textContent,/non confermata.*Aggiorna/i);
  assert.equal(f.find(materialGuide),undefined);
  f.find(savedCompose).dispatch('click');
 }
 assert.deepEqual(f.dialogs,[]);assert.deepEqual(f.sent,[]);
});

test('optional absent fields and an empty authoritative list retain the ordinary explicitly confirmed action',async t=>{
 const f=fixture(t);
 f.update({studies:[savedStudy],required_materials:[]});
 assert.equal(f.find(materialGuide),undefined);
 const [,,,confirm]=open(f,savedCompose);
 assert.deepEqual(f.sent,[]);
 await confirm(regularCompose);await tick();
 assert.deepEqual(f.sent,[savedCall]);
 await assert.rejects(async()=>confirm(regularCompose),/Riapri/);
 assert.equal(f.sent.length,1);
});

test('old saved study click and queued confirmation cannot cross scope, including A→B→A without a redraw',async t=>{
 const f=fixture(t,{deferAction:true});
 f.update({...materialScenario,missing_materials:[]});
 const [,,,confirm]=open(f,savedCompose);
 await confirm(regularCompose);
 f.invalidate();f.setLive(false);f.setLive(true);
 await f.flush();assert.deepEqual(f.sent,[]);
 assert.match(f.errors.at(-1),/Riapri/);
 const button=f.find(savedCompose);
 f.update({...materialScenario,project_id:'other',session_id:'otherSession',missing_materials:[]});
 const n=f.dialogs.length;
 button.dispatch('click');assert.equal(f.dialogs.length,n);
 assert.deepEqual(f.sent,[]);
 const [,,,valid]=open(f,savedCompose);await valid(regularCompose);await f.flush();
 assert.deepEqual(f.sent,[savedCall]);
});

test('unbound saved-study data never opens a form or sends a request',t=>{
 const f=fixture(t);
 for(const x of [{project_id:null},{session_id:null}]){
  f.update({...materialScenario,missing_materials:[],...x});
  assert.ok(f.find(savedCompose).disabled);
  f.find(savedCompose).dispatch('click');
  assert.equal(f.find(materialGuide),undefined);
 }
 assert.deepEqual(f.dialogs,[]);assert.deepEqual(f.sent,[]);
});

test('another saved study with the same button label does not inherit focus after a refresh',t=>{
 const f=fixture(t);
 const other={...savedStudy,id:'other-study',question:'Un altro studio'};
 const v={studies:[savedStudy,other],required_materials:[]};
 const controls=()=>f.root.querySelectorAll('button').filter(n=>n.getAttribute('aria-label')===savedCompose);
 f.update(v);
 const old=controls()[1];assert.ok(old);old.focus();
 f.update({...v,revision:5});
 assert.equal(old.isConnected,false);
 const replaced=controls()[1];
 assert.equal(document.activeElement,replaced);
 assert.deepEqual(f.sent,[]);
});

const initiative='Prova regia locale';
const initialDraft={engine:'compact',max_studies:'4',max_seconds:'17',max_new_tokens:'123'};
const heldCommand={action:'explore',max_studies:4,max_calls:5,max_seconds:17,max_new_tokens:123,revision:4};
const late=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const appSource=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const clip=(first,last)=>{
 const a=appSource.indexOf(first),b=appSource.indexOf(last,a+first.length);
 assert.ok(a>=0&&b>a);return appSource.slice(a,b);
};
const data={v:1,id:'one-request',op:'studio',input:{project_id:'project',session_id:'session',command:heldCommand}};
const callLimitEnvelope={v:1,id:data.id,ok:false,error:{code:'CALL_LIMIT',detail:'CALL_LIMIT'}};
function checkPost(status,body,d=data){
 const context=vm.createContext({
  fetch:async(path,opts)=>{assert.equal(path,'/rpc');assert.equal(opts.credentials,'same-origin');return {status,ok:status===200,json:async()=>body};},
  siteErrors:{},explorationError:Gallery.explorationError,StudioProposalCallLimit:Gallery.StudioProposalCallLimit,
 });
 return new vm.Script(clip('async function post(','const imageRead=')+'post("/rpc",request)').runInContext(Object.assign(context,{request:d}));
}
async function callLimitFailure(){
 try{await checkPost(200,callLimitEnvelope);}
 catch(e){return e;}
 assert.fail('must be an error envelope');
}
const hasBrand=e=>typeof Gallery.StudioProposalCallLimit==='function'&&e instanceof Gallery.StudioProposalCallLimit;

test('only exact correlated in-scope bridge failure can attest a pre-start call-limit refusal',async()=>{
 const right=await callLimitFailure();
 assert.ok(hasBrand(right),'matches v1, id, HTTP 200 and local ordinary scope');
 for(const [status,record,input] of [
  [503,callLimitEnvelope,data],[200,{...callLimitEnvelope,id:'other'},data],[200,{...callLimitEnvelope,v:2},data],
  [200,{error:{code:'CALL_LIMIT'},ok:false},data],[200,{...callLimitEnvelope,ok:'false'},data],
  [200,{...callLimitEnvelope,output:{}},data],[200,{...callLimitEnvelope,error:{code:'TIME_LIMIT',detail:'CALL_LIMIT'}},data],
  [200,callLimitEnvelope,{...data,op:'workspace.get'}],
  ...['study_id','review','extend','develop','codex_materials'].map(key=>
   [200,callLimitEnvelope,{...data,input:{...data.input,command:{...data.input.command,[key]:'x'}}}]),
  [200,callLimitEnvelope,{...data,input:{...data.input,command:{...data.input.command,engine:'codex_sol'}}}],
 ]){
  await assert.rejects(async()=>checkPost(status,record,input),error=>!hasBrand(error));
 }
 const alreadyOpen={v:1,id:data.id,ok:true,output:{explorations:[{status:'open',reason:'CALL_LIMIT'}]}};
 assert.deepEqual(await checkPost(200,alreadyOpen),alreadyOpen);
});

test('the real modal host supplies a handle only for its still-open same instance',()=>{
 const nodes=new Map();
 const $=selector=>{
  if(!nodes.has(selector))nodes.set(selector,{focus(){},replaceChildren(){}});
  return nodes.get(selector);
 };
 const dialog={open:false,querySelector(){return null;},showModal(){this.open=true;}};
 const context=vm.createContext({$,dialog,document:{activeElement:null},modal:null,modalProgress(){}});
 new vm.Script(clip('function show(',"$('#dialog-x').onclick=")).runInContext(context);
 const a=context.show('A',[],'OK',()=>{});
 assert.equal(typeof a,'function');assert.equal(a(),true);
 const b=context.show('B',[],'OK',()=>{});
 assert.equal(a(),false);assert.equal(b(),true);
 dialog.open=false;assert.equal(b(),false);
});

test('typed call-limit refusal preserves the original fields, focuses proposals, and only explicit reduction can resend',async t=>{
 const refusal=await callLimitFailure();
 const f=fixture(t,{reply:command=>{
  if(command.max_studies===4)throw refusal;
  return {explorations:[]};
 }});
 f.update();
 const [,fields,,confirm]=open(f,initiative);
 const proposal=fields.flatMap(x=>[...x.tree()]).find(n=>n.name==='max_studies');
 for(const node of fields.flatMap(x=>[...x.tree()]).filter(n=>n.name))node.value=initialDraft[node.name];
 assert.deepEqual(f.sent,[]);
 await assert.rejects(async()=>confirm(initialDraft),/limite di chiamate.*proposte/i);
 assert.deepEqual(f.sent,[heldCommand]);
 assert.equal(document.activeElement,proposal);
 assert.equal(proposal.getAttribute('aria-invalid'),'true');
 assert.deepEqual(values(fields),initialDraft);
 assert.deepEqual(f.errors,[]);
 await assert.rejects(async()=>confirm(initialDraft),/Riduci/);
 await assert.rejects(async()=>confirm({...initialDraft,max_studies:'5'}),/Riduci/);
 assert.equal(f.sent.length,1);
 proposal.value='3';proposal.oninput();
 assert.equal(proposal.getAttribute('aria-invalid'),undefined);
 await confirm({...initialDraft,max_studies:'3'});
 assert.deepEqual(f.sent,[heldCommand,{...heldCommand,max_studies:3,max_calls:4}]);
 await assert.rejects(async()=>confirm({...initialDraft,max_studies:'2'}),/Riapri/);
 assert.equal(f.sent.length,2);
});

test('the minimum request is not resubmitted or used to advertise a precise budget balance',async t=>{
 const refusal=await callLimitFailure();
 const f=fixture(t,{reply:()=>{throw refusal;}});f.update();
 const [,,,confirm]=open(f,initiative);
 await assert.rejects(async()=>confirm({...initialDraft,max_studies:'1'}),/anche una proposta/i);
 await assert.rejects(async()=>confirm({...initialDraft,max_studies:'2'}),/anche una proposta/i);
 assert.equal(f.sent.length,1);assert.equal(f.sent[0].max_calls,2);
});

test('unknown outcome, foreign refusal text or an accepted open run cannot authorize a second submit in the same modal',async t=>{
 for(const response of [()=>{throw Error('CALL_LIMIT: connection lost');},
   ()=>({explorations:[{status:'open',reason:'CALL_LIMIT'}]})]){
  const f=fixture(t,{reply:response});f.update();
  const [,,,confirm]=open(f,initiative);
  await confirm(initialDraft);await tick();
  await assert.rejects(async()=>confirm({...initialDraft,max_studies:'3'}),/Riapri/);
  assert.equal(f.sent.length,1);
  f.closeModal();
 }
});

test('double submit, dismissed modal, or a stale A→B→A cannot unlock a late refusal',async t=>{
 const refusal=await callLimitFailure();
 for(const abandoned of ['dismiss','aba','replace']){
  const pending=late(),f=fixture(t,{reply:()=>pending.promise});f.update();
  const [,,,confirm]=open(f,initiative);
  const first=confirm(initialDraft);
  await assert.rejects(async()=>confirm({...initialDraft,max_studies:'3'}),/Riapri/);
  if(abandoned==='dismiss')f.closeModal();
  else if(abandoned==='aba'){f.invalidate();f.setLive(false);f.setLive(true);}
  else f.replaceModal();
  pending.reject(refusal);
  await first;
  await assert.rejects(async()=>confirm({...initialDraft,max_studies:'3'}),/Riapri/);
  assert.equal(f.sent.length,1);
  assert.deepEqual(f.errors,[]);
 }
});

test('a change of actual Studio snapshot while the modal is open invalidates the first click',async t=>{
 const f=fixture(t);f.update();
 const [,,,oldConfirm]=open(f,initiative);
 f.update({revision:5});
 await assert.rejects(async()=>oldConfirm(initialDraft),/Riapri/);
 assert.deepEqual(f.sent,[]);
 const [,,,newConfirm]=open(f,initiative);
 await newConfirm(initialDraft);
 assert.deepEqual(f.sent,[{...heldCommand,revision:5}]);
});

test('same class returned from saved or previous forms does not add their budget-edit recovery',async t=>{
 const refusal=await callLimitFailure();
 const f=fixture(t,{reply:()=>{throw refusal;}});
 f.update({studies:[savedStudy]});
 const [,,,saved]=open(f,savedCompose);
 await saved(regularCompose);await tick();
 await assert.rejects(async()=>saved(regularCompose),/Riapri/);
 f.update({revision:7,explorations:[previousRun()]});
 const [,,,previous]=open(f,lastButton);
 await previous(initialDraft);await tick();
 await assert.rejects(async()=>previous({...initialDraft,max_studies:'3'}),/Riapri/);
 assert.equal(f.sent.length,2);
});

test('a same-scope refresh after an uncorrelated failure keeps legacy feedback without reopening the request',async t=>{
 const pending=late(),f=fixture(t,{reply:()=>pending.promise});f.update();
 const [,,,confirm]=open(f,initiative);
 const started=confirm(initialDraft);
 f.update({revision:5});
 pending.reject(Error('Esito non confermato dal servizio locale.'));
 await started;
 assert.deepEqual(f.errors,['Esito non confermato dal servizio locale.']);
 await assert.rejects(async()=>confirm({...initialDraft,max_studies:'3'}),/Riapri/);
 assert.equal(f.sent.length,1);
});
