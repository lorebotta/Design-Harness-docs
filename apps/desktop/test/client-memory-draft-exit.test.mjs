import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createClientMemory} from '../public/client-memory.js';

// Minimal DOM controls, not browser focus or accessibility qualification.
function fixture(){
 const dom={};class El {
  constructor(tag){Object.assign(this,{tag,children:[],handlers:{},attributes:{},hidden:false,inert:false,disabled:false,open:false,textContent:'',value:''});}
  setAttribute(k,v){this.attributes[k]=v;} removeAttribute(k){delete this.attributes[k];}
  append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
  replaceChildren(...nodes){for(const old of this.children)old.parent=null;this.children=[];this.append(...nodes);}
  addEventListener(k,f){(this.handlers[k]??=[]).push(f);}
  fire(k){for(const f of this.handlers[k]??[])f({preventDefault(){}});}
  get concealed(){return this.hidden||this.inert||Boolean(this.parent?.concealed);}
  click(){if(!this.disabled&&!this.concealed&&this.isConnected){this.focus();this.fire('click');}}
  showModal(){this.open=true;} close(){this.open=false;this.fire('close');}
  focus(){if(this.isConnected&&!this.concealed&&!this.disabled)dom.activeElement=this;}
  getClientRects(){return !this.concealed&&this.isConnected?[{}]:[];}
  get isConnected(){return dom.body?.contains(this)??false;}
  all(){return [this,...this.children.flatMap(n=>n.all())];} contains(n){return this.all().includes(n);}
  querySelectorAll(tag){return this.all().filter(n=>n!==this&&n.tag===tag);}
  setSelectionRange(start,end,direction){Object.assign(this,{selectionStart:start,selectionEnd:end,selectionDirection:direction});}
 }
 dom.createElement=tag=>new El(tag);dom.body=new El('body');dom.activeElement=dom.body;
 globalThis.document=dom;
 const trigger=dom.createElement('button');dom.body.append(trigger);
 const id='d'.repeat(32),calls=[],attemptedDeletes=[];
 let fail=null,release,reject,deleted=false, simulate=false,response={id,revision:1,preferences:['Prima nota fittizia']};
 const failError=(code, verified=true)=>Object.assign(Error('synthetic'),{code,deletionRefused:verified});
 const controller=createClientMemory({trigger,call:async ({project_id,command})=>{
  calls.push([project_id,command.action]);
  if(command.action==='list')return {profiles:project_id==='A'&&!deleted?[{id,revision:1,preference_count:1}]:[]};
  if(command.action==='get'){if(deleted)throw failError('MEMORY_PROFILE_UNAVAILABLE');return {profile:response};}
  if(command.action==='delete'){attemptedDeletes.push(command);if(simulate){if(deleted)throw failError('MEMORY_PROFILE_UNAVAILABLE');deleted=true;throw Error('response lost after commit');}}
  if(fail)return fail(command);
  return new Promise((resolve,onReject)=>{release=resolve;reject=onReject;});
 }});
 controller.setProject('A','A');
 const dlg=dom.body.children[1],all=()=>dlg.all(),visible=n=>n.isConnected&&!n.concealed;
 const byText=(tag,str)=>all().filter(n=>n.tag===tag&&n.textContent===str&&visible(n));
 const btn=str=>{const hits=byText('button',str);assert.equal(hits.length,1,str);return hits[0];};
 const tick=()=>new Promise(r=>setImmediate(r));
 const open=async(edit='new')=>{
  trigger.click();await tick();
  btn(edit==='new'?'Nuovo profilo':'Profilo '+id+' · 1 preferenza').click();await tick();
  return all().find(n=>n.tag==='textarea');
 };
 return {simulateDeleteLoss:()=>simulate=true, wasDeleted:()=>deleted,dom,dlg,id,calls,attemptedDeletes,trigger,controller,btn,byText,open,tick,all,escape:()=>dlg.fire('cancel'),
  failWrite:(code='STALE_MEMORY_REVISION')=>{fail=()=>{throw failError(code);};},
  currentProfile:(revision,note)=>{response={id,revision,preferences:[note]};},
  reject: (code,verified)=>reject?.(failError(code,verified)),
  finish:(receipt={id,action:'created',revision:1,preference_count:1})=>release?.({receipt})};
}
const keep='Tieni la bozza',discard='Scarta bozza',title='Scartare la bozza?';
const begin=input=>{input.value='Nota nuova non salvata';input.focus();};
const checkPrompt=f=>assert.equal(f.byText('h3',title).length,1,'an edited draft needs one explicit warning');

