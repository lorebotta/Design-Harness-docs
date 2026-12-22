import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {startBridge} from '../server.mjs';
import {createGallery} from '../public/gallery.js';
import {localPlanReadback,localPlanTarget,validLocalPlanRequest,validLocalPlanSteps} from '../public/studio-plan.js';

// Real Node bridge and ordinary Gallery controller, controlled backend/DOM.
// Does not build Rust, start a browser/provider or touch a project/vault.
const A={project_id:'p-a',session_id:'s-a'}, B={project_id:'p-a',session_id:'s-b'};
const ok=(v,output)=>({v:1,id:v.id,ok:true,output}),no=(v,code)=>({v:1,id:v.id,ok:false,error:{code}});
const select=(scope=A,extra={})=>({...scope,revision:7,round:2,state:'selected',chosen:'board-one',active_version:null,selected_by:'user',
 brief:'Esempio fittizio di un appuntamento',boards:[{id:'board-one',title:'Appuntamento',study_id:'local-study',frames:{},notes:[]}],studies:[{id:'local-study',sources:[]}],
 versions:[],explorations:[],library_revision:0,local_plan_start:true,...extra});
const steps=[{action:'click',role:'button',name:'Conferma esempio'},{action:'expectExactText',role:'status',name:'Esito esempio',value:'Esempio confermato'}];
const payload={...A,board_id:'board-one',round:2,revision:7,steps,confirm:true};
const delay=()=>{let yes;const promise=new Promise(resolve=>yes=resolve);return {promise,yes};};
const goodReply=(v,extra={})=>ok(v,select(A,{revision:8,local_plan_start:false,step_count:2,...extra}));
const key=({project_id,session_id})=>JSON.stringify([project_id,session_id]);
async function bridgeFixture(t,implementation){
 const calls=[];const b=await startBridge({invoke:async v=>{calls.push(v);return implementation(v)}});t.after(()=>b.close());let serial=0;
 let headers={Origin:b.origin,'Content-Type':'application/json'};
 const post=(path,input)=>fetch(b.origin+path,{method:'POST',headers,body:JSON.stringify(input)});
 const boot=await post('/session',{ticket:new URL(b.url).hash.slice(1)});assert.equal(boot.status,200);await boot.json();
 headers={...headers,Cookie:boot.headers.get('set-cookie').split(';')[0]};
 const rpc=async(op,input)=>{const r=await post('/rpc',{v:1,id:'r'+(++serial),op,input});return {status:r.status,...await r.json()};};
 return {calls,rpc,post,url:b.origin};
}

test('closed input subset exactly matches the current worker action forms and rejects new scope, scripts, missing and malformed rows',()=>{
 const contract=JSON.parse(readFileSync(new URL('../../../workers/browser/src/flow-contract.json',import.meta.url)));
 assert.equal(contract.version,1);assert.equal(validLocalPlanRequest(payload),true);
 for(const row of steps){const form=contract.forms.find(f=>f.actions.includes(row.action));assert.ok(form.target&&contract.roles.includes(row.role));assert.equal(form.value==='text',Object.hasOwn(row,'value'));}
 for(const bad of [{confirm:false},{other:true},{board_id:'../other'},{session_id:'s\n'},{round:'2'},{revision:0xffffffff},{steps:[]},{steps:[steps[0]]},{steps:[{...steps[0],selector:'#one'},steps[1]]},{steps:[steps[0],{action:'expectURL',value:'https://example.invalid'}]},{steps:[steps[0],{...steps[1],role:'imaginary'}]},{steps:[steps[0],{...steps[1],name:'x'.repeat(201)}]},{steps:[steps[0],{...steps[1],value:'\u0000'}]}]) assert.equal(validLocalPlanRequest({...payload,...bad}),false,JSON.stringify(bad));
 assert.ok(validLocalPlanSteps([steps[0],{action:'expectFocus',role:'button',name:'Riprendi'}]));
});
test('typed Studio command really crosses localhost, saves no external work and reopens authoritative count',async t=>{
 let doc=select();let builds=0;
 const f=await bridgeFixture(t,v=>{
  if(v.op==='workspace.get')return ok(v,{...A,projects:[],sessions:[],studio:doc});
  if(v.op!=='studio'||v.input.command.action!=='plan_local'){builds++;return no(v,'UNEXPECTED_COMMAND');}
  const c=v.input.command;
  if(c.revision!==doc.revision||c.round!==doc.round||c.board_id!==doc.chosen||!doc.local_plan_start)return no(v,'STALE_STUDIO');
  doc={...doc,revision:8,local_plan_start:false,step_count:2};return ok(v,doc);
 });
 assert.ok(localPlanTarget((await f.rpc('workspace.get',A)).output.studio,key(A)));
 for(const action of ['plan','plan_local','implement','arm_delegation'])assert.equal((await f.rpc('studio',{...A,command:{action}})).status,400);
 assert.equal((await f.rpc('studio.plan.create',{...payload,steps:[steps[1],steps[0]]})).status,400);
 assert.equal(f.calls.length,1);
 assert.deepEqual((await f.rpc('studio.plan.create',payload)).output,{step_count:2});
 assert.deepEqual(f.calls[1].input,{...A,command:{action:'plan_local',board_id:'board-one',round:2,revision:7,steps,confirm:true}});
 const reopened=(await f.rpc('workspace.get',A)).output.studio;
 assert.equal(reopened.step_count,2);assert.equal(localPlanTarget(reopened,key(A)),null);
 assert.equal((await f.rpc('studio.plan.create',payload)).error.code,'LOCAL_PLAN_CHANGED');
 assert.equal(builds,0);assert.equal(f.calls.length,4);
 const module=await fetch(f.url+'/studio-plan.js');assert.equal(module.status,200);assert.match(module.headers.get('content-type'),/^text\/javascript/);await module.text();
});
test('stale or different board/scope and unknown responses cannot confirm success or implicitly retry',async t=>{
 let mode='stale';const f=await bridgeFixture(t,v=>{
  if(mode==='stale')return no(v,'LOCAL_PLAN_SCOPE_CHANGED');if(mode==='pending')return no(v,'RUN_ALREADY_ACTIVE');
  if(mode==='corrupt')return {...goodReply(v),id:'unrelated'};
  if(mode==='wrong-scope')return goodReply(v,B);
  if(mode==='wrong-count')return goodReply(v,{step_count:3});
  if(mode==='still-open')return goodReply(v,{local_plan_start:true});
  if(mode==='backend-absent')return no(v,'INVALID_COMMAND');
  throw Error('lost fixture receipt');
 });
 for(const state of ['stale','pending','corrupt','wrong-scope','wrong-count','still-open','backend-absent','transport']){
  mode=state;const start=f.calls.length,r=await f.rpc('studio.plan.create',payload);
  assert.equal(r.error.code,['stale','pending'].includes(state)?'LOCAL_PLAN_CHANGED':'LOCAL_PLAN_UNCONFIRMED');
  assert.equal(f.calls.length,start+1);assert.equal(r.output,undefined);
 }
});

