import test from 'node:test';
import assert from 'node:assert/strict';
import * as library from '../public/library.js';

// Only a local list-of-records fixture. No image, clipboard, provider, or browser.
const sha='7'.repeat(64),report='8'.repeat(64);
const web=()=>({client:'sample-project',id:'logo',role:'asset',sha256:sha,permissions:{local:true,index:true,vision:true,external:false},
 material:{kind:'logo',report_sha256:report,codex_vision:true,website:true,modify:false,distribute:false}});
const deferred=()=>{let resolve,reject;const promise=new Promise((res,rej)=>{resolve=res;reject=rej;});return {promise,resolve,reject};};
function fixture(read){
 let open=true,key='sample-project/session-a',epoch=1;
 const label={textContent:''},before=web(),ops=[];
 async function list(command,stillOpen){
  assert.deepEqual(command,{action:'list'});ops.push(command.action);
  return library.readLibraryForDetail(read,'sample-project/session-a',()=>key,()=>epoch,stillOpen);
 }
 return {before,label,ops,check:()=>library.refreshWebVision(before,label,list,()=>open),
  close:()=>{open=false;},switchTo:k=>{key=k;epoch++;}};
}
test('checks current local declaration, not stale positive state; never treats declaration as job consent',async()=>{
 for(const permitted of [false,true]){
  const record=web();if(!permitted)delete record.material.codex_vision; // store representation after withdrawal
  const f=fixture(async()=>({sources:[record]}));const pending=f.check();
  assert.match(f.label.textContent,/Verifica/);assert.doesNotMatch(f.label.textContent,/Diritti dichiarati/);
  await pending;assert.deepEqual(f.ops,['list']);
  assert.match(f.label.textContent,permitted?/serve il consenso per ogni incarico/:/non consentito/);
  assert.equal(f.before.material.codex_vision,true);
 }
});
test('inconclusive is neither permission nor a verified revocation, with no fallback to cached state',async()=>{
 for(const mutate of [s=>{s.client='another-project'},s=>{s.role='inspiration'},s=>{s.id='another-logo'},
  s=>{s.sha256='9'.repeat(64)},s=>{s.permissions.local=false},s=>{s.material.report_sha256='0'.repeat(64)},
  s=>{s.material.codex_vision=null}]){
   const fresh=web();mutate(fresh);
   const f=fixture(async()=>({sources:[fresh]}));await f.check();
   assert.match(f.label.textContent,/Non verificabile/);assert.doesNotMatch(f.label.textContent,/Diritti dichiarati|non consentito/);
 }
 const f=fixture(async()=>{throw Error('private details not for UI')});await f.check();
 assert.match(f.label.textContent,/Non verificabile/);assert.doesNotMatch(f.label.textContent,/private details/);
});
test('late success or error after switch, including switch away and back, never changes old or new scope',async()=>{
 for(const fail of [false,true])for(const change of ['switch','roundtrip','close']){
  const d=deferred(),f=fixture(()=>d.promise);const p=f.check();const old=f.label.textContent;
  if(change==='close')f.close();
  else{f.switchTo('another-project/session-b');if(change==='roundtrip')f.switchTo('sample-project/session-a');}
  if(fail)d.reject(Error('old project detail'));else d.resolve({sources:[web()]});
  await p;assert.equal(f.label.textContent,old);assert.deepEqual(f.ops,['list']);
 }
 const d=deferred(),old=fixture(()=>d.promise),p=old.check();old.close();
 const now=fixture(async()=>({sources:[]}));await now.check();const seen=now.label.textContent;
 d.resolve({sources:[web()]});await p;assert.equal(now.label.textContent,seen);
});
test('local-only or editorial records do not trigger this permission read; no work for stale scopes',async()=>{
 for(const s of [{id:'published-screen'},{id:'study',permissions:{local:true}},{...web(),material:{kind:'photo'}}]){
  const label={textContent:'unchanged'};
  await library.refreshWebVision(s,label,()=>assert.fail('unexpected read'),()=>true);assert.equal(label.textContent,'unchanged');
 }
 assert.equal(await library.readLibraryForDetail(()=>assert.fail('stale scope'),'sample',()=>'other',()=>1,()=>true),null);
});

