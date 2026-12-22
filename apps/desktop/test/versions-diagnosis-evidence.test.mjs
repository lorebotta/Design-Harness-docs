import assert from 'node:assert/strict';
import test from 'node:test';
import {createGallery} from '../public/gallery.js';

class Element {
 constructor(tag,cls='',str=''){
  Object.assign(this,{tag,cls,_text:str,children:[],handlers:{},attrs:{},dataset:{},
   open:false,hidden:false,value:'',parent:null,scrollTop:0});
 }
 get value(){return this._value;}
 set value(v){this._value=String(v);}
 get textContent(){return String(this._text)+this.children.map(n=>n instanceof Element?n.textContent:String(n)).join('');}
 set textContent(s){this._text=s;this.replaceChildren();}
 *tree(){yield this;for(const child of this.children)if(child instanceof Element)yield* child.tree();}
 append(...items){for(const i of items){if(i instanceof Element)i.parent=this;this.children.push(i);}}
 add(item){this.append(item);}
 prepend(...items){for(const i of items)if(i instanceof Element)i.parent=this;this.children.unshift(...items);}
 replaceChildren(...items){for(const child of this.children)if(child instanceof Element)child.parent=null;this.children=[];this.append(...items);}
 get lastChild(){return this.children.at(-1);}
 get isConnected(){return this.tag==='body'||!!this.parent?.isConnected;}
 contains(x){return [...this.tree()].includes(x);}
 matches(s){
  if(s==='[aria-label]')return Object.hasOwn(this.attrs,'aria-label');
  if(s==='article[data-board-id]')return this.tag==='article'&&!!this.dataset.boardId;
  if(s==='article[data-board-id] .folio-detail[open]')return this.open&&this.cls==='folio-detail'&&!!this.closest('article[data-board-id]');
  if(s==='.folio-detail > summary')return this.tag==='summary'&&this.parent?.cls==='folio-detail';
  return s.startsWith('.')?this.cls===s.slice(1):this.tag===s;
 }
 closest(s){for(let n=this;n;n=n.parent)if(n.matches(s))return n;return null;}
 querySelectorAll(s){return [...this.tree()].slice(1).filter(x=>x.matches(s));}
 querySelector(s){return this.querySelectorAll(s)[0]??null;}
 addEventListener(k,f){this.handlers[k]=f;}
 dispatch(k,e){return this.handlers[k]?.(e);}
 setAttribute(k,v){this.attrs[k]=v;}
 removeAttribute(k){delete this.attrs[k];}
 getAttribute(k){return this.attrs[k];}
 focus(){if(this.isConnected)document.activeElement=this;}
 cloneNode(){return Object.assign(new Element(this.tag,this.cls),{src:this.src});}
 async decode(){const raw=this.src.split(',')[1];assert.match(raw,/^\d+x\d+$/);[this.naturalWidth,this.naturalHeight]=raw.split('x').map(Number);}
}
const tick=()=>new Promise(ok=>setImmediate(ok));
const h=k=>k.repeat(64);
const frame=(k)=>({sha256:h(k),width:480,height:320});
const board=(id,k)=>({id,title:'Tavola '+id,study_id:'study',frames:{desktop:frame(k)},notes:[]});
const capture=(k,viewport,route,state='ready')=>({sha256:h(k),route,state,viewport});
const baseDesktop=capture('3','1440x900','/about');
const childDesktop=capture('4','1440x900','/');
const baseMobile=capture('5','390x844','/');
const childMobile=capture('6','390x844','/');
const base={run_id:'base',board_id:'selected',parent:null,sha256:h('7'),technical:'PASS',
 captures:[baseDesktop,baseMobile],checkpoints:[]};
const child={run_id:'child',board_id:'selected',parent:'base',sha256:h('8'),technical:'PASS',
 captures:[childDesktop,childMobile],checkpoints:[]};
const defaults={project_id:'project',session_id:'session',revision:4,round:2,state:'review',
 brief:'Esempio fittizio',boards:[board('selected','1'),board('variation','2')],studies:[],versions:[base,child],
 chosen:'selected',active_version:'child',library_revision:0,explorations:[]};
