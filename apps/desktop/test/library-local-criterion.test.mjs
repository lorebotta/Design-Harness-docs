import test from 'node:test';
import assert from 'node:assert/strict';
import {localCriterionPanel,localCriterionReview,localCriterionStamp} from '../public/library.js';

const valid=Object.freeze({approved:true,task:'empty-editor',stamp:localCriterionStamp});
const studio={project_id:'isolated-vault',session_id:'fixture-session',revision:4,round:1};
const delay=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};

test('a human can compare a real H6 editorial note and this brief only after a fresh opt-in',async()=>{
 const doc={...studio,brief:"Progetta un editor di inventario. Stato iniziale privo di oggetti."};
 const review=localCriterionReview(()=>doc);
 assert.deepEqual(await review.run(),{state:'denied'});
 const r=await review.run(valid);
 assert.equal(r.state,'ready');
 assert.equal(r.brief,doc.brief);
 assert.equal(r.title,'Godot Engine');
 assert.match(r.sourceState,/4\.4\.beta1/);
 assert.match(r.criterion,/non ci sono ancora proprietà/);
 assert.match(r.limit,/non un test del flusso/);
 assert.match(r.role,/Analogia/);
 assert.deepEqual(Object.keys(r).sort(),['brief','criterion','limit','observation','role','sourceState','state','title']);
 assert.doesNotMatch(JSON.stringify(r),/https?:|\.png|copyright|project_id|session_id/i);
});

test('wrong note version/hash, altered integrity, denial or unavailable crypto read no brief',async()=>{
 let reads=0;
 const doc={...studio,get brief(){reads++;throw Error('brief read without permission');}};
 const review=localCriterionReview(()=>doc);
 assert.deepEqual(await review.run({...valid,approved:'true'}),{state:'denied'});
 assert.deepEqual(await review.run({...valid,stamp:{...localCriterionStamp,version:2}}),{state:'unavailable'});
 assert.deepEqual(await review.run({...valid,stamp:{...localCriterionStamp,sha256:'0'.repeat(64)}}),{state:'unavailable'});
 assert.deepEqual(await localCriterionReview(()=>doc,async()=> '0'.repeat(64)).run(valid),{state:'unavailable'});
 assert.deepEqual(await localCriterionReview(()=>doc,async()=>{throw Error('not available');}).run(valid),{state:'unavailable'});
 assert.equal(reads,0);
});

test('held-out hospitality/period task remains a gap, never fictitious direct evidence',async()=>{
 const doc={...studio,get brief(){assert.fail('unmatched task must not expose the brief');}};
 const review=localCriterionReview(()=>doc,()=>assert.fail('no pinned note for this task'));
 assert.deepEqual(await review.run({...valid,task:'other'}),{state:'gap'});
 assert.deepEqual(await review.run({...valid,task:'book-restaurant'}),{state:'unavailable'});
});

test('project, session, revision, round, recovery and cancellation invalidate pending work before the sensitive read',async()=>{
 for(const patch of [{project_id:'other-vault'},{session_id:'other-session'},{revision:5},{round:2},
  {recovery_notice:'UNAVAILABLE'},{chosen:'candidate-1'},{explorations:[{status:'running'}]},
  {explorations:{}},{round:'2'},{round:0},null]){
  const old={...studio,get brief(){assert.fail('old brief read');}};
  let active=old;const hashing=delay();
  const review=localCriterionReview(()=>active,()=>hashing.promise);
  const pending=review.run(valid);
  if(patch)active={...studio,...patch,get brief(){assert.fail('new brief read');}};
  else review.clear();
  hashing.resolve(localCriterionStamp.sha256);
  assert.deepEqual(await pending,{state:'stale'});
 }
});

test('binding uses mounted snapshot and blocks a spoofed or unavailable live scope',async()=>{
 let active=null;
 const doc={...studio,brief:'Editor vuoto'};
 const review=localCriterionReview(()=>active,undefined,doc);
 assert.deepEqual(await review.run(valid),{state:'stale'});
 active={...doc,project_id:'second-vault'};
 assert.deepEqual(await review.run(valid),{state:'stale'});
 active=doc;
 assert.equal((await review.run(valid)).brief,'Editor vuoto');
});

