import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createClientMemory} from '../public/client-memory.js';

// Real dialog controller plus the actual app RPC response handler. Fake DOM,
// fetch and per-project rows; never start the bridge, Rust, browser or a provider.
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const postFrom=app.indexOf('async function post('),postTo=app.indexOf('const imageRead=',postFrom);
assert.ok(postFrom>=0&&postTo>postFrom);
const postScript=new vm.Script(app.slice(postFrom,postTo)+'\nglobalThis.post=post;');
class Element{
 constructor(tag){Object.assign(this,{tag,parent:null,children:[],handlers:{},attrs:{},hidden:false,disabled:false,open:false,textContent:'',value:''});}
 append(...items){for(const x of items){x.parent=this;this.children.push(x);}}
 replaceChildren(...items){for(const x of this.children)x.parent=null;this.children=[];this.append(...items);}
 all(){return [this,...this.children.flatMap(x=>x.all())];} contains(x){return this.all().includes(x);}
 get isConnected(){return document.body.contains(this);}
 get concealed(){return this.hidden||!!this.parent?.concealed;}
 getClientRects(){return !this.concealed&&this.isConnected?[{}]:[];}
 setAttribute(k,v){this.attrs[k]=v;} removeAttribute(k){delete this.attrs[k];}
 addEventListener(k,f){(this.handlers[k]??=[]).push(f);}
 emit(k){for(const f of this.handlers[k]??[])f({preventDefault(){}});}
 focus(){if(this.isConnected&&!this.concealed&&!this.disabled)document.activeElement=this;}
 click(){if(this.isConnected&&!this.concealed&&!this.disabled){this.focus();this.emit('click');}}
 showModal(){this.open=true;} close(){this.open=false;this.emit('close');}
 querySelectorAll(tag){return this.all().filter(n=>n!==this&&n.tag===tag);}
 setSelectionRange(start,end,direction){Object.assign(this,{selectionStart:start,selectionEnd:end,selectionDirection:direction});}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const message='Creazione non confermata.';
const check='Controlla l’elenco senza scartare';
const json=(payload,status=200)=>({ok:status<300,status,json:async()=>payload});
function fixture(t,respond){
 const prior=globalThis.document; t.after(()=>{globalThis.document=prior;});
 const body=new Element('body'),trigger=new Element('button');body.append(trigger);
 globalThis.document={body,activeElement:body,createElement:n=>new Element(n)};
 const calls=[],rows={A:[],B:[]};let index=0,seq=0,listOverride=null;
 const fetch=async (path,options)=>{
  assert.equal(path,'/rpc');assert.equal(options.credentials,'same-origin');
  const req=JSON.parse(options.body),{id,op,input}=req;assert.equal(op,'client_memory.manage');calls.push(req);
  const {project_id,command}=input;assert.ok(Object.hasOwn(rows,project_id));
  const ok=output=>json({v:1,id,ok:true,output}),no=(code,more={},status=200)=>json({v:1,id,ok:false,error:{code},...more},status);
  if(command.action==='list'){
   if(listOverride){const next=listOverride;listOverride=null;return next({ok,no});}
   return ok({profiles:rows[project_id].slice()});
  }
  assert.equal(command.action,'create');
  const commit=()=>{const receipt={id:(++seq).toString(16).padStart(32,'0'),revision:1,action:'created',preference_count:command.preferences.length};rows[project_id].push(receipt);return receipt;};
  const fn=respond?.[index++];return fn?fn({ok,no,commit,req}):ok({receipt:commit()});
 };
 const ctx=vm.createContext({fetch});postScript.runInContext(ctx);
 let req=0;
 const controller=createClientMemory({trigger,call:input=>ctx.post('/rpc',{v:1,id:String(++req),op:'client_memory.manage',input}).then(x=>x.output)});
 const switchTo=id=>{controller.setProject(id,id);trigger.disabled=false;};switchTo('A');
 const dlg=body.children[1],visible=()=>dlg.all().filter(x=>!x.concealed&&x.isConnected);
 const button=label=>visible().find(n=>n.tag==='button'&&n.textContent===label);
 const count=(act,p)=>calls.filter(x=>x.input.command.action===act&&(!p||x.input.project_id===p)).length;
 const contains=fragment=>visible().some(x=>x.textContent.includes(fragment));
 const edit=async(note='Nota fittizia')=>{trigger.click();await tick();button('Nuovo profilo').click();const input=visible().find(x=>x.tag==='textarea');input.value=note;input.focus();return input;};
 return {calls,rows,switchTo,dlg,button,contains,count,edit,verb:'Crea profilo',listOnce:fn=>{listOverride=fn;},escape:()=>dlg.emit('cancel')};
}

test('lost response after commit stops duplicate in the same editor without destroying the draft',async t=>{
 const f=fixture(t,[({commit})=>{commit();throw Error('response lost');}]);const input=await f.edit();const save=f.button(f.verb);
 save.click();await tick();assert.equal(f.rows.A.length,1);assert.equal(input.value,'Nota fittizia');assert.ok(f.contains(message));
 assert.ok(save.disabled);assert.equal(document.activeElement,f.button(check));save.click();save.emit('click');await tick();
 assert.equal(f.count('create'),1);assert.equal(f.rows.A.length,1);assert.equal(f.count('list'),1);
 f.button(check).click();await tick();assert.equal(f.count('list'),2);assert.equal(f.count('create'),1);
 assert.ok(f.contains('Profili salvati al momento della lettura.'));assert.ok(f.contains(f.rows.A[0].id));assert.equal(input.value,'Nota fittizia');assert.ok(save.disabled);
 assert.ok(f.contains('non conferma l’esito'));assert.ok(!f.contains('Profilo creato.'));
});

test('a genuinely attested rejection before write allows a new explicit gesture',async t=>{
 const f=fixture(t,[({no})=>no('PROJECT_BUSY')]);const input=await f.edit();const save=f.button(f.verb);
 save.click();await tick();assert.equal(f.rows.A.length,0);assert.ok(f.contains('Il progetto è occupato'));assert.equal(input.value,'Nota fittizia');assert.equal(save.disabled,false);assert.equal(f.button(check),undefined);
 save.click();await tick();assert.equal(f.rows.A.length,1);assert.equal(f.count('create'),2);assert.ok(f.contains('Profilo creato.'));
});

test('same code without an attested response and an unknown correlated error are uncertain',async t=>{
 for(const answer of [({no})=>no('PROJECT_BUSY',{id:'other'}),({no})=>no('PROJECT_BUSY',{},429),({no})=>no('PROJECT_BUSY',{output:{}}),({no})=>no('MEMORY_MANAGEMENT_UNAVAILABLE'),()=>({ok:true,status:200,json:async()=>{throw Error('invalid JSON');}})]){
  const f=fixture(t,[answer]);await f.edit();const s=f.button(f.verb);s.click();await tick();assert.ok(s.disabled);assert.ok(f.contains(message));assert.equal(f.count('create'),1);assert.equal(f.count('list'),1);
 }
});

test('wrong-id success or untrusted receipt cannot attest creation or reset the editor',async t=>{
 for(const answer of [({commit,req})=>json({v:1,id:req.id+'other',ok:true,output:{receipt:commit()}}),({ok,commit})=>ok({receipt:{...commit(),revision:2}}),({ok,commit})=>ok({receipt:{...commit(),preference_count:0}}),({ok,commit})=>{commit();return ok({});}]){
  const f=fixture(t,[answer]);const input=await f.edit();const s=f.button(f.verb);s.click();await tick();assert.ok(s.disabled);assert.equal(f.rows.A.length,1);assert.equal(input.value,'Nota fittizia');assert.ok(!f.contains('Profilo creato.'));assert.ok(f.contains(message));
 }
});

test('while awaiting a genuine success the button has one create and does not offer a readback',async t=>{
 const hold=deferred();const f=fixture(t,[({ok,commit})=>hold.promise.then(()=>ok({receipt:commit()}))]);await f.edit();const s=f.button(f.verb);s.click();s.emit('click');await tick();assert.equal(f.count('create'),1);assert.ok(s.disabled);assert.equal(f.button(check),undefined);
 hold.resolve();await tick();assert.ok(f.contains('Profilo creato.'));assert.equal(f.rows.A.length,1);assert.equal(f.count('create'),1);assert.equal(f.count('list'),2);
});

test('Escape and failed explicit list read do not lose a dirty draft or enable another create',async t=>{
 const f=fixture(t,[()=>{throw Error('response lost');}]);const input=await f.edit('Bozza da conservare');const s=f.button(f.verb);s.click();await tick();
 const hold=deferred();f.listOnce(()=>hold.promise);f.button(check).click();await tick();f.escape();assert.ok(f.contains('Scartare la bozza?'));assert.ok(f.contains('non annulla la richiesta già inviata e non elimina un profilo eventualmente creato'));assert.ok(!f.contains('Il nuovo profilo non verrà creato'));f.button('Tieni la bozza').click();
 hold.reject(Error('list lost'));await tick();assert.equal(input.value,'Bozza da conservare');assert.ok(s.disabled);assert.ok(f.contains('non conferma l’esito'));assert.equal(f.count('create'),1);
 f.button(check).click();await tick();assert.ok(f.contains('Nessun profilo nell’elenco'));assert.ok(s.disabled);assert.equal(input.value,'Bozza da conservare');
});

test('A→B→A clears old drafts and a late error cannot disable a new editor',async t=>{
 const hold=deferred(),f=fixture(t,[({commit})=>{commit();return hold.promise;}]);const stale=await f.edit('Vecchia A');f.button(f.verb).click();
 f.switchTo('B');const b=await f.edit('Bozza B');f.switchTo('A');const a=await f.edit('Nuova A');
 hold.reject(Error('late response failure'));await tick();assert.ok(!stale.isConnected&&!b.isConnected);assert.equal(a.value,'Nuova A');assert.ok(!f.contains(message));assert.equal(f.button(f.verb).disabled,false);assert.equal(f.count('create','A'),1);assert.equal(f.count('create','B'),0);assert.equal(f.rows.A.length,1);assert.equal(f.rows.B.length,0);
});

test('before sending, the original discard warning remains truthful',async t=>{
 const f=fixture(t);await f.edit();f.button('Torna ai profili').click();assert.ok(f.contains('Il nuovo profilo non verrà creato'));assert.ok(!f.contains('non annulla la richiesta già inviata'));assert.equal(f.count('create'),0);
});