const openingAction='Apri la cattura della diagnosi';
const hidingAction='Nascondi la cattura della diagnosi';
const diagnosisText='Il cliente non riesce a continuare da tastiera';

function fixture(t,opt={}){
 const old={document:globalThis.document,Option:globalThis.Option,fetch:globalThis.fetch};
 t.after(()=>Object.assign(globalThis,old));
 const el=(...args)=>new Element(...args);
 const btn=(label,fn,cls)=>{const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b;};
 const root=el('main'),outside=el('button'),body=el('body');body.append(root,outside);
 globalThis.document={activeElement:outside,createDocumentFragment:()=>el('fragment'),createTextNode:s=>s,createElement:n=>el(n)};
 globalThis.Option=function(text,value){return Object.assign(el('option','',text),{value});};
 const calls=[];let doc,owns=true,visits=0;
 const noWrites=()=>assert.fail('read-only comparison cannot mutate, run another action or open a dialog');
 globalThis.fetch=noWrites;
 const gal=createGallery(root,{el,btn,show:noWrites,field:noWrites,action:noWrites,
  sessionDialog:noWrites,siteDialog:noWrites,toast:noWrites});
 const request=async command=>{
  calls.push(command);
  if(command.action==='picture'){
   const f=doc.boards.find(b=>b.id===command.id).frames[command.frame];
   return {sha256:f.sha256,png:f.width+'x'+f.height};
  }
  assert.ok(['capture','compare'].includes(command.action),'read only');
  const v=doc.versions.find(v=>v.run_id===command.run_id);
  const bytes=v=>{
   const collection=command.step?v.checkpoints:v.captures;
   const c=collection.find(c=>c.viewport===command.viewport&&c.step===command.step);
   assert.ok(c,'do not request an unrecorded capture');
   return {...c,run_id:v.run_id,png:c.viewport};
  };
  if(command.action==='capture'){
   if(command.viewport==='390x844'){
    const normal=command.step?v.checkpoints.find(c=>c.viewport===command.viewport&&c.step===command.step&&!c.reduced_motion):v.captures.find(c=>c.viewport===command.viewport);
    assert.ok(normal,'no missing or reduced-motion capture can be requested');
    const result={...normal,run_id:v.run_id,png:normal.viewport};
    if(opt.waitDiagnostic)await opt.waitDiagnostic;
    return {...result,...opt.badDiagnostic};
   }
   return bytes(v);
  }
  const result={before:bytes(doc.versions.find(p=>p.run_id===v.parent)),after:bytes(v)};
  if(opt.badReply)result.before.sha256=h('0');
  if(opt.waitCompare)await opt.waitCompare;
  return result;
 };
 const update=(patch={})=>{doc={...defaults,...patch};gal.render(JSON.stringify([doc.project_id,doc.session_id]),doc,request,noWrites,noWrites,()=>owns);};
 const button=label=>root.querySelectorAll('button').find(n=>n.textContent===label);
 const selector=label=>root.querySelectorAll('select').find(n=>n.getAttribute('aria-label')===label);
 const open=async(patch={})=>{
  patch={session_id:'session-'+ ++visits,...patch};
  update({...patch,state:'gallery',revision:3,chosen:null,active_version:null,versions:[]});
  update(patch);assert.ok(button('Versioni'));button('Versioni').dispatch('click');await tick();
 };
 return {root,update,open,button,selector,calls:()=>calls.filter(c=>c.action!=='picture'),loseOwnership:()=>{owns=false;},
  invalidate:()=>gal.clearLibraryCriterion(),panel:()=>root.querySelectorAll('.review-diagnosis').find(n=>n.textContent.includes(diagnosisText))};
}
const switchTo=(f,label,value)=>{const a=f.selector(label);assert.ok(a);a.focus();a.value=value;a.onchange();};
const sizes='Dimensioni della cattura';


