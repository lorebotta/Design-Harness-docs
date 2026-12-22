import assert from 'node:assert/strict';
import test from 'node:test';
import {createGallery} from '../public/gallery.js';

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
 matches(s){return s==='[aria-label]'?Object.hasOwn(this.attrs,'aria-label'):this.tag===s;}
 closest(){return null;}
 querySelectorAll(s){return [...this.tree()].slice(1).filter(x=>x.matches(s));}
 querySelector(s){return this.querySelectorAll(s)[0]??null;}
 addEventListener(k,f){this.handlers[k]=f;}
 dispatch(k,e){return this.handlers[k]?.(e);}
 setAttribute(k,v){this.attrs[k]=v;}
 removeAttribute(k){delete this.attrs[k];}
 getAttribute(k){return this.attrs[k];}
 focus(){document.activeElement=this;}
 remove(){
  if(!this.parent)return;
  this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;
 }
 showModal(){this.open=true;}
 close(){this.open=false;this.onclose?.();}
 cloneNode(){const n=new Element(this.tag);n.src=this.src;n.alt=this.alt;n.style={};n.classList={toggle(){}};return n;}
 reset(){}
 async decode(){
  const p=this.src?.split(',')[1];
  if(p==='broken')throw Error('fixture malformed image');
  this.complete=true;
  this.naturalWidth=p==='huge'?8193:480;
  this.naturalHeight=320;
 }
}

function fixture(t,{deferAction=false,read}={}){
 const el=(...args)=>{const e=new Element(...args);e.classList={add(){},toggle(){}};e.style={};return e;};
 const btn=(label,fn,cls)=>{const b=el('button',cls,label);b.addEventListener('click',fn);return b;};
 const field=(title,name,type,value,{items=[]}={})=>{
  const label=el('label');label.append(el('span','',title));
  const input=el(type==='select'?'select':'input');input.name=name;input.value=value;
  input.validity={valid:true};input.valueAsNumber=+value;
  for(const [key,text] of items){const o=el('option','',text);o.value=key;input.append(o);}
  label.append(input);return label;
 };
 const previous=globalThis.document; t.after(()=>{globalThis.document=previous;});
 const root=el('body');globalThis.document={activeElement:null,createElement:n=>new Element(n),createElementNS:(_,n)=>new Element(n)};
 const sent=[],dialogs=[],errors=[];
 const request=async command=>{sent.push(command);};
 const actions=[];
 const invoke=async fn=>{try{await fn();}catch(e){errors.push(e.message);}};
 const action=fn=>deferAction?actions.push(fn):invoke(fn);
 const flush=()=>invoke(actions.shift());
 const gal=createGallery(root,{el,btn,show:(...args)=>{dialogs.push(args);},field,action,toast:msg=>errors.push(msg)});
 const base={project_id:'project',session_id:'session',revision:4,round:1,state:'research',library_revision:1,history:[],
   brief:'Brief di collaudo',boards:[],studies:[],versions:[]};
 let live=true;
 const update=(patch={},key)=>{const d={...base,...patch};gal.render(key??JSON.stringify([d.project_id,d.session_id]),d,request,()=>{},read,()=>live);};
 const find=label=>root.querySelectorAll('button').find(b=>b.getAttribute('aria-label')===label);
 return {root,sent,dialogs,errors,update,find,flush,invalidate:()=>gal.clearLibraryCriterion(),setLive:value=>{live=value;}};
}


