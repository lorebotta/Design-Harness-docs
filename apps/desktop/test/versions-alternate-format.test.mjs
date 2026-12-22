import assert from 'node:assert/strict';
import test from 'node:test';
import {createGallery} from '../public/gallery.js';

class Element {
 constructor(tag,cls='',str=''){
  Object.assign(this,{tag,cls,_text:str,children:[],handlers:{},attrs:{},dataset:{},
   open:false,hidden:false,value:'',parent:null,scrollTop:0});
 }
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
const suggestion='Prova il confronto a 390 × 844';
const unavailable=/Non si possono affiancare le due versioni/;
const beforeAfter=[/^Prima · Versione/,/^Dopo · Versione/];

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
  if(command.action==='capture')return bytes(v);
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
  sides:()=>root.querySelectorAll('h2').filter(n=>beforeAfter.some(p=>p.test(n.textContent))).map(n=>n.textContent)};
}
const switchTo=(f,label,value)=>{const a=f.selector(label);assert.ok(a);a.focus();a.value=value;a.onchange();};
const sizes='Dimensioni della cattura';

test('mismatched desktop names an explicit real alternative, opens both stored mobile views only on press',async t=>{
 const f=fixture(t);await f.open();
 assert.match(f.root.textContent,unavailable);
 assert.equal(f.button('Confronta con la precedente'),undefined);
 assert.ok(f.button(suggestion));
 assert.deepEqual(f.calls(),[{action:'capture',run_id:'child',viewport:'1440x900',step:undefined}]);
 assert.deepEqual(f.sides(),[]);
 f.button(suggestion).focus();f.button(suggestion).dispatch('click');await tick();
 assert.equal(document.activeElement,f.selector(sizes));assert.equal(f.selector(sizes).value,'390x844');
 assert.deepEqual(f.sides(),['Prima · Versione 01','Dopo · Versione 02']);
 assert.deepEqual(f.calls().at(-1),{action:'compare',run_id:'child',viewport:'390x844',step:undefined});
 f.button('Solo questa versione').dispatch('click');await tick();
 assert.deepEqual(f.sides(),[]);assert.equal(f.selector(sizes).value,'390x844');
 assert.equal(f.calls().at(-1).action,'capture');
});

test('missing, foreign, ambiguous or different mobile evidence leaves only an explanation',async t=>{
 const f=fixture(t);
 const testCases=[
  [child],
  [{...base,board_id:'variation'},child],
  [base,{...base},{...child}],
  [{...base,captures:[baseDesktop,{...baseMobile,state:'loading'}]},child],
  [{...base,captures:[baseDesktop,{...baseMobile,route:'/other'}]},child],
  [{...base,captures:[baseDesktop,{...baseMobile,route:'//another.origin/'}]},
   {...child,captures:[childDesktop,{...childMobile,route:'//another.origin/'}]}],
  [{...base,captures:[baseDesktop,{...baseMobile,sha256:'reserved'}]},child],
  [{...base,captures:[baseDesktop,baseMobile, {...baseMobile}]},child],
  [{...base,captures:[baseDesktop,{...baseMobile,final_route_sha256:h('a')}]},
   {...child,captures:[childDesktop,{...childMobile,final_route_sha256:h('b')}]}],
 ];
 for(const [i,versions] of testCases.entries()){
  await f.open({revision:50+i,versions});
  assert.match(f.root.textContent,unavailable);
  assert.ok(!f.button(suggestion));
  assert.ok(!f.button('Confronta con la precedente'));
 }
 assert.ok(f.calls().every(c=>c.action==='capture'));
});

test('manual size selection and the existing compatible comparison stay unchanged',async t=>{
 const f=fixture(t);await f.open();
 switchTo(f,sizes,'390x844');await tick();
 assert.ok(f.button('Confronta con la precedente'));
 assert.ok(!f.button(suggestion));assert.doesNotMatch(f.root.textContent,unavailable);
 f.button('Confronta con la precedente').dispatch('click');await tick();
 assert.deepEqual(f.sides(),['Prima · Versione 01','Dopo · Versione 02']);
});