test('back asks before losing the draft; stay returns to the same editor without an RPC',async()=>{
 const f=fixture(),input=await f.open();begin(input);
 const back=f.btn('Torna ai profili');back.click();
 checkPrompt(f);const stay=f.btn(keep);assert.equal(f.dom.activeElement,stay);
 stay.click();assert.equal(f.dom.activeElement,back);assert.equal(input.value,'Nota nuova non salvata');assert.equal(input.isConnected,true);
 assert.deepEqual(f.calls,[['A','list']]);
});

test('Escape from the dirty text input allows safe cancellation, restoring focus and selection',async()=>{
 const f=fixture(),input=await f.open();begin(input);input.setSelectionRange(2,7,'backward');
 f.escape();checkPrompt(f);
 f.escape();assert.equal(f.byText('h3',title).length,0);
 assert.equal(f.dom.activeElement,input);assert.equal(input.value,'Nota nuova non salvata');
 assert.deepEqual([input.selectionStart,input.selectionEnd,input.selectionDirection],[2,7,'backward']);
 f.escape();checkPrompt(f);f.btn(discard).click();await f.tick();
 assert.equal(f.dlg.open,true);assert.equal(input.isConnected,false);
 assert.deepEqual(f.calls,[['A','list'],['A','list']]);
});

test('dirty close does not close until confirmation, then returns focus to trigger',async()=>{
 const f=fixture(),input=await f.open();begin(input);const exit=f.btn('Chiudi');
 exit.click();checkPrompt(f);assert.equal(f.dlg.open,true);
 f.btn(keep).click();assert.equal(f.dom.activeElement,exit);
 exit.click();checkPrompt(f);f.btn(discard).click();
 assert.equal(f.dlg.open,false);assert.equal(input.isConnected,false);assert.equal(f.dom.activeElement,f.trigger);
 assert.deepEqual(f.calls,[['A','list']]);
});

test('the original clean exits are unchanged',async()=>{
 const f=fixture(),input=await f.open();
 f.btn('Torna ai profili').click();await f.tick();assert.equal(f.byText('h3',title).length,0);
 assert.equal(input.isConnected,false);assert.deepEqual(f.calls,[['A','list'],['A','list']]);
 f.btn('Chiudi').click();assert.equal(f.dlg.open,false);
});

test('staying after a stale conflict preserves the draft and keeps old Save/Delete locked',async()=>{
 const f=fixture(),input=await f.open('existing');begin(input);f.failWrite();
 const save=f.btn('Salva modifiche'),remove=f.btn('Elimina profilo');save.click();await f.tick();
 assert.equal(save.disabled,true);assert.equal(remove.disabled,true);
 f.btn('Torna ai profili').click();checkPrompt(f);f.btn(keep).click();
 assert.equal(input.value,'Nota nuova non salvata');assert.equal(save.disabled,true);assert.equal(remove.disabled,true);
 assert.match(f.all().find(n=>n.attributes.role==='alert').textContent,/cambiato/);
 assert.deepEqual(f.calls,[['A','list'],['A','get'],['A','replace']]);
});

test('changing projects purges even a dirty editor with an open confirmation',async()=>{
 const f=fixture(),input=await f.open();begin(input);f.escape();checkPrompt(f);const stale=f.btn(discard);
 f.controller.setProject('B','B');assert.equal(f.dlg.open,false);assert.equal(input.isConnected,false);
 stale.fire('click');assert.equal(f.dlg.open,false);
 f.trigger.click();await f.tick();assert.equal(f.byText('h3',title).length,0);
 assert.equal(f.all().some(n=>n.tag==='textarea'),false);
 assert.deepEqual(f.calls,[['A','list'],['B','list']]);
});