const hex=s=>s.repeat(64);
const fixtureSource=Object.freeze({
 id:'ref-layout',role:'inspiration',image_id:'ref-layout.png',sha256:hex('a'),
 criterion:'Separare disponibilità e crediti',limits:'Consultazione locale',matched:['behavior'],
});
const actual=Object.freeze({...fixtureSource,client:'project',origin:'Catalogo sintetico',permissions:{local:true,external:false,index:true,vision:true}});
const stored=(id='one',source=fixtureSource,writable={})=>({id,question:'Ricerca '+id,sources:[source],query:{behavior:'confronto'},text_only:false,...writable});
const deferred=()=>{let resolve;const promise=new Promise(ok=>{resolve=ok;});return {promise,resolve};};
const tick=()=>new Promise(ok=>setImmediate(ok));
const inspect=f=>f.root.querySelectorAll('button').find(n=>/^Esamina riferimento salvato · /.test(n.getAttribute('aria-label')||''));
const modal=f=>f.root.querySelector('dialog');
const findDetails=f=>f.root.querySelectorAll('details').find(e=>e.querySelector('summary')?.textContent==='Provenienza e diritti');
function panel(t,{lists=[],picture={sha256:hex('a'),png:'fixture-pixels'}}={}){
 const sequence=[...lists],requests=[];
 const f=fixture(t,{read:async (command,stillOpen)=>{
  requests.push(command);
  assert.ok(['list','picture'].includes(command.action),'local evidence only');
  if(command.action==='picture')return picture;
  const rows=sequence.length?sequence.shift():[actual];
  const result={sources:await rows};
  return typeof stillOpen==='function'&&!stillOpen()?null:result;
 }});
 return {f,requests,sequence,async open(){const box=findDetails(f);assert.ok(box);box.open=true;await box.ontoggle();return box;},
  async run(){const button=inspect(f);assert.ok(button);await button.dispatch('click');},
  close(box){box.open=false;return box.ontoggle();},
  noWork(){assert.deepEqual(f.sent,[]);assert.deepEqual(f.dialogs,[]);}};
}
const list={action:'list'},picture={action:'picture',id:fixtureSource.id};

test('a visual study allows one explicit private retrieval of its exact saved reference',async t=>{
 const x=panel(t);x.f.update({studies:[stored()]});assert.deepEqual(x.requests,[]);
 const d=await x.open();
 assert.deepEqual(x.requests,[list]);
 assert.ok([...d.tree()].some(n=>n.textContent==='Origine · Catalogo sintetico'));
 const c=inspect(x.f);assert.ok(c);
 assert.equal(c.getAttribute('aria-haspopup'),'dialog');
 assert.equal(modal(x.f),null);
 await x.run();assert.deepEqual(x.requests,[list,list,picture,list]);x.noWork();
 const dialog=modal(x.f);assert.ok(dialog?.open);
 assert.match(dialog.getAttribute('aria-label'),/Riferimento dello studio/);
 const images=dialog.querySelectorAll('img');assert.equal(images.length,1);
 assert.equal(images[0].src,'data:image/png;base64,fixture-pixels');
 assert.equal(images[0].alt,dialog.getAttribute('aria-label'));
 assert.match(document.activeElement.className,/folio-scroll/);
});

test('older, malformed and explicitly text-only studies never expose a picture action',async t=>{
 const x=panel(t);
 for(const [rev,value] of [[5,true],[6,null],[7,undefined],[8,'false']]){
  x.f.update({revision:rev,studies:[stored('one',fixtureSource,{text_only:value})]});
  await x.open();assert.equal(inspect(x.f),undefined);assert.equal(modal(x.f),null);
 }
 assert.deepEqual(x.requests,[list,list,list,list]);x.noWork();
});

test('legacy saved IMG missing or mismatched cannot authorize image lookup just because ID/digest coincide',async t=>{
 const x=panel(t);
 for(const [rev,source] of [[5,{...fixtureSource,image_id:undefined}],[6,{...fixtureSource,image_id:'other.png'}]]){
  x.f.update({revision:rev,studies:[stored('one',source)]});await x.open();assert.equal(inspect(x.f),undefined);
 }
 assert.deepEqual(x.requests,[list,list]);x.noWork();
});

test('a foreign client, non-local record, changed digest, ambiguous row or changed role cannot authorize Picture',async t=>{
 const x=panel(t,{lists:[
  [{...actual,client:'other'}],[{...actual,permissions:{local:false}}],
  [{...actual,sha256:hex('b')}],[actual,actual],[{...actual,role:'asset'}],[{...actual,origin:''}],
 ]});
 for(let revision=5;revision<=10;revision++){
  x.f.update({revision,studies:[stored()]});
  await x.open();assert.equal(inspect(x.f),undefined);
 }
 assert.deepEqual(x.requests,Array(6).fill(list));x.noWork();
});

