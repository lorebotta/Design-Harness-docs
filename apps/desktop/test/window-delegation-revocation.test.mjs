import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createGallery} from '../public/gallery.js';
import {startBridge,windowRevocation} from '../server.mjs';

// Synthetic Studio documents and engine; the receipt mediator and Gallery code are real.
const project_id='p1',session_id='s1',scope={project_id,session_id};
const read=(s=scope)=>({v:1,id:'read',op:'workspace.get',input:s});
const revoke=(receipt,over={})=>({v:1,id:'rev',op:'studio.delegation.revoke',input:{receipt,confirm:true,...over}});
const board=id=>({id,title:id,frames:{},notes:[],observations:[],study_id:'study'});
const view=(s=scope,x={})=>({...s,view:'gallery',revision:4,round:2,state:'gallery',chosen:null,active_version:null,
 boards:[board('one'),board('two')],studies:[{id:'study',sources:[]}],versions:[],delegation_armed:true,delegation_attempted:false,
 explorations:[],library_revision:0,...x});
const ok=(v,output)=>({v:1,id:v.id,ok:true,output});
const response=(v,d=view(v.input))=>ok(v,{...v.input,projects:[],sessions:[],studio:d});
const handle=r=>r.output.studio?.window_revoke_receipt;
const defer=()=>{let yes;const promise=new Promise(resolve=>yes=resolve);return {promise,yes};};
const stale={code:'WINDOW_GRANT_STALE'},unknown={code:'WINDOW_REVOKE_UNCONFIRMED'};
const normal=(v)=>v.op==='workspace.get'?response(v):ok(v,view(scope,{revision:5,delegation_armed:false}));

test('current host read grants only one confirmed revocation, never accepts client scope, payload or a second call',async()=>{
 const calls=[],go=windowRevocation(async v=>{calls.push(v);return normal(v)}),r=handle(await go(read()));
 assert.match(r,/^[\w-]{32}$/);assert.equal(r,handle(await go(read())));
 for(const extra of [{confirm:false},{confirm:1},{project_id:'p2'},{revision:5},{command:{action:'arm_delegation'}},{drafts:[]},{path:'other'}])await assert.rejects(go(revoke(r,extra)),stale);
 assert.equal(calls.length,2);assert.deepEqual(await go(revoke(r)),ok(revoke(r),{revoked:true}));
 assert.deepEqual(calls.at(-1),{v:1,id:'rev',op:'studio',input:{...scope,command:{action:'revoke_delegation',revision:4}}});
 await assert.rejects(go(revoke(r)),stale);assert.equal(calls.length,3);
});
test('receipts are volatile, cannot cross windows, assignments or project, and ABA navigation invalidates the first',async()=>{
 const a=windowRevocation(normal),b=windowRevocation(normal),r=handle(await a(read()));const other=handle(await b(read()));
 assert.notEqual(other,r);await assert.rejects(b(revoke(r)),stale);
 await a(read({project_id,session_id:'s2'}));await assert.rejects(a(revoke(r)),stale);
 const newA=handle(await a(read()));assert.notEqual(r,newA);await assert.rejects(a(revoke(r)),stale);
 await a(read({project_id:'p2',session_id}));await assert.rejects(a(revoke(newA)),stale);
});
test('only a current engine scope, armed/unchosen/unattempted pair with exact positive revisions is actionable',async()=>{
 const injected='X'.repeat(32);
 for(const extra of [{project_id:'other'},{session_id:'other'},{round:0},{revision:0},{revision:1.5},{view:'other'},{chosen:'one'},{active_version:'run'},{state:'selected'},{versions:[{}]},{boards:[]},{recovery_notice:'UNVERIFIED'},{delegation_armed:false},{delegation_attempted:true}]){
  const go=windowRevocation(async v=>response(v,view(scope,{window_revoke_receipt:injected,...extra})));assert.equal(handle(await go(read())),undefined);await assert.rejects(go(revoke(injected)),stale);
 }
 const implicit=windowRevocation(async v=>ok(v,{...scope,studio:view()}));assert.equal(handle(await implicit(read({}))),undefined);
});
test('stale async reads cannot mint after a navigation, consumed handles fail while waiting, and no retry on ambiguity',async()=>{
 const gate=defer(),slow=defer();let n=0,commands=0;
 const go=windowRevocation(async v=>{if(v.op==='workspace.get'){if(++n===2)await slow.promise;return response(v)}commands++;return gate.promise});
 const r=handle(await go(read()));const old=go(read());const pending=go(revoke(r));
 await assert.rejects(go(revoke(r)),stale);assert.equal(handle(await go(read())),undefined);
 const b=handle(await go(read({project_id,session_id:'s2'})));assert.ok(b);slow.yes();assert.equal(handle(await old),undefined);
 gate.yes({v:1,id:'wrong',ok:true,output:{revoked:true}});await assert.rejects(pending,unknown);assert.equal(commands,1);
});
test('an uncorrelated or incomplete write ACK cannot be reported as a successful revocation',async()=>{
 for(const reply of [undefined,{v:1,id:'rev',ok:false,error:{code:'STALE_STUDIO'}},ok({id:'bad'},view()),ok({id:'rev'},view(scope,{revision:5})),ok({id:'rev'},view({project_id:'p2',session_id},{revision:5,delegation_armed:false})),ok({id:'rev'},view(scope,{revision:7,delegation_armed:false}))]){
  let changes=0;const go=windowRevocation(async v=>{if(v.op==='workspace.get')return response(v);changes++;return reply});const r=handle(await go(read()));await assert.rejects(go(revoke(r)),unknown);await assert.rejects(go(revoke(r)),stale);assert.equal(changes,1);
 }
});
test('explicit HTTP operation is distinct: generic studio continues to reject all three CLI actions',async t=>{
 const calls=[];const b=await startBridge({invoke:async v=>{calls.push(v);return normal(v)}});t.after(()=>b.close());
 const post=(path,input,cookie='')=>fetch(b.origin+path,{method:'POST',headers:{Origin:b.origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(input)});
 const login=await post('/session',{ticket:new URL(b.url).hash.slice(1)});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];
 const wr=await (await post('/rpc',read(),cookie)).json(),r=handle(wr);assert.ok(r);
 for(const action of ['arm_delegation','develop_delegated','revoke_delegation','revoke_window_grant'])assert.equal((await post('/rpc',{v:1,id:'a',op:'studio',input:{...scope,command:{action,revision:4}}},cookie)).status,400);
 assert.equal((await post('/rpc',revoke(r))).status,403);assert.equal(calls.length,1);
 const done=await (await post('/rpc',revoke(r),cookie)).json();assert.deepEqual(done,ok(revoke(r),{revoked:true}));assert.equal(calls.length,2);
});