test('an already submitted write remains a single request; closing cannot cancel it',async()=>{
 const f=fixture(),input=await f.open();begin(input);f.btn('Crea profilo').click();
 assert.match(f.all().find(n=>n.attributes.role==='status').textContent,/Chiudere non annulla/);
 f.btn('Chiudi').click();assert.equal(f.dlg.open,false);assert.equal(f.byText('h3',title).length,0);
 f.finish();await f.tick();assert.equal(f.dlg.open,false);
 assert.deepEqual(f.calls,[['A','list'],['A','create']]);
});

test('cancel delete restores the same guarded dirty editor; closing the delete screen also cannot silently drop it',async()=>{
 const f=fixture(),input=await f.open('existing');begin(input);
 const remove=f.btn('Elimina profilo');remove.click();
 assert.equal(f.byText('h3','Eliminare questo profilo?').length,1);
 f.escape();assert.equal(f.dom.activeElement,remove);assert.equal(input.value,'Nota nuova non salvata');
 f.escape();checkPrompt(f);f.btn(keep).click();
 remove.click();f.btn('Chiudi').click();checkPrompt(f);
 f.btn(keep).click();assert.equal(input.isConnected,true);assert.equal(input.value,'Nota nuova non salvata');
 assert.deepEqual(f.calls,[['A','list'],['A','get']]);
});

test('an unavailable profile keeps a copyable, read-only draft after declining discard',async()=>{
 const f=fixture(),input=await f.open('existing');begin(input);f.failWrite('MEMORY_PROFILE_UNAVAILABLE');
 const save=f.btn('Salva modifiche'),remove=f.btn('Elimina profilo');save.click();await f.tick();
 assert.equal(input.readOnly,true);assert.equal(save.disabled,true);assert.equal(remove.disabled,true);
 f.btn('Scarta bozza e torna ai profili').click();checkPrompt(f);f.btn(keep).click();
 assert.equal(input.value,'Nota nuova non salvata');assert.equal(input.readOnly,true);
 assert.equal(save.disabled,true);assert.equal(remove.disabled,true);
 assert.match(f.all().find(n=>n.attributes.role==='alert').textContent,/La bozza non è salvata/);
 assert.deepEqual(f.calls,[['A','list'],['A','get'],['A','replace']]);
});

test('a stale delete restores the same draft and selection without granting a retry',async()=>{
 const f=fixture(),input=await f.open('existing');begin(input);input.setSelectionRange(2,7,'backward');
 f.failWrite();f.btn('Elimina profilo').click();f.btn('Elimina definitivamente').click();await f.tick();
 assert.equal(input.isConnected,true,'delete conflict must keep the original editor');
 assert.equal(input.value,'Nota nuova non salvata');assert.equal(f.dom.activeElement,input);
 assert.deepEqual([input.selectionStart,input.selectionEnd,input.selectionDirection],[2,7,'backward']);
 assert.equal(f.btn('Salva modifiche').disabled,true);assert.equal(f.btn('Elimina profilo').disabled,true);
 assert.match(f.all().find(n=>n.attributes.role==='alert').textContent,/Eliminazione non eseguita.*cambiato/);
 assert.deepEqual(f.attemptedDeletes,[{action:'delete',id:f.id,expected_revision:1,confirm:true}]);
 assert.deepEqual(f.calls,[['A','list'],['A','get'],['A','delete']]);
 f.escape();checkPrompt(f);f.btn(keep).click();
 assert.equal(input.value,'Nota nuova non salvata');
 f.currentProfile(2,'Versione salvata nel frattempo');
 f.btn('Scarta bozza e rileggi').click();await f.tick();
 const latest=f.all().find(n=>n.tag==='textarea');
 assert.notEqual(latest,input);assert.equal(latest.value,'Versione salvata nel frattempo');
 assert.equal(f.btn('Elimina profilo').disabled,false);
 assert.deepEqual(f.calls,[['A','list'],['A','get'],['A','delete'],['A','get']]);
});