const scaffold=readFileSync(new URL('studio-direction-record.test.mjs',import.meta.url),'utf8');
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
function section(s,start,end){const a=s.indexOf(start),b=s.indexOf(end,a);assert.ok(a>=0&&b>a);return s.slice(a,b);}
const Element=vm.runInThisContext(section(scaffold,'class Element','const tick')+'\nElement');
const renderCall='const key=chatKey();\n'+section(app,' const scope=context();\n gallery.render(','\n if(model.studio){');
function galleryFixture(t,{fail=false,mutateAnswer,fetchAnswer}={}){
 const before=globalThis.document; t.after(()=>{globalThis.document=before});
 const body=new Element('body'),root=new Element('main');body.append(root);
 globalThis.document={activeElement:null,createTextNode:s=>s,createElement:n=>new Element(n),createDocumentFragment:()=>new Element('fragment')};
 const el=(...args)=>Object.assign(new Element(...args),{classList:new Set()}),calls=[];let modal=null,d=null,generation=Symbol(),mountedKey;
 const gallery=createGallery(root,{el,btn:(label,fn)=>{const b=el('button','',label);b.addEventListener('click',fn);return b;},
  show:(title,nodes,label,fn)=>{modal={title,nodes,label,fn}},field:(label,name)=>Object.assign(el('input','',label),{name}),action:fn=>fn(),toast:()=>{}});
 const reads=[];let readReply;
 const scope=()=>JSON.parse(mountedKey),ctx=vm.createContext({gallery,model:{},chatKey:()=>mountedKey,context:()=>({project_id:scope()[0],session_id:scope()[1]}),busy:false,imageRead:()=>false,
  localPlanReadback,pendingLocalPlans:new Map(),awaitingStudio:new Map(),epoch:0,fingerprint:null,clearFatal(){},syncButtons(){},guardRejectDialog(){},modal:null,
  drafts:new Map(),previews:new Map(),$(){return {value:''}},crypto:{randomUUID:()=>String(reads.length+1)},
  fetch:async(path,init)=>{
   const v=JSON.parse(init.body);reads.push({path,init,v});
   if(fetchAnswer)return fetchAnswer(path,v);
   const observed=await readReply?.(v);
   if(observed===undefined)throw Error('fixture has no reply');
   return {ok:observed.status===200,status:observed.status,json:async()=>observed.body};
  },
  mutate:async(op,input)=>{calls.push({op,input:JSON.parse(JSON.stringify(input))});if(fail)throw Error('Salvataggio non confermato.');return mutateAnswer?mutateAnswer():{step_count:2};}});
 vm.runInContext(section(app,'async function post(','const imageRead=')+section(app,'async function refresh(','async function load(')+
  section(app,'async function submitLocalPlan(','function syncButtons('),ctx);
 ctx.render=()=>vm.runInContext('(function(){'+renderCall+'})()',ctx);
 const draw=(newDoc)=>{d=newDoc;ctx.model.studio=d;mountedKey=key(d);[ctx.p,ctx.s]=scope();ctx.workspaceNavigation=generation;ctx.render();};
 const button=(label='Prepara piano di verifica')=>root.querySelectorAll('button').find(b=>b.textContent===label);
 return {draw,button,calls,reads,root,modal:()=>modal,reply(fn){readReply=fn;},
  bounce(){mountedKey=key(B);generation=ctx.workspaceNavigation=Symbol();mountedKey=key(A);ctx.epoch++;}};

}
const fields={start_role:'button',start_name:'Conferma esempio',result_action:'expectExactText',result_role:'status',result_name:'Esito esempio',result_text:'Esempio confermato'};