const scaffold=readFileSync(new URL('studio-direction-record.test.mjs',import.meta.url),'utf8');
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
function section(s,start,end){const a=s.indexOf(start),b=s.indexOf(end,a);assert.ok(a>=0&&b>a);return s.slice(a,b);}
const Element=vm.runInThisContext(section(scaffold,'class Element','const tick')+'\nElement');
const renderCall='const key=chatKey();\n'+section(app,' const scope=context();\n gallery.render(','\n if(model.studio){');
function fixture(t,go){
 const before=globalThis.document; t.after(()=>{globalThis.document=before});
 const body=new Element('body'),root=new Element('main');body.append(root);
 globalThis.document={activeElement:null,createTextNode:s=>s,createElement:n=>new Element(n),createDocumentFragment:()=>new Element('fragment')};
 const el=(...args)=>new Element(...args),calls=[];let modal=null,d=null;
 const gallery=createGallery(root,{el,btn:(label,fn)=>{const b=el('button','',label);b.addEventListener('click',fn);return b;},
  show:(title,body,label,fn)=>{modal={title,label,fn}},field:()=>el('input'),action:fn=>fn(),toast:()=>{}});
 const draw=(newDoc)=>{d=newDoc;const s={project_id:d.project_id,session_id:d.session_id};const key=JSON.stringify(Object.values(s));
 const ctx={gallery,model:{studio:d},chatKey:()=>key,context:()=>s,busy:false,imageRead:()=>false,pendingLocalPlans:new Map(),
 mutate:(op,input)=>{calls.push({op,input:JSON.parse(JSON.stringify(input))});return go({v:1,id:'rev',op,input})},p:s.project_id,s:s.session_id};vm.runInNewContext(renderCall,ctx);};
 const button=()=>root.querySelectorAll('button').find(b=>b.textContent==='Revoca Delega');
 return {draw,button,calls,modal:()=>modal};
}
test('Gallery renders and confirms the real receipt only; actual shell dispatch uses the revocation-only operation',async t=>{
 const writes=[];const go=windowRevocation(async v=>{if(v.op==='studio')writes.push(v);return normal(v)});const f=fixture(t,go);
 const w=await go(read());f.draw(w.output.studio);assert.ok(f.button());assert.equal(writes.length,0);
 f.button().dispatch('click');assert.equal(f.modal().label,'Conferma revoca');assert.equal(writes.length,0);
 await f.modal().fn();assert.equal(writes.length,1);assert.deepEqual(f.calls,[{op:'studio.delegation.revoke',input:{receipt:handle(w),confirm:true}}]);
 await assert.rejects(f.modal().fn());assert.equal(writes.length,1);
});
test('lost grant, stale modal, other assignment, manual-only and consumed attempts make no request',async t=>{
 const go=windowRevocation(normal),f=fixture(t,go),w=await go(read());f.draw(w.output.studio);f.button().dispatch('click');const old=f.modal();
 f.draw(view(scope,{revision:5,delegation_armed:false}));assert.equal(f.button(),undefined);await assert.rejects(old.fn());
 f.draw(w.output.studio);f.button().dispatch('click');const renewed=f.modal();f.draw(view({project_id,session_id:'s2'},{delegation_armed:false}));await assert.rejects(renewed.fn());
 for(const extra of [{window_revoke_receipt:undefined},{window_revoke_receipt:handle(w),delegation_attempted:true},{window_revoke_receipt:handle(w),chosen:'one',state:'selected'}]){f.draw(view(scope,extra));assert.equal(f.button(),undefined);}
 assert.equal(f.calls.length,0);
});

