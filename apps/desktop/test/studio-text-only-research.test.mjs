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
 reset(){}
 async decode(){assert.fail('this receipt does not read media');}
}

function fixture(t,{deferAction=false}={}){
 const el=(...args)=>{const e=new Element(...args);e.classList={add(){}};return e;};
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
 const update=(patch={},key)=>{const d={...base,...patch};gal.render(key??JSON.stringify([d.project_id,d.session_id]),d,request,()=>{},async()=>assert.fail('no library RPC'),()=>live);};
 const find=label=>root.querySelectorAll('button').find(b=>b.getAttribute('aria-label')===label);
 return {root,sent,dialogs,errors,update,find,flush,invalidate:()=>gal.clearLibraryCriterion(),setLive:value=>{live=value;}};
}


const source=Object.freeze({
 id:'ref-layout',role:'inspiration',image_id:'ref-layout.png',sha256:'a'.repeat(64),
 criterion:'Separare disponibilità e crediti',limits:'Consultazione locale',matched:['behavior'],
});
const saved=(id,optional={})=>({id,question:'Ricerca '+id,sources:[source],query:{behavior:'confronto'},...optional});
const card=(f,id)=>{
 const items=[...f.root.tree()].filter(n=>n.className==='folio-study'&&n.querySelector('h3')?.textContent==='Ricerca '+id);
 assert.equal(items.length,1,id); return items[0];
};
const noteOn=node=>[...node.tree()].find(n=>/^Ricerca solo testo\./.test(n.textContent));
const composeOn=node=>[...node.tree()].find(n=>n.getAttribute('aria-label')==='Componi questo studio');
const noActions=f=>{assert.deepEqual(f.sent,[]);assert.deepEqual(f.dialogs,[]);assert.deepEqual(f.errors,[]);};

test('a saved text-only study explains the absence of both images in context and Compose, without opening anything',t=>{
 const f=fixture(t);
 f.update({studies:[saved('testo',{text_only:true}),saved('visiva',{text_only:false})]});
 const text=card(f,'testo'),visual=card(f,'visiva'),note=noteOn(text);
 noActions(f);
 assert.ok(!composeOn(text));assert.ok(composeOn(visual));assert.equal(noteOn(visual),undefined);
 assert.ok(note,'saved true record needs an explicit scope');
 assert.equal(note.tag,'p');assert.equal(note.parent,text);
 assert.equal(text.children[0].tag,'h3');assert.equal(text.children[1],note);
 assert.equal(note.getAttribute('aria-live'),undefined);
 assert.match(note.textContent,/Il contesto di questo studio non include immagini/);
 assert.match(note.textContent,/Per comporre serve uno studio visivo/);
 assert.doesNotMatch(note.textContent,/mai|verificat[oa]|approvat[oa]/i);
 assert.ok([...text.tree()].some(n=>n.textContent==='Provenienza e diritti'));
 assert.equal([...text.tree()].filter(n=>n.tag==='img').length,0);
});

test('legacy absent and malformed flags are not promoted to known text-only modes',t=>{
 const f=fixture(t);
 f.update({studies:[saved('legacy'),saved('stringa',{text_only:'true'}),saved('numero',{text_only:1})]});
 for(const type of ['legacy','stringa','numero'])assert.equal(noteOn(card(f,type)),undefined);
 assert.ok(composeOn(card(f,'legacy')));assert.ok(!composeOn(card(f,'stringa')));assert.ok(!composeOn(card(f,'numero')));
 noActions(f);
});

test('the text-only label neither enables Compose nor alters the ordinary explicit confirmation and material gate',async t=>{
 const f=fixture(t),studies=[saved('testo',{text_only:true}),saved('visiva',{text_only:false})];
 f.update({required_materials:['photo'],missing_materials:['photo'],studies});
 assert.ok(!composeOn(card(f,'testo')));assert.equal(composeOn(card(f,'visiva')).disabled,true);
 noActions(f);
 f.update({required_materials:['photo'],missing_materials:[],studies});
 const ordinary=composeOn(card(f,'visiva'));
 assert.ok(ordinary);assert.equal(ordinary.disabled,undefined);
 assert.ok(!composeOn(card(f,'testo')));noActions(f);
 ordinary.dispatch('click');
 assert.equal(f.dialogs.length,1);
 assert.equal(f.sent.length,0,'opening a real visual form still does not submit');
});

test('a mismatched projection cannot display the new text-only assertion',t=>{
 const f=fixture(t),studies=[saved('testo',{text_only:true})];
 f.update({studies},JSON.stringify(['other-project','other-session']));
 assert.equal(noteOn(card(f,'testo')),undefined);noActions(f);
});

test('explicit refresh and same study id in another session render only the current record',t=>{
 const f=fixture(t);
 f.update({studies:[saved('ref',{text_only:true})]});
 const original=card(f,'ref');
 assert.ok(noteOn(original));
 f.update({revision:5,studies:[saved('ref',{text_only:true})]});
 assert.ok(noteOn(card(f,'ref')));
 assert.equal(original.isConnected,false);
 f.update({session_id:'other-session',revision:4,studies:[saved('ref',{text_only:false})]});
 const replaced=card(f,'ref');
 assert.equal(noteOn(replaced),undefined);assert.ok(composeOn(replaced));noActions(f);
});
