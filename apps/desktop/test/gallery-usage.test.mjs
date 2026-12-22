import assert from 'node:assert/strict';
import test from 'node:test';
import {createGallery} from '../public/gallery.js';

// Exercise the real render() entry point; this small text sink is not a browser/accessibility-tree proof.
function surface(){
 const el=(tag,cls='',text='')=>({
  tag,cls,text,children:[],get lastChild(){return this.children.at(-1);},
  append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;},
  addEventListener(){},setAttribute(){},querySelectorAll(){return [];},contains(){return false;}
 });
 const root=el('main');let writes=0,revision=0;
 const gallery=createGallery(root,{el,btn:text=>el('button','',text),field:()=>el('label'),
  action:()=>{writes++;},sessionDialog(){},siteDialog(){},toast(){}});
 const lines=node=>typeof node==='string'?[node]:[String(node.text),...node.children.flatMap(lines)];
 return (runs,session='s')=>{
  gallery.render(session,{project_id:'p',session_id:session,revision:++revision,round:1,state:'research',brief:'Prova locale',
   active_version:null,versions:[],boards:[],studies:[],history:[],explorations:runs},()=>{writes++;},()=>{},()=>({}),()=>true);
  assert.equal(writes,0,'Rendering a receipt must not request work or write.');
  return lines(root).filter(Boolean);
 };
}
function entry(tokens,status='interrupted'){
 return {role:'director',model:'Locale',status,...(tokens===undefined?{}:{tokens})};
}
function run(receipts,elapsed=1,reserve=0){
 return {status:'open',reason:'CPU_WORKER_MISSING',request:{engine:'cpu',max_calls:2,max_seconds:10},
  elapsed_seconds:elapsed,reserved_seconds:reserve,receipts};
}
function item(lines){return lines.filter(x=>x.startsWith('Regia · Locale'));}
function summary(lines){return lines.find(x=>x.startsWith('Sessione ·'));}
test('a single interrupted receipt without usage is not a measured zero',()=>{
 const lines=surface()([run([entry()])]);
 assert.deepEqual(item(lines),['Regia · Locale · Interrotta · token non disponibili']);
 assert.ok(lines.includes('1 di 2 chiamate · 1 s misurati · limite 10 s'));
 assert.doesNotMatch(lines.join('\n'),/0 token/);
});
test('reported zero and positive counts remain explicit even on an interrupted receipt',()=>{
 for(const n of [0,7])assert.deepEqual(item(surface()([run([entry(n)])])),['Regia · Locale · Interrotta · '+n+' token']);
});
test('a mixed batch sums only reported tokens, keeps time and marks the incomplete total',()=>{
 const lines=surface()([run([entry(7)],1),run([entry()],2,6)]);
 assert.equal(summary(lines),'Sessione · 2 chiamate · 3 s misurati · 7 s conteggiati nel budget · 7 token registrati · conteggio incompleto');
 assert.ok(lines.includes('6 s accantonati nel budget · non sono tempo trascorso'));
});
test('a wholly unreported batch does not invent a zero; reported zero remains zero',()=>{
 const draw=runs=>surface()(runs);
 assert.equal(summary(draw([run([entry()]),run([entry(null)])])),'Sessione · 2 chiamate · 2 s · token non disponibili · conteggio incompleto');
 assert.equal(summary(draw([run([entry(0)]),run([entry(0)])])),'Sessione · 2 chiamate · 2 s · 0 token registrati');
 assert.equal(summary(draw([run([]),run([])])),'Sessione · 0 chiamate · 2 s · nessuna ricevuta');
});
test('invalid usage is unavailable, not a negative or fractional count',()=>{
 for(const n of [-1,1.25,'4',Number.MAX_SAFE_INTEGER+1]){
  const lines=surface()([run([entry(n)])]);
  assert.deepEqual(item(lines),['Regia · Locale · Interrotta · token non disponibili']);
 }
});
test('switching session does not retain previous usage',()=>{
 const draw=surface();
 assert.deepEqual(item(draw([run([entry(8)])],'before')),['Regia · Locale · Interrotta · 8 token']);
 const now=draw([run([entry()])],'after');
 assert.doesNotMatch(now.join('\n'),/8 token/);
 assert.deepEqual(item(now),['Regia · Locale · Interrotta · token non disponibili']);
});

test('polling the same session replaces its previous usage, without sending an action',t=>{
 const old=Object.getOwnPropertyDescriptor(globalThis,'document');
 Object.defineProperty(globalThis,'document',{value:{activeElement:null},configurable:true});
 t.after(()=>{if(old)Object.defineProperty(globalThis,'document',old);else delete globalThis.document;});
 const draw=surface();
 assert.deepEqual(item(draw([run([entry()])])),['Regia · Locale · Interrotta · token non disponibili']);
 const next=draw([run([entry(0)])]);
 assert.deepEqual(item(next),['Regia · Locale · Interrotta · 0 token']);
 assert.doesNotMatch(next.join('\n'),/token non disponibili/);
});