test('a removed profile returns a copyable, read-only draft with old writes denied',async()=>{
 const f=fixture(),input=await f.open('existing');begin(input);
 f.failWrite('MEMORY_PROFILE_UNAVAILABLE');f.btn('Elimina profilo').click();f.btn('Elimina definitivamente').click();await f.tick();
 assert.equal(input.isConnected,true,'a removed profile must not discard the original draft');
 assert.equal(input.readOnly,true);assert.equal(input.value,'Nota nuova non salvata');assert.equal(f.dom.activeElement,input);
 assert.equal(f.btn('Salva modifiche').disabled,true);assert.equal(f.btn('Elimina profilo').disabled,true);
 assert.equal(f.byText('button','Scarta bozza e rileggi').length,0);
 assert.match(f.all().find(n=>n.attributes.role==='alert').textContent,/Eliminazione non eseguita.*Puoi copiarla/);
 f.btn('Chiudi').click();checkPrompt(f);f.btn(keep).click();
 assert.equal(input.readOnly,true);
 assert.deepEqual(f.calls,[['A','list'],['A','get'],['A','delete']]);
});

test('a completed delete still leaves the editor and shows the success receipt',async()=>{
 const f=fixture(),input=await f.open('existing');begin(input);
 f.btn('Elimina profilo').click();f.btn('Elimina definitivamente').click();
 f.finish({id:f.id,action:'deleted',revision:2,preference_count:0});await f.tick();
 assert.equal(input.isConnected,false);
 assert.equal(f.byText('p','Profilo eliminato.').length,1);assert.equal(f.byText('h3',title).length,0);
 assert.deepEqual(f.calls,[['A','list'],['A','get'],['A','delete'],['A','list']]);
});

test('a stale delete response from another editor cannot revive its draft after project switch',async()=>{
 const f=fixture(),input=await f.open('existing');begin(input);
 f.btn('Elimina profilo').click();f.btn('Elimina definitivamente').click();
 f.controller.setProject('B','B');assert.equal(input.isConnected,false);f.trigger.click();await f.tick();
 f.reject('STALE_MEMORY_REVISION');await f.tick();
 assert.equal(f.dlg.open,true);assert.equal(input.isConnected,false);
 assert.equal(f.all().some(n=>n.tag==='textarea'),false);
 assert.equal(f.all().find(n=>n.attributes.role==='alert').textContent,'');
 assert.deepEqual(f.calls,[['A','list'],['A','get'],['A','delete'],['B','list']]);
});

test('busy delete leaves a single confirmation and cancel returns the same editor',async()=>{
 const f=fixture(),input=await f.open('existing');begin(input);
 f.failWrite('PROJECT_BUSY');f.btn('Elimina profilo').click();f.btn('Elimina definitivamente').click();await f.tick();
 assert.equal(f.byText('h3','Eliminare questo profilo?').length,1);
 assert.match(f.all().find(n=>n.attributes.role==='alert').textContent,/occupato/);
 f.btn('Annulla eliminazione').click();
 assert.equal(input.isConnected,true);assert.equal(input.value,'Nota nuova non salvata');
 assert.deepEqual(f.calls,[['A','list'],['A','get'],['A','delete']]);
});

test('without an edited draft a refused delete still returns directly to the profiles',async()=>{
 for(const error of ['STALE_MEMORY_REVISION','MEMORY_PROFILE_UNAVAILABLE']){
  const f=fixture(),input=await f.open('existing');f.failWrite(error);
  f.btn('Elimina profilo').click();f.btn('Elimina definitivamente').click();await f.tick();
  assert.equal(input.isConnected,false);
  assert.equal(f.byText('h3','Profili salvati').length,1);assert.equal(f.byText('h3',title).length,0);
  assert.equal(f.byText('p','Profilo eliminato.').length,0);
  assert.deepEqual(f.calls,[['A','list'],['A','get'],['A','delete'],['A','list']]);
 }
});

