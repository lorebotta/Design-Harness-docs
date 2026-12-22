import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {startBridge} from '../server.mjs';
import {createGallery} from '../public/gallery.js';

const b64=x=>Buffer.from(x).toString('base64');
const p='fixture-project',a='session-a',b='session-b',tick=()=>new Promise(r=>setImmediate(r));
const shot={width:400,height:300,sha256:'a'.repeat(64)};
const boards=[{id:'one',title:'Storia breve',study_id:'s1',frames:{desktop:shot},notes:[]},
 {id:'two',title:'Doppia colonna',study_id:'s2',frames:{desktop:shot},notes:[]}];
const local=(project_id=p,session_id=a,changes={})=>({project_id,session_id,revision:7,round:2,view:'gallery',state:'gallery',
 chosen:null,active_version:null,versions:[],explorations:[],boards,studies:[],library_revision:0,delegation_armed:false,delegation_attempted:false,...changes});
const choice={id:'one',html:b64('<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head><body><main><h1>Storia breve</h1><script type="application/json">{"fixture":true}</script></main></body></html>'),
 styles:b64('h1 {color:seagreen}')};
const other={id:'two',html:b64('<!doctype html><html><head><title>Seconda</title></head><body><main><h1>Doppia colonna</h1></main></body></html>')};
const ok=(v,output)=>({v:1,id:v.id,ok:true,output}),no=(v,code)=>({v:1,id:v.id,ok:false,error:{code}});
function gate(t){
 let release;
 const wait=new Promise(resolve=>{release=resolve;});
 t.after(release);
 return {release,wait};
}
async function shell(t,extra){
 let rev=7;
 const seen=[];
 const bridge=await startBridge({invoke:async v=>{
  seen.push(v);const override=await extra?.(v);
  if(override)return override;
  if(v.op==='workspace.get'){
   const {project_id,session_id}=v.input;
   return ok(v,{...v.input,studio:local(project_id,session_id,{revision:rev})});
  }
  if(v.op==='preview.get')return ok(v,{html:'<main>Originale della fixture</main>'});
  if(v.op==='evidence.purge')return ok(v,{run_id:v.input.run_id,status:'finished'});
  return no(v,'FIXTURE_OP_NOT_ALLOWED');
 }});
 t.after(()=>bridge.close());
 const post=(path,input,cookie=null)=>fetch(bridge.origin+path,{method:'POST',
  headers:{Origin:bridge.origin,'Content-Type':'application/json',...cookie&&{Cookie:cookie}},body:JSON.stringify(input)});
 const boot=await post('/session',{ticket:new URL(bridge.url).hash.slice(1)});
 assert.equal(boot.status,200);await boot.json();
 const cookie=boot.headers.get('set-cookie').split(';')[0];
 let n=0;
 const rpc=async(op,input,id='request-'+(++n))=>{
  const r=await post('/rpc',{v:1,id,op,input},cookie);
  return {status:r.status,...await r.json()};
 };
 const workspace=(s=a,id)=>rpc('workspace.get',{project_id:p,session_id:s},id);
 const compare=(receipt,drafts=[choice,other])=>rpc('studio.local_drafts',{action:'compare',receipt,drafts});
 const erase=(receipt,pair)=>rpc('studio.local_drafts',{action:'close',receipt,pair});
 const get=path=>fetch(bridge.origin+path);
 return {workspace,compare,erase,get,rpc,seen,origin:bridge.origin,next:()=>rev++};
}
const receipt=r=>r.output?.studio?.local_draft_pair_receipt;

