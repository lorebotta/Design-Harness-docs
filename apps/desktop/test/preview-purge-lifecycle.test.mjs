import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startBridge} from '../server.mjs';

// Real loopback transport over ordinary desktop operations; only engine replies
// are controlled. Nothing touches a project, vault, provider or external host.
const A={project_id:'project-A',session_id:'session-A'};
const sameProject={...A,session_id:'session-B'};
const sameSession={...A,project_id:'project-B'};
const ok=(v,output)=>({v:1,id:v.id,ok:true,output});
const no=(v,code)=>({v:1,id:v.id,ok:false,error:{code}});
const done=v=>ok(v,{run_id:v.input.run_id,status:'finished'});
const css='h1 {color:seagreen}';
const preview=v=>ok(v,{html:'<link rel="stylesheet" href="style.css"><h1>Anteprima locale di prova</h1>',
 assets:{'style.css':{media:'text/css',b64:Buffer.from(css).toString('base64')}}});
function gate(t){
 let release;
 const wait=new Promise(resolve=>{release=resolve;});
 t.after(release);
 return {wait,release};
}
async function fixture(t,invoke){
 const bridge=await startBridge({invoke});t.after(async()=>bridge.close());
 const post=(path,input,cookie=null,signal)=>fetch(bridge.origin+path,{method:'POST',signal,
  headers:{Origin:bridge.origin,'Content-Type':'application/json',...cookie&&{Cookie:cookie}},body:JSON.stringify(input)});
 const boot=await post('/session',{ticket:new URL(bridge.url).hash.slice(1)});
 assert.equal(boot.status,200);await boot.json();
 const cookie=boot.headers.get('set-cookie').split(';')[0];
 const rpc=async(op,id,input,signal)=>{
  const r=await post('/rpc',{v:1,id,op,input},cookie,signal);
  return {status:r.status,...await r.json()};
 };
 const ask=(scope,id)=>rpc('preview.get',id,{...scope,candidate_id:id});
 const purge=(scope,id,confirm=true,signal)=>rpc('evidence.purge',id,{...scope,run_id:id,confirm},signal);
 const get=async path=>{
  const r=await fetch(bridge.origin+path);
  return {status:r.status,text:await r.text()};
 };
 const current=async(scope,id)=>{
  const p=await ask(scope,id);
  assert.equal(p.status,200);
  assert.match(p.output.url,/^\/preview\//);
  return p.output.url;
 };
 return {ask,purge,get,current};
}

test('confirmed purge expires a late preview and touches neither adjacent session nor adjacent project',async t=>{
 const previewEntered=gate(t),purgeEntered=gate(t),releasePreview=gate(t),releasePurge=gate(t);
 let purged=false;
 const f=await fixture(t,async v=>{
  if(v.op==='evidence.purge'){purgeEntered.release();await releasePurge.wait;purged=true;return done(v);}
  if(v.id==='late'){previewEntered.release();await releasePreview.wait;return preview(v);}
  if(v.id==='early'&&purged)return no(v,'UNKNOWN_CANDIDATE');
  return preview(v);
 });
 const url=await f.current(A,'early'),sib=await f.current(sameProject,'sib'),other=await f.current(sameSession,'other');
 const late=f.ask(A,'late');await previewEntered.wait;
 const purge=f.purge(A,'run-A');await purgeEntered.wait;
 const whilePending=await f.ask(A,'pending');const oldWhilePending=await f.get(url);
 releasePurge.release();assert.equal((await purge).output.status,'finished');
 releasePreview.release();const closed=await late;
 assert.equal(closed.status,409);assert.equal(closed.error.code,'PREVIEW_EXPIRED');assert.equal(closed.output,undefined);
 assert.equal(whilePending.error.code,'PREVIEW_PURGE_PENDING');assert.equal(oldWhilePending.status,409);
 assert.equal((await f.get(url)).status,404);
 for(const u of [sib,other]){
  assert.equal((await f.get(u)).status,200);
  assert.deepEqual(await f.get(u.replace('index.html','style.css')),{status:200,text:css});
 }
 assert.equal((await f.ask(A,'early')).error.code,'UNKNOWN_CANDIDATE','fresh requests still defer to engine eligibility');
 assert.equal((await f.get(await f.current(A,'fresh'))).status,200,'new authorized candidate not fenced forever');
});

test('same-scope delayed read can complete after a proven pre-write refusal; unconfirmed purge does not fence',async t=>{
 const entered=gate(t),end=gate(t);
 const f=await fixture(t,async v=>{
  if(v.op==='evidence.purge')return no(v,v.input.confirm?'RUN_SCOPE':'CONFIRM_REQUIRED');
  if(v.id==='before'){entered.release();await end.wait;}
  return preview(v);
 });
 const old=await f.current(A,'old'), p=f.ask(A,'before');await entered.wait;
 assert.equal((await f.purge(A,'unconfirmed',false)).error.code,'CONFIRM_REQUIRED');
 assert.equal((await f.get(old)).status,200);
 assert.equal((await f.purge(A,'different-run')).error.code,'RUN_SCOPE');
 end.release();
 assert.equal((await f.get(old)).status,200);
 assert.equal((await f.get((await p).output.url)).status,200);
});

test('potentially committed, interrupted or uncorrelated cleanup expires old mounts without changing the engine reply',async t=>{
 for(const outcome of ['after-detach-error','transport','wrong-id','mixed-refusal']){
  const entered=gate(t),end=gate(t);
  const f=await fixture(t,async v=>{
   if(v.op==='evidence.purge'){
    if(outcome==='after-detach-error')return no(v,'PURGE_PATH_CHANGED');
    if(outcome==='transport')throw Object.assign(Error('Sintetico: risposta interrotta'),{code:'ENGINE_TIMEOUT'});
    if(outcome==='wrong-id')return {...done(v),id:'unrelated'};
    return {...no(v,'RUN_SCOPE'),output:{}};
   }
   if(v.id==='delayed'){entered.release();await end.wait;}
   return preview(v);
  });
  const old=await f.current(A,'old'), other=await f.current(sameProject,'bravo'), pending=f.ask(A,'delayed');await entered.wait;
  const r=await f.purge(A,'run-A');end.release();
  if(outcome==='transport')assert.equal(r.error.code,'ENGINE_TIMEOUT');
  if(outcome==='after-detach-error')assert.equal(r.error.code,'PURGE_PATH_CHANGED');
  if(outcome==='wrong-id')assert.equal(r.id,'unrelated');
  if(outcome==='mixed-refusal')assert.equal(r.error.code,'RUN_SCOPE');
  assert.equal((await pending).error?.code,'PREVIEW_EXPIRED');
  assert.equal((await f.get(old)).status,404);
  assert.equal((await f.get(other)).status,200);
  assert.equal((await f.get(await f.current(A,'fresh'))).status,200);
 }
});

test('one finished purge cannot clear the pending fence of another in the same scope',async t=>{
 const enteredOne=gate(t),enteredTwo=gate(t),stopOne=gate(t),stopTwo=gate(t);
 const f=await fixture(t,async v=>{
  if(v.op==='preview.get')return preview(v);
  if(v.id==='one'){enteredOne.release();await stopOne.wait;return done(v);}
  enteredTwo.release();await stopTwo.wait;return no(v,'PROJECT_BUSY');
 });
 const p1=f.purge(A,'one'),p2=f.purge(A,'two');
 await Promise.all([enteredOne.wait,enteredTwo.wait]);stopOne.release();assert.equal((await p1).ok,true);
 const interleaved=await f.ask(A,'too-early');
 assert.equal((await f.get(await f.current(sameProject,'independent'))).status,200);
 stopTwo.release();assert.equal((await p2).error.code,'PROJECT_BUSY');
 assert.equal(interleaved.error?.code,'PREVIEW_PURGE_PENDING');
 assert.equal((await f.get(await f.current(A,'fresh'))).status,200);
});

test('disconnecting the requesting pane does not end a still running purge fence',async t=>{
 const entered=gate(t),finish=gate(t),replied=gate(t);
 const f=await fixture(t,async v=>{
  if(v.op==='preview.get')return preview(v);
  entered.release();await finish.wait;replied.release();return done(v);
 });
 const old=await f.current(A,'old'),ac=new AbortController();
 const purge=f.purge(A,'closing',true,ac.signal);
 await entered.wait;ac.abort();await assert.rejects(purge,{name:'AbortError'});
 const extra=await f.ask(A,'blocked');
 finish.release();await replied.wait;
 assert.equal(extra.error?.code,'PREVIEW_PURGE_PENDING');
 assert.equal((await f.get(old)).status,404);
 assert.equal((await f.get(await f.current(A,'fresh'))).status,200);
});