test('missing inside historical scope forbids any new inspection; a new session does not get the old image',async t=>{
 const x=panel(t);
 x.f.update({studies:[stored()]},JSON.stringify(['other','other']));
 await x.open();assert.deepEqual(x.requests,[]);assert.equal(inspect(x.f),undefined);
 x.f.update({revision:5,studies:[stored(),stored()]});
 const both=x.f.root.querySelectorAll('details').filter(e=>e.querySelector('summary')?.textContent==='Provenienza e diritti');
 for(const d of both){d.open=true;await d.ontoggle();}
 assert.equal(inspect(x.f),undefined);assert.deepEqual(x.requests,[list,list]);x.noWork();
});

test('a fresh List stops when local permission or displayed origin changed before any bytes request',async t=>{
 for(const second of [[],[{...actual,permissions:{local:false}}],[{...actual,origin:'Different'}]]){
  const x=panel(t,{lists:[[actual],second]});
  x.f.update({studies:[stored()]});await x.open();await x.run();assert.deepEqual(x.requests,[list,list]);assert.equal(modal(x.f),null);
  assert.ok([...x.f.root.tree()].some(n=>/Immagine non consultabile/.test(n.textContent)));x.noWork();
 }
});

test('reply digest mismatch or a decode/out-of-bound image never installs a modal',async t=>{
 for(const reply of [{sha256:hex('c'),png:'fixture-pixels'},{sha256:hex('a'),png:'broken'},{sha256:hex('a'),png:'huge'}]){
  const x=panel(t,{picture:reply});x.f.update({studies:[stored()]});await x.open();await x.run();
  assert.deepEqual(x.requests,[list,list,picture]);assert.equal(modal(x.f),null);x.noWork();
 }
});

test('a holdout/permission-view change while reading prevents displaying the decoded image',async t=>{
 const x=panel(t,{lists:[[actual],[actual],[]]});
 x.f.update({studies:[stored()]});await x.open();await x.run();
 assert.deepEqual(x.requests,[list,list,picture,list]);assert.equal(modal(x.f),null);x.noWork();
});

test('the same click cannot duplicate a pending read and closing the section invalidates its late result',async t=>{
 const hold=deferred();
 const x=panel(t,{picture:hold.promise});x.f.update({studies:[stored()]});
 const d=await x.open(),trigger=inspect(x.f);assert.ok(trigger);
 const pending=trigger.dispatch('click');await tick();await trigger.dispatch('click');
 assert.deepEqual(x.requests,[list,list,picture]);await x.close(d);
 hold.resolve({sha256:hex('a'),png:'fixture-pixels'});await pending;
 assert.equal(modal(x.f),null);assert.deepEqual(x.requests,[list,list,picture]);x.noWork();
});

test('scope/revision redraw and focus moving away prevent a late local read opening another surface',async t=>{
 for(const mode of ['unowned','revision','focus']){
  const hold=deferred(),x=panel(t,{picture:hold.promise});
  x.f.update({studies:[stored()]});await x.open();
  const button=inspect(x.f);assert.ok(button);
  const old=button.dispatch('click');await tick();
  assert.deepEqual(x.requests,[list,list,picture]);
  if(mode==='unowned')x.f.setLive(false);
  if(mode==='revision')x.f.update({revision:5,studies:[stored()]});
  if(mode==='focus')x.f.root.focus();
  hold.resolve({sha256:hex('a'),png:'fixture-pixels'});await old;
  assert.equal(modal(x.f),null);assert.deepEqual(x.requests,[list,list,picture]);x.noWork();
 }
});

test('the previously displayed local image can still be inspected after withdrawal of remote vision only',async t=>{
 const both={...actual,material:{report_sha256:hex('b'),codex_vision:true}};
 const local={...actual,material:{report_sha256:hex('b'),codex_vision:false}};
 const x=panel(t,{lists:[[both],[local],[local]]});
 x.f.update({studies:[stored()]});await x.open();await x.run();
 assert.ok(modal(x.f));assert.deepEqual(x.requests,[list,list,picture,list]);x.noWork();
});