test('two uploaded static fixtures use separate, passive mount URLs and never reach the engine',async t=>{
 const f=await shell(t);
 const hold=receipt(await f.workspace());assert.match(hold,/^[\w-]{24}$/);
 const result=await f.compare(hold);
 assert.equal(result.status,200);assert.equal(result.output.frames.length,2);
 const [one,two]=result.output.frames;
 assert.equal(one.id,'one');assert.equal(two.id,'two');assert.notEqual(one.url,two.url);
 const page=await f.get(one.url);
 assert.match(page.headers.get('content-security-policy'),/^sandbox;.*script-src 'none'.*connect-src 'none'.*form-action 'none'/);
 assert.equal(page.headers.get('cache-control'),'no-store');assert.equal(page.headers.get('set-cookie'),null);
 const body=await page.text();assert.match(body,/Storia breve/);assert.doesNotMatch(body,/Doppia colonna|<script/);assert.equal(one.limited,true);
 assert.ok(page.headers.get('content-security-policy').includes(f.origin+one.url.replace('index.html','')));
 assert.ok(!page.headers.get('content-security-policy').includes(f.origin+two.url.replace('index.html','')));
 const css=await f.get(one.url.replace('index.html','styles.css'));assert.equal(css.status,200);assert.equal(await css.text(),'h1 {color:seagreen}');
 assert.equal((await f.get(two.url.replace('index.html','styles.css'))).status,404);
 assert.deepEqual(f.seen.map(v=>v.op),['workspace.get']);
 assert.equal((await f.erase(hold,result.output.pair)).output.closed,true);
 assert.equal((await f.get(one.url)).status,404);assert.equal((await f.get(two.url)).status,404);
});

test('outdated own receipt, mismatched files and scoped state are rejected without reading or writing the engine',async t=>{
 const f=await shell(t);
 const old=receipt(await f.workspace());
 for(const shapes of [[choice,{...other,id:'elsewhere'}],[choice,{...choice,id:other.id}],
   [choice,{...other,styles:'not base64'}],[choice,{...other,filename:'irrelevant'}],
   [choice,{...other,html:Buffer.from([255,254,5]).toString('base64')}],
   [choice,{...other,html:b64('<html><body>'+('x'.repeat(65*1024))+'</body></html>')}]]){
  const r=await f.compare(old,shapes);assert.equal(r.ok,false);
 }
 let mounted=(await f.compare(old)).output;
 f.next();
 assert.notEqual(receipt(await f.workspace()),old);
 for(const frame of mounted.frames)assert.equal((await f.get(frame.url)).status,404);
 assert.equal((await f.compare(old)).error?.code,'LOCAL_DRAFT_SCOPE');
 const still=receipt(await f.workspace());
 mounted=(await f.compare(still)).output;
 assert.notEqual(receipt(await f.workspace(b)),still);
 for(const frame of mounted.frames)assert.equal((await f.get(frame.url)).status,404);
 assert.notEqual(receipt(await f.workspace(a)),still);
 assert.equal((await f.compare(still)).error?.code,'LOCAL_DRAFT_SCOPE');
 assert.ok(f.seen.every(v=>v.op==='workspace.get'));
});

test('a late workspace from the prior view cannot mint authority or remove the new pair',async t=>{
 const entered=gate(t),end=gate(t);
 const f=await shell(t,async v=>{if(v.id==='late'){entered.release();await end.wait;}});
 const original=receipt(await f.workspace(a));
 const pending=f.workspace(a,'late');await entered.wait;
 const fresh=receipt(await f.workspace(b));const right=(await f.compare(fresh)).output;
 end.release();
 assert.equal(receipt(await pending),undefined);
 assert.equal((await f.compare(original)).error?.code,'LOCAL_DRAFT_SCOPE');
 const next=(await f.compare(fresh)).output;
 assert.equal((await f.erase(fresh,right.pair)).output.closed,true,'late close from the former pair is harmless');
 assert.equal((await f.get(next.frames[0].url)).status,200);
});

test('Evidence purge fences both scoped foreign static files; backend still owns cleanup and reads',async t=>{
 const entered=gate(t),end=gate(t);
 const f=await shell(t,async v=>{if(v.op==='evidence.purge'){entered.release();await end.wait;return ok(v,{run_id:'fixture-run',status:'finished'});}});
 const token=receipt(await f.workspace(a));
 const pair=(await f.compare(token)).output;
 const outside=await f.rpc('preview.get',{project_id:p,session_id:b,candidate_id:'live'});
 const pending=f.rpc('evidence.purge',{project_id:p,session_id:a,run_id:'fixture-run',confirm:true});
 await entered.wait;
 for(const frame of pair.frames)assert.equal((await f.get(frame.url)).status,409);
 assert.equal((await f.compare(token)).error?.code,'LOCAL_DRAFT_SCOPE');
 assert.equal((await f.get(outside.output.url)).status,200);
 end.release();assert.equal((await pending).output.status,'finished');
 for(const frame of pair.frames)assert.equal((await f.get(frame.url)).status,404);
 assert.equal((await f.compare(token)).error?.code,'LOCAL_DRAFT_SCOPE');
 assert.equal((await f.get(outside.output.url)).status,200);
});