test('late refused delete cannot lock a reopened editor for the same project and profile',async()=>{
 const f=fixture(),old=await f.open('existing');begin(old);
 f.btn('Elimina profilo').click();f.btn('Elimina definitivamente').click();
 f.btn('Chiudi').click();assert.equal(old.isConnected,false);
 f.currentProfile(2,'Revisione corrente fittizia');
 const next=await f.open('existing');next.value='Una nuova bozza indipendente';
 assert.equal(f.dom.activeElement,next);
 f.reject('STALE_MEMORY_REVISION');await f.tick();
 assert.equal(next.isConnected,true);assert.equal(old.isConnected,false);
 assert.equal(next.value,'Una nuova bozza indipendente');assert.equal(f.dom.activeElement,next);
 assert.equal(f.btn('Salva modifiche').disabled,false);assert.equal(f.btn('Elimina profilo').disabled,false);
 assert.equal(f.all().find(n=>n.attributes.role==='alert').textContent,'');
 assert.deepEqual(f.calls,[['A','list'],['A','get'],['A','delete'],['A','list'],['A','get']]);
 assert.equal(f.attemptedDeletes.length,1);
});

const checkState='Controlla l’elenco senza eliminare';
const alertStatus=f=>f.all().filter(n=>n.attributes.role==='status').map(n=>n.textContent).join(' ');
async function deleteOriginal(){
 const f=fixture(),input=await f.open('existing');begin(input);
 f.btn('Elimina profilo').click();const confirm=f.btn('Elimina definitivamente');confirm.click();
 return {f,input,confirm};
}
test('lost response after commit locks original deletion and explicitly rereads without losing the draft',async()=>{
 const f=fixture(),input=await f.open('existing');begin(input);f.simulateDeleteLoss();
 f.btn('Elimina profilo').click();const original=f.btn('Elimina definitivamente');original.click();await f.tick();
 assert.ok(f.wasDeleted());assert.equal(original.disabled,true);assert.match(alertStatus(f),/Eliminazione non confermata/);
 original.fire('click');await f.tick();assert.equal(f.attemptedDeletes.length,1);
 assert.deepEqual(f.calls,[['A','list'],['A','get'],['A','delete']]);
 f.btn(checkState).click();await f.tick();assert.match(alertStatus(f),/non compare.*non conferma/);
 assert.equal(f.attemptedDeletes.length,1);assert.deepEqual(f.calls.at(-1),['A','list']);
 f.btn('Annulla eliminazione').click();assert.equal(input.value,'Nota nuova non salvata');
 f.btn('Elimina profilo').click();assert.equal(f.btn('Elimina definitivamente').disabled,true);
});
test('uncorrelated rejection and invalid successful result cannot rearm the same destructive intent',async()=>{
 for(const malformed of [false,true]){
  const {f,confirm}=await deleteOriginal();
  if(malformed)f.finish({id:f.id,action:'deleted',revision:7,preference_count:0});
  else f.reject('PROJECT_BUSY',false);
  await f.tick();assert.match(alertStatus(f),/Eliminazione non confermata/);
  assert.equal(confirm.disabled,true);confirm.fire('click');assert.equal(f.attemptedDeletes.length,1);
  f.btn(checkState).click();await f.tick();assert.match(alertStatus(f),/compare.*non conferma/);
  assert.equal(f.attemptedDeletes.length,1);
 }
});
test('closing or navigating cannot rearm an in-flight or unknown delete on ABA',async()=>{
 const {f}=await deleteOriginal();f.controller.setProject('B','B');f.controller.setProject('A','A');
 const next=await f.open('existing');begin(next);f.btn('Elimina profilo').click();
 assert.match(alertStatus(f),/già stata inviata/);const nextConfirm=f.btn('Elimina definitivamente');
 assert.equal(nextConfirm.disabled,true);nextConfirm.fire('click');assert.equal(f.attemptedDeletes.length,1);
 f.reject('ENGINE_TIMEOUT',false);await f.tick();assert.equal(nextConfirm.disabled,true);
 f.btn('Annulla eliminazione').click();f.btn('Elimina profilo').click();
 assert.match(alertStatus(f),/Eliminazione non confermata/);
 assert.equal(f.btn('Elimina definitivamente').disabled,true);assert.equal(next.value,'Nota nuova non salvata');
});
test('a correlated pre-write refusal still lets the person deliberately retry',async()=>{
 const {f,confirm}=await deleteOriginal();f.reject('PROJECT_BUSY',true);await f.tick();assert.equal(confirm.disabled,false);
 confirm.click();assert.equal(f.attemptedDeletes.length,2);f.finish({id:f.id,action:'deleted',revision:2,preference_count:0});
 await f.tick();assert.equal(f.byText('p','Profilo eliminato.').length,1);
});
test('only the exact local delete ACK can attest a known pre-write refusal',async()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');const start=app.indexOf('async function post('),end=app.indexOf('const imageRead=',start);
 const req={v:1,id:'r1',op:'client_memory.manage',input:{command:{action:'delete'}}};
 const error={v:1,id:'r1',ok:false,error:{code:'PROJECT_BUSY'}};
 const rpc=(raw,status=200)=>vm.runInNewContext(app.slice(start,end)+'\npost',{fetch:async()=>({ok:status===200,status,json:async()=>raw})});
 await assert.rejects(rpc(error)('/rpc',req),{code:'PROJECT_BUSY',deletionRefused:true});
 await assert.rejects(rpc({...error,error:{code:'MEMORY_MANAGEMENT_UNAVAILABLE'}})('/rpc',req),e=>e.deletionRefused===false);
 for(const [path,d,status] of [['/rpc',{...error,id:'unrelated'},200],['/rpc',{...error,output:{}},200],['/rpc',error,503],['/session',error,200]])
  await assert.rejects(rpc(d,status)(path,req),e=>e.deletionRefused!==true&&e.code!=='PROJECT_BUSY');
});