test('ordinary Gallery requires named scope and explicit review then sends only typed local steps',async t=>{
 const f=galleryFixture(t);f.draw(select());assert.ok(f.button());f.button().dispatch('click');
 assert.equal(f.modal().label,'Rivedi i due passi');assert.equal(f.calls.length,0);
 assert.equal(new Set(f.modal().nodes.filter(n=>n.name).map(n=>n.name)).size,6);
 assert.throws(()=>f.modal().fn({...fields,result_name:''}),/nomi esatti/);
 f.modal().fn(fields);assert.equal(f.modal().label,'Salva piano');assert.equal(f.calls.length,0);
 assert.match(f.modal().nodes.map(n=>n.textContent).join(' '),/Conferma esempio.*Esito esempio.*Esempio confermato/);
 assert.match(f.modal().nodes.map(n=>n.textContent).join(' '),/non avvia/);
 await f.modal().fn();assert.deepEqual(f.calls,[{op:'studio.plan.create',input:payload}]);
 await assert.rejects(f.modal().fn(),/già inviata/);assert.equal(f.calls.length,1);
 f.draw(select(A,{revision:8,local_plan_start:false,step_count:2}));assert.equal(f.button(),undefined);assert.match(f.root.textContent,/salvato · 2 passi.*Non è un risultato/);
});
test('old or unsupported authority, already occupied plan and pending states have no setup action',t=>{
 const f=galleryFixture(t);
 for(const extra of [{local_plan_start:undefined},{local_plan_start:false},{step_count:0},{recovery_notice:'UNVERIFIED'},
  {explorations:[{id:'one',status:'running',request:{engine:'compact',max_seconds:15,max_studies:1,max_calls:2},receipts:[]}]},{versions:[{}]},{state:'gallery'},{selected_by:'system'},{chosen:'other'},{active_version:'run'}]){
  f.draw(select(A,extra));assert.equal(f.button(),undefined,JSON.stringify(extra));
 }
 assert.equal(f.calls.length,0);
});
test('review becomes stale on changed scope, changed revision or A–B–A before the asynchronous polling returns',async t=>{
 const f=galleryFixture(t);
 for(const change of [f=>f.draw(select(B)),f=>f.draw(select(A,{revision:8})),f=>f.bounce()]){
  f.draw(select());f.button().dispatch('click');f.modal().fn(fields);const review=f.modal();change(f);
  await assert.rejects(review.fn(),/cambiata/);
 }
 assert.deepEqual(f.calls,[]);
});
test('ambiguous delivery preserves the review and cannot resend the same intent',async t=>{
 const f=galleryFixture(t,{fail:true});f.draw(select());f.button().dispatch('click');f.modal().fn(fields);
 await assert.rejects(f.modal().fn(),/non confermato/);await assert.rejects(f.modal().fn(),/già inviata/);assert.equal(f.calls.length,1);
});
test('late success after navigation cannot refresh or move the new workspace',async()=>{
 const gate=delay(),reads=[];const ctx={busy:false,epoch:0,gallery:{clearLibraryCriterion(){}},syncButtons(){},workspaceNavigation:Symbol(),p:'A',s:'one',refresh:()=>reads.push([ctx.p,ctx.s]),rpc:async()=>gate.promise};
 const mutate=vm.runInNewContext(section(app,'async function mutate(','async function action(')+'\nmutate',ctx);
 const pending=mutate('studio.plan.create',payload);ctx.p='B';ctx.s='two';ctx.workspaceNavigation=Symbol();gate.yes({step_count:2});
 assert.equal((await pending).step_count,2);assert.deepEqual([ctx.p,ctx.s],['B','two']);assert.deepEqual(reads,[]);
});
test('closing the review and reopening the same unchanged workspace cannot re-send an unconfirmed plan',async t=>{
 const f=galleryFixture(t,{fail:true});f.draw(select());f.button().dispatch('click');f.modal().fn(fields);
 await assert.rejects(f.modal().fn(),/non confermato/);
 const reopen=f.button();
 if(reopen){
  reopen.dispatch('click');f.modal().fn(fields);
  await assert.rejects(f.modal().fn(),/non confermato|Verifica prima/);
 }
 assert.equal(f.calls.length,1);
});
const inspect='Verifica lo stato del piano';
const workspace=(v,doc)=>({status:200,body:ok(v,{project_id:doc.project_id,session_id:doc.session_id,projects:[],sessions:[],studio:doc})});
async function openUnknown(f){
 f.draw(select());f.button().dispatch('click');f.modal().fn(fields);
 await assert.rejects(f.modal().fn(),/non confermato/);
}
test('only an explicit correlated current read can unlock preparation; a redraw or an ABA cannot',async t=>{
 const f=galleryFixture(t,{fail:true});await openUnknown(f);
 f.draw(select());f.bounce();f.draw(select());
 assert.equal(f.button(),undefined);assert.equal(f.reads.length,0);assert.equal(f.calls.length,1);
 for(const make of [
  v=>workspace({...v,id:'other'},select()),
  v=>workspace(v,select(B)),
  v=>workspace(v,select(A,{revision:6})),
  v=>workspace(v,select(A,{round:1})),
  v=>({status:409,body:workspace(v,select()).body}),
  v=>workspace(v,select(A,{local_plan_start:undefined})),
  v=>workspace(v,select(A,{local_plan_start:false,step_count:2}))
 ]){
  f.reply(make);await assert.rejects(f.button(inspect).dispatch('click'),/spazio di lavoro previsto|non è verificabile|non verificabile/);
  assert.equal(f.button(),undefined);
 }
 f.reply(v=>workspace(v,select()));await f.button(inspect).dispatch('click');
 assert.ok(f.button());assert.equal(f.button(inspect),undefined);assert.equal(f.calls.length,1);
 f.button().dispatch('click');f.modal().fn(fields);
 await assert.rejects(f.modal().fn(),/non confermato/);
 assert.equal(f.calls.length,2,'a fresh human confirmation after the reviewed authoritative read is a new intent');
 assert.ok(f.reads.every(({path,init,v})=>path==='/rpc'&&init.cache==='no-store'&&v.op==='workspace.get'&&v.input.project_id===A.project_id&&v.input.session_id===A.session_id));
});
test('explicit read already showing a plan never starts another request or attributes it to the old save',async t=>{
 const f=galleryFixture(t,{fail:true});await openUnknown(f);
 f.reply(v=>workspace(v,select(A,{revision:8,local_plan_start:false,step_count:2})));
 await f.button(inspect).dispatch('click');assert.equal(f.button(),undefined);assert.equal(f.button(inspect),undefined);
 assert.match(f.root.textContent,/Piano di verifica salvato · 2 passi.*Non è un risultato/);assert.equal(f.calls.length,1);
});
test('a late read after A–B–A cannot clear the barrier, and a neighboring session is not locked',async t=>{
 const f=galleryFixture(t,{fail:true});await openUnknown(f);const reply=delay();
 f.reply(async v=>{await reply.promise;return workspace(v,select())});
 const read=f.button(inspect).dispatch('click');f.bounce();f.draw(select(B));assert.ok(f.button(),'neighbor remains usable');
 f.draw(select());reply.yes();await read;assert.equal(f.button(),undefined);assert.ok(f.button(inspect));assert.equal(f.calls.length,1);
});
test('a late successful save after A–B–A cannot unlock the reopened view by itself',async t=>{
 const reply=delay(),f=galleryFixture(t,{mutateAnswer:()=>reply.promise});
 f.draw(select());f.button().dispatch('click');f.modal().fn(fields);const send=f.modal().fn();
 f.bounce();f.draw(select());reply.yes({step_count:2});await send;
 assert.equal(f.button(),undefined);assert.ok(f.button(inspect));assert.equal(f.reads.length,0);
});
test('explicit Gallery readback uses the real local bridge and rejects a different RPC id',async t=>{
 let wrong=true;
 const b=await bridgeFixture(t,v=>workspace(wrong?{...v,id:'foreign'}:v,select()).body);
 const f=galleryFixture(t,{fail:true,fetchAnswer:b.post});await openUnknown(f);
 await assert.rejects(f.button(inspect).dispatch('click'),/non verificabile/);
 assert.equal(f.button(),undefined);wrong=false;
 await f.button(inspect).dispatch('click');assert.ok(f.button());
 assert.deepEqual(b.calls.map(c=>[c.op,c.input]),[['workspace.get',A],['workspace.get',A]]);
 assert.equal(f.calls.length,1);
});