test('the opening shortcut cannot cross into a recorded step with no attested same plan',async t=>{
 const f=fixture(t);
 const step=1,final_route_sha256=h('e');
 const p={...base,checkpoints:[{...baseDesktop,step,final_route_sha256},{...baseMobile,step,final_route_sha256}]};
 const v={...child,checkpoints:[{...childDesktop,step,final_route_sha256},{...childMobile,step,final_route_sha256}]};
 await f.open({versions:[p,v],step_count:1});
 assert.ok(f.button(suggestion));
 switchTo(f,'Passaggio del piano','1');await tick();
 assert.match(f.root.textContent,/Questo passaggio non ha una cattura confrontabile/);
 assert.equal(f.button(suggestion),undefined);assert.equal(f.button('Confronta con la precedente'),undefined);
 assert.deepEqual(f.calls().at(-1),{action:'capture',run_id:'child',viewport:'1440x900',step});
});

test('a late reply after refresh cannot reopen or recompare, and a detached click cannot send',async t=>{
 let release;const waitCompare=new Promise(r=>{release=r;});
 const f=fixture(t,{waitCompare});await f.open();
 const shortcut=f.button(suggestion);assert.ok(shortcut);shortcut.dispatch('click');await tick();
 assert.deepEqual(f.sides(),[]);
 f.update({session_id:'session-1',revision:5});await tick();const count=f.calls().length;
 release();await tick();assert.deepEqual(f.sides(),[]);
 shortcut.dispatch('click');assert.equal(f.calls().length,count);
 assert.equal(f.calls().filter(c=>c.action==='compare').length,1);
 assert.ok(f.button('Confronta con la precedente'));
 f.update({project_id:'different',session_id:'different'});await tick();assert.deepEqual(f.sides(),[]);
});

test('a mismatched actual comparison reply never presents a pair',async t=>{
 const f=fixture(t,{badReply:true});await f.open();
 f.button(suggestion).dispatch('click');await tick();
 assert.match(f.root.textContent,/Cattura non verificabile/);assert.deepEqual(f.sides(),[]);
});

test('lost local ownership blocks a not-yet-replaced shortcut',async t=>{
 const g=fixture(t);await g.open();const shortcut=g.button(suggestion);assert.ok(shortcut);g.loseOwnership();
 const count=g.calls().length;shortcut.dispatch('click');await tick();
 assert.equal(g.calls().length,count);assert.equal(g.selector(sizes).value,'1440x900');
});

test('ownership lost after sending but before receiving cannot paint returned evidence',async t=>{
 let release;const waitCompare=new Promise(r=>{release=r;});
 const f=fixture(t,{waitCompare});await f.open();
 f.button(suggestion).dispatch('click');await tick();
 assert.equal(f.calls().filter(c=>c.action==='compare').length,1);
 f.loseOwnership();release();await tick();
 assert.deepEqual(f.sides(),[]);
});

test('two supported matching formats are offered as a manual choice, not an arbitrary jump',async t=>{
 const f=fixture(t);
 const versions=[
  {...base,captures:[baseDesktop,baseMobile,capture('a','768x1024','/')]},
  {...child,captures:[childDesktop,childMobile,capture('b','768x1024','/')]}
 ];
 await f.open({versions});
 assert.match(f.root.textContent,/Scegli le dimensioni nella lista: 390 × 844, 768 × 1024/);
 assert.equal(f.button(suggestion),undefined);
 assert.ok(f.calls().every(c=>c.action==='capture'));
 switchTo(f,sizes,'768x1024');await tick();
 f.button('Confronta con la precedente').dispatch('click');await tick();
 assert.equal(f.calls().at(-1).viewport,'768x1024');
 assert.deepEqual(f.sides(),['Prima · Versione 01','Dopo · Versione 02']);
});