test('a confirmed late ACK does not change the newly opened dialog or allow replay of the same version',async()=>{
 const {f}=await deleteOriginal();f.btn('Chiudi').click();
 const newer=await f.open('existing');begin(newer);f.btn('Elimina profilo').click();
 const next=f.btn('Elimina definitivamente');assert.equal(next.disabled,true);
 f.finish({id:f.id,action:'deleted',revision:2,preference_count:0});await f.tick();
 assert.equal(f.byText('h3','Eliminare questo profilo?').length,1);assert.equal(f.byText('p','Profilo eliminato.').length,0);
 f.btn('Annulla eliminazione').click();f.btn('Elimina profilo').click();
 assert.match(alertStatus(f),/Eliminazione confermata per questa revisione/);
 assert.equal(f.btn('Elimina definitivamente').disabled,true);assert.equal(f.attemptedDeletes.length,1);
});

test('a list readback cannot use an empty success addressed to another request',async()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');const start=app.indexOf('async function post('),end=app.indexOf('const imageRead=',start);
 const req={v:1,id:'list-1',op:'client_memory.manage',input:{command:{action:'list'}}};
 const good={v:1,id:'list-1',ok:true,output:{profiles:[]}};
 const rpc=(raw,status=200)=>vm.runInNewContext(app.slice(start,end)+'\npost',{fetch:async()=>({ok:status===200,status,json:async()=>raw})});
 for(const [path,r,status] of [['/rpc',{...good,id:'other'},200],['/rpc',{...good,v:2},200],['/rpc',good,403],['/session',good,200],['/rpc',{...good,error:null},200]])
  await assert.rejects(rpc(r,status)(path,req),/Lettura dell’elenco non verificabile/);
 assert.equal((await rpc(good)('/rpc',req)).output.profiles.length,0);
});