test('opening the actual project details after a separate withdrawal never displays the old grant',async t=>{
 class E {
  constructor(tag,cls='',str=''){Object.assign(this,{tag,cls,textContent:str,children:[],parent:null,open:false,hidden:false,attrs:{}});}
  append(...xs){for(const x of xs){if(x instanceof E)x.parent=this;this.children.push(x);}}
  prepend(...xs){for(const x of xs){if(x instanceof E)x.parent=this;}this.children.unshift(...xs);}
  replaceChildren(...xs){this.children=[];this.append(...xs);}
  cloneNode(){return new E(this.tag);}
  get firstChild(){return this.children[0];}
  get isConnected(){return this.tag==='body'||!!this.parent?.isConnected;}
  *tree(){yield this;for(const x of this.children)if(x instanceof E)yield* x.tree();}
  querySelector(q){return [...this.tree()].find(x=>x.tag===q);}
  addEventListener(){} removeAttribute(k){delete this.attrs[k];} setAttribute(k,v){this.attrs[k]=v;}
  reset(){} focus(){} showModal(){this.open=true;} async decode(){}
 }
 const dom=globalThis.document,obs=globalThis.IntersectionObserver; t.after(()=>{globalThis.document=dom;globalThis.IntersectionObserver=obs;});
 const root=new E('body'),head=new E('head'),nav=new E('button');root.append(head,nav);
 const tick=()=>new Promise(r=>setImmediate(r));
 globalThis.document={head,getElementById:()=>null,querySelector:()=>nav,createElement:n=>new E(n),createElementNS:(_,n)=>new E(n)};
 globalThis.IntersectionObserver=class{constructor(cb){this.cb=cb;}observe(target){setImmediate(()=>this.cb([{target,isIntersecting:true}]))}disconnect(){}unobserve(){}};
 const state=web();Object.assign(state,{title:'Logo di collaudo',criterion:'logo',limits:'Logo per intero'});
 const seen=[];
 const read=async q=>{seen.push(q.action);if(q.action==='list')return {sources:[structuredClone(state)]};
  assert.equal(q.action,'picture');return {sha256:sha,png:'fixture'};};
 const el=(...args)=>new E(...args),control=(label,fn,cls)=>Object.assign(el('button',cls,label),{click:fn});
 const field=(_label,_name,type)=>{const a=el('label');a.append(el(type==='select'?'select':'input'));return a;};
 library.browseLibrary(root,read,null,()=>{}, {el,field,control});await tick();await tick();
 delete state.material.codex_vision;
 const trigger=[...root.tree()].find(x=>x.cls==='library-image');assert.ok(trigger&&!trigger.disabled);trigger.click();await tick();
 const details=[...root.tree()].find(x=>x.tag==='dialog');assert.ok(details?.open);
 const output=[...details.tree()].map(n=>n.textContent).join(' ');
 assert.doesNotMatch(output,/Diritti dichiarati/);assert.match(output,/Invio nei nuovi incarichi non consentito/);
 assert.deepEqual(seen,['list','picture','list']);
});

function assertUnknown(f){
 assert.match(f.label.textContent,/Non verificabile/);
 assert.doesNotMatch(f.label.textContent,/Diritti dichiarati|non consentito|revocato/);
}
test('checks a valid, non-empty name even when BOTH list snapshots agree on a missing or invalid ID',async()=>{
 for(const id of [undefined,'',' ','logo con spazi',22,'x'.repeat(129)]){
  const fresh=web();if(id===undefined)delete fresh.id;else fresh.id=id;
  delete fresh.material.codex_vision;
  const f=fixture(async()=>({sources:[fresh]}));
  if(id===undefined)delete f.before.id;else f.before.id=id;
  await f.check();assertUnknown(f);
 }
});
const photo=()=>({...web(),id:'photo',sha256:'2'.repeat(64),material:{...web().material,kind:'photo',modify:true}});
function crop(parent){
 return {...parent,id:'crop',sha256:'3'.repeat(64),derivation:{parent_id:parent.id,parent_sha256:parent.sha256}};
}
test('requires the same eligible parent for a derivative and rejects re-linking to another valid parent',async()=>{
 const p=photo(),good=crop(p),other={...photo(),id:'other-photo',sha256:'4'.repeat(64)};
 const rowsOf=g=>[p,other,g];
 for(const [newRow,list] of [
  [{...good,derivation:{parent_id:other.id,parent_sha256:other.sha256}},rowsOf],
  [{...good,derivation:{...good.derivation,parent_sha256:other.sha256}},rowsOf],
  [{...good,derivation:undefined},rowsOf],
  [good,g=>[g]],
  [good,g=>[{...p,derivation:{parent_id:other.id,parent_sha256:other.sha256}},g]],
  [good,g=>[{...p,permissions:{...p.permissions,local:false}},g]],
  [good,g=>[{...p,material:{...p.material,codex_vision:false}},g]],
  [good,g=>[p,{...p,sha256:other.sha256},g]],
  [good,g=>[p,{...g,sha256:other.sha256},g]]
 ]){
  const f=fixture(async()=>({sources:list(newRow)}));Object.assign(f.before,good);
  await f.check();assertUnknown(f);
 }
});
test('a proven standalone or anchored crop retains the actual declaration, including withdrawal',async()=>{
 for(const permit of [true,false]){
  const original=photo(),derived=crop(original);
  const rows=[original,derived].map(s=>{const c=structuredClone(s);if(!permit)delete c.material.codex_vision;return c;});
  for(const s of [original,derived]){
   const f=fixture(async()=>({sources:rows}));Object.assign(f.before,s);
   await f.check();
   assert.match(f.label.textContent,permit?/serve il consenso per ogni incarico/:/non consentito/);
  }
 }
});