// Use the shell's real response boundary and navigation token, without a DOM or native claim.
test('wrong ACK or unexpected payload never acknowledges revocation in the shell',async()=>{
 const v=revoke('K'.repeat(32));const source=section(app,'async function post(','const imageRead=');
 for(const field of [{id:'other'},{v:2},{ok:false},{error:{}},{output:{}},{output:{revoked:false}},{output:{revoked:true,project_id:'B'}}]){
  const r={...ok(v,{revoked:true}),...field};const ctx={fetch:async()=>({ok:true,status:200,json:async()=>r})};
  const post=vm.runInNewContext(source+'\npost',ctx);await assert.rejects(post('/rpc',v),/Revoca non confermata/);
 }
 const post=vm.runInNewContext(source+'\npost',{fetch:async()=>({ok:true,status:200,json:async()=>ok(v,{revoked:true})})});
 assert.equal((await post('/rpc',v)).output.revoked,true);
});
test('a delayed confirmed revoke cannot navigate back, overwrite a draft or refresh a newly selected assignment',async()=>{
 const gate=defer(),readings=[];const ctx={busy:false,epoch:0,gallery:{clearLibraryCriterion(){}},syncButtons(){},
  workspaceNavigation:Symbol(),p:'A',s:'one',refresh:()=>readings.push([ctx.p,ctx.s]),rpc:async()=>gate.promise};
 const mutate=vm.runInNewContext(section(app,'async function mutate(','async function action(')+'\nmutate',ctx);
 const outstanding=mutate('studio.delegation.revoke',{receipt:'K'.repeat(32),confirm:true});ctx.p='B';ctx.s='two';ctx.workspaceNavigation=Symbol();
 gate.yes({revoked:true});assert.equal((await outstanding).revoked,true);assert.deepEqual([ctx.p,ctx.s],['B','two']);assert.deepEqual(readings,[]);assert.equal(ctx.busy,false);
});

test('lost HTTP response or unreadable JSON after revocation gives the same uncertain-outcome instruction without retry',async()=>{
 const source=section(app,'async function post(','const imageRead=');
 for(const lost of [true,false]){
  let calls=0;const fetch=async()=>{calls++;if(lost)throw Error('offline');return {ok:true,status:200,json(){throw Error('incomplete')}};};
  const post=vm.runInNewContext(source+'\npost',{fetch});await assert.rejects(post('/rpc',revoke('T'.repeat(32))),/Revoca non confermata.*Aggiorna.*senza ripetere/);assert.equal(calls,1);
  await assert.rejects(post('/rpc',read()),lost?/offline/:/Il servizio locale non ha risposto correttamente/);assert.equal(calls,2);
 }
});