class Element{
 constructor(tag,text=''){this.tag=tag;this.textContent=text;this.children=[];this.handlers=new Map();this.hidden=false;this.disabled=false;this.open=false;this.isConnected=true;}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(){}
 removeAttribute(){}
 querySelector(tag){return [...this.tree()].find(n=>n.tag===tag);}
 addEventListener(type,fn){this.handlers.set(type,fn);}
 focus(){this.focused=true;}
 *tree(){yield this;for(const child of this.children)yield* child.tree();}
}
test('visible local inspection renders actual text, clears it and refuses to send anything',async t=>{
 const doc={...studio,brief:'Brief privato alla vista locale'};
 const fetch=globalThis.fetch;
 globalThis.fetch=()=>assert.fail('unexpected request');
 t.after(()=>{globalThis.fetch=fetch;});
 const panel=localCriterionPanel({current:()=>doc,snapshot:doc},{
  el:(tag,_css,text)=>new Element(tag,text),
  control:(label,fn)=>{const b=new Element('button',label);b.click=fn;return b;},
  field:()=>{const l=new Element('label');l.append(new Element('select'));return l;}
 });
 const {section}=panel;section.open=true;
 const [check,hide]=[...section.tree()].filter(e=>e.tag==='button');
 const select=section.querySelector('select');
 const texts=()=>[...section.tree()].map(e=>e.textContent).join(' ');
 assert.equal(check.disabled,true);
 assert.doesNotMatch(texts(),/Brief privato|Godot Engine/);
 select.value='empty-editor';select.handlers.get('change')();
 await check.click();
 assert.match(texts(),/Brief privato.*Godot Engine.*non trasferisce/);
 assert.equal([...section.tree()].filter(e=>['a','img','canvas','iframe','source'].includes(e.tag)).length,0);
 panel.clear();
 assert.doesNotMatch(texts(),/Brief privato|Godot Engine/);
 await check.click();
 hide.click();assert.equal(check.focused,true);
 assert.doesNotMatch(texts(),/Brief privato|Godot Engine/);
 select.value='other';select.handlers.get('change')();
 await check.click();
 assert.match(texts(),/Nessuna nota applicabile/);
 panel.clear();select.value='empty-editor';select.handlers.get('change')();
 const pending=check.click();assert.equal(check.disabled,false,'pending keeps the button focusable');
 await check.click();section.open=false;section.handlers.get('toggle')();
 await pending;assert.doesNotMatch(texts(),/Brief privato|Godot Engine/);
});

const slotStamp=Object.freeze({version:1,sha256:'72e1e2c5c4ca1d0b82b04e362ff0833fe62831064daebdf74c8ebbd849e0a17c'});
const slotRequest=Object.freeze({approved:true,task:'slot-vs-booking',stamp:slotStamp});

test('the Odoo note recommends a checkpoint, not a confirmed booking, and cannot reuse the Godot stamp',async()=>{
 let reads=0;
 const doc={...studio,get brief(){reads++;return 'Rendi chiaro quando la prenotazione è confermata.';}};
 const review=localCriterionReview(()=>doc);
 assert.deepEqual(await review.run({...slotRequest,approved:false}),{state:'denied'});
 assert.deepEqual(await review.run({...slotRequest,stamp:localCriterionStamp}),{state:'unavailable'});
 assert.deepEqual(await review.run({...valid,stamp:slotStamp}),{state:'unavailable'});
 assert.equal(reads,0);
 const actual=await review.run(slotRequest);
 assert.equal(actual.state,'ready');assert.equal(reads,1);
 assert.equal(actual.title,'Odoo Appointments');assert.match(actual.sourceState,/campo da tennis nel manuale 19\.0/);
 assert.match(actual.observation,/disponibilità non è una prenotazione confermata/);
 assert.match(actual.criterion,/mostra giorno, orario e fuso.*vicino all’orario.*prossimo passo.*prenotazione confermata/);assert.match(actual.limit,/non mostra incasso, conferma effettiva/);
 assert.doesNotMatch(JSON.stringify(actual),/https?:|\.png|copyright|project_id|session_id/i);
});

test('rejects a late matching digest when the brief scope changed or the note was closed',async()=>{
 for(const next of [{session_id:'other'},{project_id:'other'},{revision:5},{round:2},null]){
  const doc={...studio,get brief(){assert.fail('stale overlap read the brief');}};
  let active=doc;
  const hashing=delay();let started=0;
  const review=localCriterionReview(()=>active,()=>{started++;return hashing.promise;});
  const pending=review.run(slotRequest);
  assert.equal(started,1);
  if(next)active={...studio,...next,get brief(){assert.fail('stale overlap read another brief');}};
  else review.clear();
  hashing.resolve(slotStamp.sha256);
  assert.deepEqual(await pending,{state:'stale'});
 }
});