const scaffold=readFileSync(new URL('./studio-direction-record.test.mjs',import.meta.url),'utf8');
const Element=vm.runInThisContext(scaffold.slice(scaffold.indexOf('class Element'),scaffold.indexOf('const tick'))+'\nElement');
function gallery(t,run){
 const prior=globalThis.document; t.after(()=>{globalThis.document=prior;});
 const body=new Element('body'),root=new Element('main');body.append(root);
 const el=(...args)=>new Element(...args);
 const btn=(label,fn,cls)=>{const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b;};
 globalThis.document={activeElement:null,createTextNode:s=>s,createDocumentFragment:()=>el('fragment'),createElement:n=>el(n)};
 let showing;
 const deny=()=>assert.fail('unrequested gallery action');
 const g=createGallery(root,{el,btn,show:deny,field:deny,action:deny,sessionDialog:deny,siteDialog:deny,toast:deny,draftPair:run});
 const paint=doc=>{
  showing=doc;
  g.render(JSON.stringify([doc.project_id,doc.session_id]),doc,({action,id,frame})=>{
   assert.equal(action,'picture');
   const f=showing.boards.find(b=>b.id===id).frames[frame];
   return Promise.resolve({sha256:f.sha256,png:f.width+'x'+f.height});
  },deny,deny,()=>showing===doc);
 };
 const button=n=>root.querySelectorAll('button').find(x=>x.textContent===n);
 const panel=()=>root.querySelector('.local-draft-pair');
 const compare=()=>button('Confronta').dispatch('click');
 const load=(defer=null)=>{
  const choices=panel().querySelectorAll('input');
  choices[0].files=[{size:choice.html.length,name:'non mettere in richiesta',arrayBuffer:async()=>{
   if(defer)await defer;
   const source=new Uint8Array(choice.html.length);source.fill(65);return source.buffer;
  }}];
  choices[2].files=[{size:5,arrayBuffer:async()=>new Uint8Array([1,2,3,4,5]).buffer}];
  choices[0].dispatch('change');
  return choices;
 };
 return {root,paint,button,panel,compare,load,leaving:()=>g.clearLocalDrafts()};
}
const recent=()=>local(p,a,{local_draft_pair_receipt:'T'.repeat(24)});
const bridgePreview=input=>({pair:'P'.repeat(24),frames:input.drafts.map(({id},i)=>({
 id,url:'/preview/'+String(i).repeat(32)+'/index.html',limited:false}))});

test('ordinary gallery comparison keeps file payloads local, shows two inert iframes only on click, and removes on change',async t=>{
 const calls=[],f=gallery(t,async input=>{calls.push(input);return input.action==='compare'?bridgePreview(input):{closed:true};});
 f.paint(recent());assert.equal(f.panel(),null);
 f.compare();assert.ok(f.panel());assert.equal(calls.length,0);
 f.load();const open=f.button('Apri le due anteprime');assert.ok(open&&!open.disabled);
 await open.dispatch('click');
 assert.deepEqual(calls.map(x=>x.action),['compare']);
 assert.ok(calls[0].drafts.every(d=>Object.keys(d).sort().join(',')==='html,id'));
 const frames=f.panel().querySelectorAll('iframe');assert.equal(frames.length,2);
 for(const row of frames){assert.equal(row.getAttribute('sandbox'),'');assert.equal(row.inert,true);assert.equal(row.tabIndex,-1);assert.equal(row.srcdoc,undefined);}
 f.leaving();assert.equal(f.root.querySelectorAll('iframe').length,0,'old frames close before awaiting workspace');
 assert.equal(f.panel().hidden,true);
 f.paint(local(p,a,{revision:8,local_draft_pair_receipt:'U'.repeat(24)}));await tick();
 assert.equal(f.root.querySelectorAll('iframe').length,0);
 assert.deepEqual(calls.map(x=>x.action),['compare','close']);
});

