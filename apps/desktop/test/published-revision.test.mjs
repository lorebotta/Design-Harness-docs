import assert from 'node:assert/strict';
import test from 'node:test';
import {createGallery} from '../public/gallery.js';
import {captures} from '../public/published/catalog.js';

class Element {
 constructor(tag,cls='',str=''){
  Object.assign(this,{tag,className:cls,textContent:str,children:[],handlers:{},attrs:{},dataset:{},open:false,hidden:false,value:'',parent:null});
 }
 *tree(){yield this;for(const child of this.children)if(child instanceof Element)yield* child.tree();}
 append(...items){for(const i of items){if(i instanceof Element)i.parent=this;this.children.push(i);}}
 prepend(...items){for(const i of items)if(i instanceof Element)i.parent=this;this.children.unshift(...items);}
 replaceChildren(...items){for(const child of this.children)if(child instanceof Element)child.parent=null;this.children=[];this.append(...items);}
 get lastChild(){return this.children.at(-1);}
 get isConnected(){return this.tag==='body'||!!this.parent?.isConnected;}
 get options(){return this.querySelectorAll('option');}
 getClientRects(){return this.isConnected&&!this.hidden?[{}]:[];}
 contains(x){return [...this.tree()].includes(x);}
 matches(s){return this.tag===s;}
 closest(){return null;}
 querySelectorAll(s){return [...this.tree()].slice(1).filter(x=>x.matches(s));}
 querySelector(s){return this.querySelectorAll(s)[0]??null;}
 addEventListener(k,f){this.handlers[k]=f;}
 dispatch(k,e){return this.handlers[k]?.(e);}
 setAttribute(k,v){this.attrs[k]=v;}
 removeAttribute(k){delete this.attrs[k];}
 getAttribute(k){return this.attrs[k];}
 focus(){document.activeElement=this;}
 reset(){}
 async decode(){const x=captures.find(r=>'/published/'+r.file===this.src);assert.ok(x);this.naturalWidth=x.width;this.naturalHeight=x.height;}
}
const tick=()=>new Promise(ok=>setImmediate(ok));

function fixture(t){
 const el=(...args)=>new Element(...args),btn=(label,_,cls)=>el('button',cls,label);
 const field=(title,name,type,value)=>{const a=el('label'),x=el(type==='select'?'select':'input');x.value=value;a.append(x);return a;};
 const savedDocument=globalThis.document,savedObserver=globalThis.IntersectionObserver;
 t.after(()=>{globalThis.document=savedDocument;globalThis.IntersectionObserver=savedObserver;});
 const body=el('body'),head=el('head'),root=el('main'),nav=el('button'),outside=el('button');body.append(root,nav,outside);
 globalThis.document={head,querySelector:s=>s==='#library-open'?nav:null,getElementById:id=>[...head.tree()].find(n=>n.id===id)??null,
  createElement:n=>new Element(n),createElementNS:(_,n)=>new Element(n)};
 globalThis.IntersectionObserver=class{observe(){} unobserve(){} disconnect(){}};
 const fail=()=>assert.fail('provider, mutation, extra action or unexpected panel');
 const gal=createGallery(root,{el,btn,show:fail,field,action:fail,toast:fail});
 const calls=[];
 const read=async q=>{calls.push(q.action);return {sources:[]};};
 const base={project_id:'project-fixture',session_id:'session-fixture',revision:4,round:1,state:'research',library_revision:1,
   brief:'Brief di collaudo',boards:[],studies:[],versions:[]};
 const update=(patch={})=>{const d={...base,...patch};gal.render(JSON.stringify([d.project_id,d.session_id]),d,fail,fail,read,()=>true);};
 const panel=()=>[...root.tree()].find(n=>n.className==='pc-section');
 const advanced=()=>[...panel().tree()].find(n=>n.className==='pc-filter-options');
 const rows=()=>panel().querySelectorAll('h3').map(n=>n.textContent);
 const query=()=>panel().querySelector('input');
 const start=async()=>{
  panel().open=true;panel().dispatch('toggle');await tick();
  advanced().open=true;
  const ss=panel().querySelectorAll('select');ss[1].value='sector.creative.tools';ss[2].value='layout.workspace';
  query().value='workspace';panel().querySelector('form').dispatch('submit',{preventDefault(){}});await tick();
  assert.deepEqual(rows(),['Godot Engine','LUMEN RAW']);
  query().value='bozza di collaudo non applicata';query().focus();
 };
 return {gal,update,panel,advanced,query,start,rows,root,outside,calls};
}

test('retains the open editorial filters, draft vs applied and focus only across a normal same-scope revision',async t=>{
 const f=fixture(t);f.update();f.gal.openLibrary();await f.start();
 const old=f.panel();f.update();assert.equal(f.panel(),old);assert.equal(document.activeElement,f.query());await tick();
 f.update({revision:5});await tick();assert.notEqual(f.panel(),old);
 assert.equal(f.panel().open,true);assert.equal(f.advanced().open,true);assert.deepEqual(f.rows(),['Godot Engine','LUMEN RAW']);
 assert.deepEqual(f.panel().querySelectorAll('select').map(el=>el.value),['','sector.creative.tools','layout.workspace']);
 assert.equal(f.query().value,'bozza di collaudo non applicata');assert.equal(document.activeElement,f.query());
 assert.deepEqual(f.calls,['list','list']);assert.equal(f.panel().querySelectorAll('a').length,0);
});

test('same scope does not focus a recreated panel when the current focus is elsewhere; closed stays closed',async t=>{
 const f=fixture(t);f.update();f.gal.openLibrary();await f.start();
 f.outside.focus();f.update({revision:5});await tick();
 assert.equal(document.activeElement,f.outside);assert.equal(f.panel().open,true);
 f.panel().open=false;f.panel().dispatch('toggle');f.outside.focus();
 f.update({revision:6});await tick();assert.equal(f.panel().open,false);assert.equal(f.query().value,'');
 assert.equal(document.activeElement,f.outside);
});

test('don’t transfer a query between projects, sessions, rounds, recovery or a new source policy',async t=>{
 const f=fixture(t);let revision=4;
 const nextPolicy=[
  {library_revision:2},{recovery_notice:'EXPLORATION_INTERRUPTED'},
  {state:'review'},{round:2},{session_id:'other-session'},{project_id:'other-project'}
 ];
 for(const patch of nextPolicy){
  f.update({revision:++revision});f.gal.openLibrary();await f.start();
  f.update({revision:++revision,...patch});await tick();
  if(!f.panel())f.gal.openLibrary();
  assert.equal(f.panel().open,false,Object.keys(patch)[0]);
  assert.equal(f.query().value,'');assert.deepEqual(f.panel().querySelectorAll('select').map(el=>el.value),['','','']);
 }
 assert.ok(f.calls.every(x=>x==='list'));
});

test('refuses to replay an invalid facet or off-screen editorial view',async t=>{
 const f=fixture(t);f.update();f.gal.openLibrary();await f.start();
 f.panel().querySelectorAll('select')[2].value='layout.nonexistent';
 f.update({revision:5});await tick();assert.equal(f.panel().open,false);assert.equal(f.query().value,'');
 await f.start();f.panel().hidden=true;f.update({revision:6});await tick();
 assert.equal(f.panel().open,false);assert.equal(f.query().value,'');
});

test('a same-revision notification is not considered identical if its context changed',async t=>{
 const f=fixture(t);f.update();f.gal.openLibrary();await f.start();
 f.update({round:2});await tick();assert.equal(f.panel(),undefined);
 f.gal.openLibrary();await tick();assert.equal(f.panel().open,false);assert.equal(f.query().value,'');
});