const routeHash=h('d');
const normal={...childMobile,sha256:h('f'),step:1,final_route_sha256:routeHash};
const reduced={...normal,sha256:h('c'),reduced_motion:true};
const diagnosed=(o={})=>({...child,checkpoints:[normal],diagnosis:{
 viewport:'390x844',step:1,sha256:normal.sha256,problem:diagnosisText,
 effect:'La scelta si interrompe',preserve:'Il nome leggibile della conferma'
 },...o});
const pilot=(o)=>({versions:[base,diagnosed(o)],step_count:1});
const image=(f)=>f.panel()?.querySelector('img');
const requestsForProof=(f)=>f.calls().filter(c=>c.action==='capture'&&c.viewport==='390x844');

test('explicit diagnosis evidence opens an exact ordinary step, without changing either selector',async t=>{
 const f=fixture(t);await f.open(pilot({technical:'FAIL',checkpoints:[reduced,normal]}));
 assert.match(f.panel().textContent,/La scelta si interrompe/);assert.ok(f.button(openingAction));
 assert.equal(image(f),null);assert.deepEqual(requestsForProof(f),[]);
 const open=f.button(openingAction);open.focus();open.dispatch('click');await tick();
 assert.equal(document.activeElement,open);
 assert.deepEqual(requestsForProof(f),[{action:'capture',run_id:'child',viewport:'390x844',step:1}]);
 assert.match(image(f).alt,/390 × 844.*Passo 1/);
 assert.equal(f.selector(sizes).value,'1440x900');assert.equal(f.selector('Passaggio del piano').value,'');
 assert.match(f.root.textContent,/Verifica tecnica · FAIL/);
 const hide=f.button(hidingAction);assert.equal(hide,open);assert.equal(hide.getAttribute('aria-expanded'),'true');
 hide.dispatch('click');assert.equal(image(f),null);assert.equal(f.button(openingAction).getAttribute('aria-expanded'),'false');
 f.button(openingAction).dispatch('click');await tick();assert.ok(image(f));assert.equal(requestsForProof(f).length,1);
});

test('missing selected checkpoint does not hide the diagnosis, alter OPEN, or launch a verification',async t=>{
 const f=fixture(t);await f.open(pilot({technical:'OPEN'}));
 switchTo(f,'Passaggio del piano','1');await tick();
 assert.match(f.root.textContent,/La cattura riproduce il piano fino al passo 1/);assert.ok(f.panel());
 assert.ok(f.button('Osserva passo 1'));assert.equal(requestsForProof(f).length,0);
 f.button(openingAction).dispatch('click');await tick();
 assert.ok(image(f));assert.equal(f.selector(sizes).value,'1440x900');assert.equal(f.selector('Passaggio del piano').value,'1');
 assert.match(f.root.textContent,/Verifica tecnica · OPEN/);
 assert.equal(f.calls().some(c=>c.action!=='capture'),false);
});

test('an absent, ambiguous, reduced-only or different recorded image leaves diagnosis text and no action',async t=>{
 const f=fixture(t);
 for(const variant of [
  {checkpoints:[]},{checkpoints:[reduced]},{checkpoints:[normal,{...normal}]},
  {checkpoints:[{...normal,sha256:h('b')}]},
  {checkpoints:[{...normal,route:'//unrelated.example/path'}]},
  {checkpoints:[{...normal,final_route_sha256:'unattested'}]},
  {diagnosis:{...diagnosed().diagnosis,step:0}},
 ]){
  await f.open(pilot(variant));assert.ok(f.panel());assert.equal(f.button(openingAction),undefined);
  assert.match(f.panel().textContent,/La cattura indicata nella diagnosi non è disponibile/);
 }
 assert.equal(requestsForProof(f).length,0);
});