test('changing assignment during File reads sends no comparison; a late bridge reply after leave cannot show stale frames',async t=>{
 let request=null;
 const slow=gate(t),arrived=gate(t),opened=gate(t);
 const calls=[],f=gallery(t,async input=>{
  calls.push(input);
  if(input.action==='compare'){request=input;arrived.release();await opened.wait;return bridgePreview(input);}
  return {closed:true};
 });
 f.paint(recent());f.compare();f.load(slow.wait);
 const pending=f.button('Apri le due anteprime').dispatch('click');
 f.paint(local(p,b));slow.release();await pending;
 assert.equal(calls.length,0);assert.equal(f.root.querySelectorAll('iframe').length,0);
 f.paint(recent());f.compare();f.load();
 const sent=f.button('Apri le due anteprime').dispatch('click');await arrived.wait;
 f.paint(local(p,b));opened.release();await sent;await tick();
 assert.equal(request.action,'compare');
 assert.equal(f.root.querySelectorAll('iframe').length,0);
 assert.deepEqual(calls.map(d=>d.action),['compare','close']);
});

test('a same-series read during a mutation cannot create a usable old-revision pair, even if its reply arrives later',async t=>{
 const started=gate(t),mutateDone=gate(t),readStarted=gate(t),readDone=gate(t);
 let f;
 f=await shell(t,async v=>{
  if(v.op==='studio'&&v.input.command.action==='favorite'){
   started.release();await mutateDone.wait;f.next();return ok(v,{revision:8});
  }
  if(v.id==='delayed-workspace'){
   readStarted.release();await readDone.wait;
   return ok(v,{...v.input,studio:local(p,a,{revision:7})});
  }
 });
 const previous=receipt(await f.workspace());
 const previousMounts=(await f.compare(previous)).output.frames;
 const mutating=f.rpc('studio',{project_id:p,session_id:a,command:{action:'favorite',id:'one',value:true,revision:7}});
 await started.wait;
 const during=receipt(await f.workspace());
 const late=f.workspace(a,'delayed-workspace');await readStarted.wait;
 mutateDone.release();assert.equal((await mutating).output.revision,8);
 readDone.release();const lateReceipt=receipt(await late);
 assert.equal(during,undefined,'an ordinary workspace read during a mutation must not project r7 authority');
 assert.equal(lateReceipt,undefined,'an old snapshot started during mutation cannot mint after it settles');
 assert.equal((await f.compare(previous)).error?.code,'LOCAL_DRAFT_SCOPE');
 for(const item of previousMounts)assert.equal((await f.get(item.url)).status,404);
 const fresh=receipt(await f.workspace());assert.match(fresh,/^[\w-]{24}$/);
 assert.equal((await f.compare(fresh)).status,200);
});

test('overlapping mutations block only their own scope until both settle and never infer their outcome',async t=>{
 const i1=gate(t),i2=gate(t),g1=gate(t),g2=gate(t),firstReading=gate(t),replyFirst=gate(t);
 const f=await shell(t,async v=>{
  if(v.id==='before-mutation'){
   firstReading.release();await replyFirst.wait;return ok(v,{...v.input,studio:local(p,a,{revision:7})});
  }
  if(v.op!=='studio')return;
  if(v.input.command.action==='favorite'){
   i1.release();await g1.wait;return ok(v,{revision:8});
  }
  i2.release();await g2.wait;return no(v,'STALE_STUDIO');
 });
 const old=f.workspace(a,'before-mutation');await firstReading.wait;
 const one=f.rpc('studio',{project_id:p,session_id:a,command:{action:'favorite',id:'one',value:true,revision:7}});
 const two=f.rpc('studio',{project_id:p,session_id:a,command:{action:'note',id:'one',frame:'desktop',text:'Fittizio',revision:7}});
 await Promise.all([i1.wait,i2.wait]);
 g1.release();assert.equal((await one).output.revision,8);
 assert.equal(receipt(await f.workspace(a)),undefined,'first finishing mutation cannot clear the second gate');
 replyFirst.release();assert.equal(receipt(await old),undefined);
 const independent=receipt(await f.workspace(b));
 const separate=(await f.compare(independent)).output;
 g2.release();assert.equal((await two).error.code,'STALE_STUDIO');
 assert.equal((await f.get(separate.frames[0].url)).status,200);
 const newPair=receipt(await f.workspace(a));assert.match(newPair,/^[\w-]{24}$/);
 assert.equal((await f.compare(newPair)).status,200);
});
