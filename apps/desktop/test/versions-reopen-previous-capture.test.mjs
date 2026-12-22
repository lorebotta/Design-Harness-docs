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
const recoveryAction='Apri la cattura della versione precedente';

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
 const dialogs=[];
 const gal=createGallery(root,{el,btn,show:(label,_fields,confirm)=>dialogs.push({label,confirm}),field:()=>el('input'),action:noWrites,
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
   const c=collection.find(c=>c.viewport===command.viewport&&c.step===command.step&&!c.reduced_motion);
   assert.ok(c,'do not request an unrecorded capture');
   return {...c,run_id:v.run_id,png:c.viewport};
  };
  if(command.action==='capture'){
   const raw=bytes(v);
   if(command.run_id==='base'&&opt.waitRead)await opt.waitRead;
   return {...raw,...(command.run_id==='base'?opt.badRead:undefined),...(command.step?opt.badStepReply:undefined)};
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
 const reopen=(patch={})=>update({session_id:'session-'+ ++visits,...patch});
 return {root,update,open,reopen,button,selector,dialogs,calls:()=>calls.filter(c=>c.action!=='picture'),
  loseOwnership:()=>{owns=false;},invalidate:()=>gal.clearLibraryCriterion()};
}
const switchTo=(f,label,value)=>{const a=f.selector(label);assert.ok(a);a.focus();a.value=value;a.onchange();};
const sizes='Dimensioni della cattura';


const childOpen={...child,technical:'OPEN',captures:[]};
const premise=(o={})=>({state:'review',versions:[base,childOpen],...o});
const parentView=()=>({action:'capture',run_id:'base',viewport:'1440x900',step:undefined});
const hasFrame=(f)=>f.root.querySelectorAll('img').some(n=>n.alt==='Versione 01');
const versionPicker='Versione da esaminare';

test('confirmed OPEN reopening offers one explicit existing parent read, not a restore or a new verification',async t=>{
 const f=fixture(t);f.reopen(premise());await tick();
 assert.match(f.root.textContent,/La cattura della versione attiva non è verificabile/);
 const action=f.button(recoveryAction);assert.ok(action);
 assert.deepEqual(f.calls(),[]);
 assert.equal(action.getAttribute('aria-label'),recoveryAction);
 action.focus();action.dispatch('click');await tick();
 assert.deepEqual(f.calls(),[parentView()]);
 assert.equal(document.activeElement,f.root);
 assert.equal(f.selector(versionPicker).value,'base');
 assert.equal(f.selector(sizes).value,'1440x900');assert.ok(hasFrame(f));
 assert.match(f.root.textContent,/Versione attiva · 02/);
 assert.match(f.root.textContent,/La versione attiva resta invariata/);
 const restore=f.button('Ripristina versione');assert.ok(restore);
 assert.deepEqual(f.dialogs,[]);restore.dispatch('click');
 assert.deepEqual(f.dialogs,[{label:'Ripristina la versione 01',confirm:'Conferma ripristino'}]);
 assert.deepEqual(f.calls(),[parentView()],'confirmation was not accepted');
});

test('missing, ambiguous, wrong-board, archived or invalid parent evidence is not substituted',async t=>{
 const f=fixture(t);
 for(const patch of [
  {versions:[childOpen]},{versions:[base,{...base},childOpen]},
  {versions:[{...base,board_id:'variation'},childOpen]},
  {versions:[childOpen],history:[{round:1,boards:defaults.boards,versions:[base]}]},
  {versions:[{...base,captures:[baseDesktop,{...baseDesktop},baseMobile]},childOpen]},
  {versions:[{...base,captures:[{...baseDesktop,sha256:'unattested'},baseMobile]},childOpen]},
  {versions:[{...base,captures:[{...baseDesktop,reduced_motion:true},baseMobile]},childOpen]},
  {versions:[{...base,captures:[{...baseDesktop,reduced_motion:'false'},baseMobile]},childOpen]},
  {versions:[{...base,captures:[{...baseDesktop,final_route_sha256:'unattested'},baseMobile]},childOpen]},
  {versions:[{...base,captures:[{...baseDesktop,step:1},baseMobile]},childOpen]},
  {versions:[{...base,captures:[{...baseDesktop,route:'//unrelated.example/path'},baseMobile]},childOpen]},
  {versions:[{...base,captures:[{...baseDesktop,state:'loading'},baseMobile]},childOpen]},
  {boards:[...defaults.boards,defaults.boards[0]]},
 ]){
  f.reopen(premise(patch));await tick();
  assert.match(f.root.textContent,/La cattura della versione attiva non è verificabile/);
  assert.equal(f.button(recoveryAction),undefined);
 }
 assert.deepEqual(f.calls(),[]);
});

test('non-OPEN and transport failures on declared current captures do not get an automatic or suggested substitute',async t=>{
 const f=fixture(t);
 for(const technical of ['PASS','FAIL',null]){
  f.reopen(premise({versions:[base,{...childOpen,technical}]}));await tick();assert.equal(f.button(recoveryAction),undefined);
 }
 const malformed={...child,technical:'OPEN',captures:[{...childDesktop,viewport:'1280x720',step:1}]};
 f.reopen(premise({versions:[base,malformed]}));await tick();
 assert.equal(f.button(recoveryAction),undefined);
 assert.ok(f.calls().every(r=>r.run_id!=='base'));
});

test('a late read after same-session revision does not render or re-request the old parent',async t=>{
 let release;const waitRead=new Promise(r=>{release=r;});
 const f=fixture(t,{waitRead});f.reopen(premise());await tick();
 const action=f.button(recoveryAction);assert.ok(action);action.dispatch('click');await tick();
 assert.deepEqual(f.calls(),[parentView()]);assert.equal(hasFrame(f),false);
 f.update(premise({revision:5,session_id:'session-1'}));await tick();
 release();await tick();
 assert.equal(hasFrame(f),false);assert.equal(f.button('Ripristina versione'),undefined);
 assert.deepEqual(f.calls(),[parentView()]);
 action.dispatch('click');await tick();assert.deepEqual(f.calls(),[parentView()]);
});

test('navigation ABA through the current scope hook discards the old proof until a new explicit action',async t=>{
 let release;const waitRead=new Promise(r=>{release=r;});
 const f=fixture(t,{waitRead});f.reopen(premise());await tick();
 const action=f.button(recoveryAction);assert.ok(action);action.dispatch('click');await tick();
 f.invalidate();release();await tick();
 assert.equal(hasFrame(f),false);assert.equal(f.button('Ripristina versione'),undefined);
 assert.deepEqual(f.calls(),[parentView()]);
 f.button('Torna alle tavole').dispatch('click');await tick();
 assert.ok(f.button(recoveryAction));
 f.button(recoveryAction).dispatch('click');await tick();assert.ok(hasFrame(f));
 assert.deepEqual(f.calls(),[parentView(),parentView()]);
});

test('a new project does not inherit the parent or its evidence',async t=>{
 let release;const waitRead=new Promise(r=>{release=r;});
 const f=fixture(t,{waitRead});f.reopen(premise());await tick();
 f.button(recoveryAction).dispatch('click');await tick();
 f.update(premise({project_id:'other',session_id:'other',versions:[childOpen]}));await tick();
 release();await tick();
 assert.equal(hasFrame(f),false);assert.equal(f.button('Ripristina versione'),undefined);
 assert.equal(f.button(recoveryAction),undefined);assert.deepEqual(f.calls(),[parentView()]);
});

test('a corrupt parent read does not try the parent mobile slot or enable Restore',async t=>{
 const f=fixture(t,{badRead:{sha256:h('0')}});f.reopen(premise());await tick();
 f.button(recoveryAction).dispatch('click');await tick();
 assert.match(f.root.textContent,/Cattura non verificabile/);
 assert.equal(hasFrame(f),false);assert.equal(f.button('Ripristina versione'),undefined);
 assert.deepEqual(f.calls(),[parentView()]);
});

test('manual Versions lets the person find the parent even without the new shortcut',async t=>{
 const f=fixture(t);f.reopen(premise());await tick();
 f.button('Versioni').dispatch('click');await tick();
 assert.equal(f.selector(versionPicker).value,'child');
 assert.match(f.root.textContent,/Nessuna cattura disponibile per questa versione/);
 switchTo(f,versionPicker,'base');await tick();
 assert.ok(hasFrame(f));assert.ok(f.button('Ripristina versione'));assert.deepEqual(f.calls(),[parentView()]);
});

test('an otherwise matching raw reply tagged as reduced motion is not opening evidence',async t=>{
 const f=fixture(t,{badRead:{reduced_motion:true}});f.reopen(premise());await tick();
 f.button(recoveryAction).dispatch('click');await tick();
 assert.match(f.root.textContent,/Cattura non verificabile/);assert.equal(hasFrame(f),false);
 assert.equal(f.button('Ripristina versione'),undefined);assert.deepEqual(f.calls(),[parentView()]);
});

test('Versioni offers the same guarded direct action if the person enters before reading the reopening warning',async t=>{
 const f=fixture(t);f.reopen(premise());await tick();
 f.button('Versioni').dispatch('click');await tick();
 assert.equal(f.selector(versionPicker).value,'child');
 assert.deepEqual(f.calls(),[]);
 assert.equal(f.root.querySelectorAll('button').filter(b=>b.textContent===recoveryAction).length,1);
 f.button(recoveryAction).dispatch('click');await tick();
 assert.equal(f.selector(versionPicker).value,'base');assert.ok(hasFrame(f));
 assert.deepEqual(f.calls(),[parentView()]);
});

const stepsLabel='Passaggio del piano';
const normalStep={...childDesktop,step:1,sha256:h('a'),final_route_sha256:h('f')};
const reducedStep={...normalStep,sha256:h('b'),reduced_motion:true};
const stepCalls=f=>f.calls().filter(c=>c.step);
const stepMark=f=>f.selector(stepsLabel).children[1].textContent;
const stepView=run_id=>({action:'capture',run_id,viewport:'1440x900',step:1});
async function openSteps(f,records,parentRecords=[]){
 const p={...base,captures:[{...baseDesktop,route:'/'},baseMobile],checkpoints:parentRecords};
 const c={...child,checkpoints:records};
 await f.open({step_count:2,versions:[p,c]});
}
const shownChild=f=>f.root.querySelectorAll('img').some(n=>n.alt==='Versione 02 · Passo 1');

test('only reduced motion does not count as a saved ordinary plan step or trigger a read',async t=>{
 const f=fixture(t);
 await openSteps(f,[reducedStep]);
 assert.equal(stepMark(f),'Passo 1');
 switchTo(f,stepsLabel,'1');await tick();
 assert.deepEqual(stepCalls(f),[]);
 assert.ok(f.button('Osserva passo 1'),'the existing ordinary observation remains explicit');
 assert.match(f.root.textContent,/Non è salvata una cattura ordinaria/);
});

test('one ordinary step loads regardless of insertion order or the defaulted boolean',async t=>{
 const f=fixture(t);
 for(const records of [[normalStep],[reducedStep,normalStep],[normalStep,reducedStep],[{...normalStep,reduced_motion:false}]]){
  await openSteps(f,records);
  assert.equal(stepMark(f),'Passo 1 · salvato');
  switchTo(f,stepsLabel,'1');await tick();
  assert.deepEqual(stepCalls(f).at(-1),stepView('child'));
  assert.ok(shownChild(f),'renders the ordinary capture delivered by the engine');
  assert.doesNotMatch(f.root.textContent,/Cattura non verificabile/);
 }
 assert.equal(stepCalls(f).length,4);
});

test('step slots remain keyed to both viewport and plan step',async t=>{
 const f=fixture(t);
 const mobile={...normalStep,viewport:'390x844',sha256:h('c')};
 const otherStep={...normalStep,step:2,sha256:h('d')};
 await openSteps(f,[reducedStep,mobile,otherStep]);
 assert.equal(stepMark(f),'Passo 1');
 assert.equal(f.selector(stepsLabel).children[2].textContent,'Passo 2 · salvato');
 switchTo(f,stepsLabel,'1');await tick();
 assert.deepEqual(stepCalls(f),[]);
 switchTo(f,sizes,'390x844');await tick();
 assert.equal(stepMark(f),'Passo 1 · salvato');
 assert.equal(f.selector(stepsLabel).value,'1','changing viewport does not change the selected step');
 assert.deepEqual(stepCalls(f),[{action:'capture',run_id:'child',viewport:'390x844',step:1}]);
 assert.ok(shownChild(f));
});

test('conflicting ordinary records or a non-boolean marker cannot select or replace a stored proof',async t=>{
 const f=fixture(t);
 for(const records of [[normalStep,{...normalStep,sha256:h('e')}],[{...normalStep,reduced_motion:'false'}],
   [normalStep,{...reducedStep,reduced_motion:null}]]){
  await openSteps(f,records);
  assert.equal(stepMark(f),'Passo 1');
  switchTo(f,stepsLabel,'1');await tick();
  assert.match(f.root.textContent,/Cattura non verificabile/);
  assert.equal(f.button('Osserva passo 1'),undefined);
  assert.deepEqual(stepCalls(f),[]);
 }
});

test('compare offers no parent with a reduced-only step, then reads an ordinary pair in either stored order',async t=>{
 const f=fixture(t);
 await openSteps(f,[normalStep],[reducedStep]);
 switchTo(f,stepsLabel,'1');await tick();
 assert.equal(f.button('Confronta con la precedente'),undefined);
 assert.ok(shownChild(f));
 const ordinaryParent={...normalStep,sha256:h('c')};
 await openSteps(f,[reducedStep,normalStep],[reducedStep,ordinaryParent]);
 switchTo(f,stepsLabel,'1');await tick();
 const compare=f.button('Confronta con la precedente');assert.ok(compare);compare.dispatch('click');await tick();
 assert.deepEqual(stepCalls(f).at(-1),{action:'compare',run_id:'child',viewport:'1440x900',step:1});
 const alts=f.root.querySelectorAll('img').map(n=>n.alt);
 assert.deepEqual(alts.filter(x=>x.includes(' · Passo ')),['Prima · Versione 01 · Passo 1','Dopo · Versione 02 · Passo 1']);
});

test('an otherwise matching raw step marked reduced cannot attest an ordinary image',async t=>{
 const f=fixture(t,{badStepReply:{reduced_motion:true}});
 await openSteps(f,[normalStep]);
 switchTo(f,stepsLabel,'1');await tick();
 assert.deepEqual(stepCalls(f),[stepView('child')]);
 assert.equal(shownChild(f),false);
 assert.match(f.root.textContent,/Cattura non verificabile/);
 assert.equal(f.button('Richiedi revisione'),undefined);
});