test('an opening diagnosis remains an opening read, independent of PASS and other context',async t=>{
 const f=fixture(t);const d={...diagnosed().diagnosis,sha256:childMobile.sha256};delete d.step;
 await f.open(pilot({diagnosis:d}));
 assert.match(f.root.textContent,/Verifica tecnica · PASS/);
 f.button(openingAction).dispatch('click');await tick();
 assert.ok(image(f));assert.doesNotMatch(image(f).alt,/Passo/);
 assert.deepEqual(requestsForProof(f),[{action:'capture',run_id:'child',viewport:'390x844',step:undefined}]);
 assert.equal(f.panel().textContent.includes('CHECK PASS'),false);
});

for(const [description,badDiagnostic] of [
 ['wrong version',{run_id:'base'}],['wrong SHA',{sha256:childMobile.sha256}],
 ['different route',{route:'/another'}],['different state',{state:'loading'}],
 ['different step',{step:2}],['different final route digest',{final_route_sha256:h('2')}],
 ['unexpected reduced motion',{reduced_motion:true}],['wrong pixel dimensions',{png:'768x1024'}],
 ['decode failure',{png:'not an image'}],
]){
 test('rejects '+description+' without replacing the failure with another screenshot',async t=>{
  const f=fixture(t,{badDiagnostic});await f.open(pilot());
  f.button(openingAction).dispatch('click');await tick();
  assert.ok(f.panel());assert.equal(image(f),null);
  assert.match(f.panel().textContent,/La cattura registrata non è leggibile per questa diagnosi/);
  assert.ok(f.button(openingAction));assert.equal(requestsForProof(f).length,1);
 });
}

test('duplicate click starts one exact read; refresh prevents old receipt and never reopens automatically',async t=>{
 let release;const waitDiagnostic=new Promise(r=>{release=r;});
 const f=fixture(t,{waitDiagnostic});await f.open(pilot());
 const open=f.button(openingAction);open.dispatch('click');open.dispatch('click');await tick();
 assert.equal(requestsForProof(f).length,1);
 f.update({...pilot(),session_id:'session-1',revision:5});await tick();release();await tick();
 assert.ok(f.panel());assert.equal(image(f),null);
 open.dispatch('click');await tick();assert.equal(requestsForProof(f).length,1);
});

test('loss of ownership during a read discards its exact bytes and does not change current evidence',async t=>{
 let release;const waitDiagnostic=new Promise(r=>{release=r;});
 const f=fixture(t,{waitDiagnostic});await f.open(pilot());
 f.button(openingAction).dispatch('click');await tick();
 f.loseOwnership();release();await tick();
 assert.equal(image(f),null);assert.equal(requestsForProof(f).length,1);
});

test('no recorded diagnosis preserves the existing Versioni compare',async t=>{
 const f=fixture(t);await f.open();
 assert.equal(f.button(openingAction),undefined);assert.ok(f.button('Prova il confronto a 390 × 844'));
 f.button('Prova il confronto a 390 × 844').dispatch('click');await tick();
 assert.equal(f.calls().at(-1).action,'compare');
});

test('a saved ordinary checkpoint can be reached from diagnosis even when the opening frame is absent',async t=>{
 const f=fixture(t);await f.open(pilot({captures:[]}));
 assert.match(f.root.textContent,/Nessuna cattura disponibile per questa versione/);
 assert.equal(f.calls().length,0);
 f.button(openingAction).dispatch('click');await tick();
 assert.ok(image(f));assert.deepEqual(requestsForProof(f),[{action:'capture',run_id:'child',viewport:'390x844',step:1}]);
});

test('navigation ABA without a redraw invalidates historical bytes and allows a genuinely new gesture',async t=>{
 let release;const waitDiagnostic=new Promise(r=>{release=r;});
 const f=fixture(t,{waitDiagnostic});await f.open(pilot());
 f.button(openingAction).dispatch('click');await tick();
 f.invalidate();release();await tick();
 assert.equal(image(f),null);assert.equal(requestsForProof(f).length,1);
 f.button(openingAction).dispatch('click');await tick();
 assert.ok(image(f));assert.equal(requestsForProof(f).length,2);
 f.invalidate();assert.equal(image(f),null);assert.equal(requestsForProof(f).length,2);
});
