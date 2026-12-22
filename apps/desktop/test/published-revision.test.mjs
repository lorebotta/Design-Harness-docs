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

function fixture(t,request,options={}){
 const el=(...args)=>{const x=new Element(...args);if(x.tag==='img'&&options.decode)x.decode=async()=>options.decode(x);return x;},btn=(label,fn,cls)=>{const b=el('button',cls,label);b.addEventListener('click',fn);return b;};
 const field=(title,name,type,value,{items=[]}={})=>{
  const a=el('label'),x=el(type==='select'?'select':'input');x.value=value;
  for(const [key,label] of items){const o=el('option','',label);o.value=key;x.append(o);}a.append(x);return a;
 };
 const savedDocument=globalThis.document,savedObserver=globalThis.IntersectionObserver;
 t.after(()=>{globalThis.document=savedDocument;globalThis.IntersectionObserver=savedObserver;});
 const body=el('body'),head=el('head'),root=el('main'),nav=el('button'),outside=el('button');body.append(root,nav,outside);
 globalThis.document={head,querySelector:s=>s==='#library-open'?nav:null,getElementById:id=>[...head.tree()].find(n=>n.id===id)??null,
  createElement:n=>new Element(n),createElementNS:(_,n)=>new Element(n)};
 let observed;const visibleThumbnails=async()=>{
  observed?.emit();await tick();await tick();
 };
 globalThis.IntersectionObserver=class{
  constructor(fn){this.fn=fn;this.targets=new Set();observed=this;}
  observe(target){if(options.observeThumbnails)this.targets.add(target);}
  unobserve(target){this.targets.delete(target);}
  disconnect(){this.targets.clear();}
  emit(){this.fn([...this.targets].map(target=>({target,isIntersecting:true})));}
 };
 const fail=()=>assert.fail('provider, mutation, extra action or unexpected panel');
 const gal=createGallery(root,{el,btn,show:options.show??fail,field,action:fail,toast:fail});
 const calls=[];
 const read=async q=>{calls.push(q.action);return options.read?options.read(q):{sources:[]};};
 const base={project_id:'project-fixture',session_id:'session-fixture',revision:4,round:1,state:'research',library_revision:1,
   brief:'Brief di collaudo',boards:[],studies:[],versions:[]};
 const update=(patch={})=>{const d={...base,...patch};gal.render(JSON.stringify([d.project_id,d.session_id]),d,request??fail,fail,read,()=>true);};
 const panel=()=>[...root.tree()].find(n=>n.className==='pc-section');
 const advanced=()=>[...panel().tree()].find(n=>n.className==='pc-filter-options');
 const rows=()=>panel().querySelectorAll('h3').map(n=>n.textContent);
 const query=()=>panel().querySelector('input');
 const selectByLabel=title=>panel().querySelectorAll('label').find(n=>n.textContent===title)?.querySelector('select');
 const start=async()=>{
  panel().open=true;panel().dispatch('toggle');await tick();
  advanced().open=true;
  selectByLabel('Settore').value='sector.creative.tools';selectByLabel('Aspetto da osservare').value='layout.workspace';
  query().value='workspace';panel().querySelector('form').dispatch('submit',{preventDefault(){}});await tick();
  assert.deepEqual(rows(),['Godot Engine','LUMEN RAW']);
  query().value='bozza di collaudo non applicata';query().focus();
 };
 return {gal,update,panel,advanced,query,start,rows,root,outside,calls,visibleThumbnails};
}

test('retains the open editorial filters, draft vs applied and focus only across a normal same-scope revision',async t=>{
 const f=fixture(t);f.update();f.gal.openLibrary();await f.start();
 const old=f.panel();f.update();assert.equal(f.panel(),old);assert.equal(document.activeElement,f.query());await tick();
 f.update({revision:5});await tick();assert.notEqual(f.panel(),old);
 assert.equal(f.panel().open,true);assert.equal(f.advanced().open,true);assert.deepEqual(f.rows(),['Godot Engine','LUMEN RAW']);
 assert.deepEqual(f.panel().querySelectorAll('select').map(el=>el.value),['','sector.creative.tools','','','layout.workspace']);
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
  assert.equal(f.query().value,'');assert.deepEqual(f.panel().querySelectorAll('select').map(el=>el.value),['','','','','']);
 }
 assert.ok(f.calls.every(x=>x==='list'));
});

test('refuses to replay an invalid facet or off-screen editorial view',async t=>{
 const f=fixture(t);f.update();f.gal.openLibrary();await f.start();
 facet(f,'Aspetto da osservare').value='layout.nonexistent';
 f.update({revision:5});await tick();assert.equal(f.panel().open,false);assert.equal(f.query().value,'');
 await f.start();f.panel().hidden=true;f.update({revision:6});await tick();
 assert.equal(f.panel().open,false);assert.equal(f.query().value,'');
});

test('a same-revision notification is not considered identical if its context changed',async t=>{
 const f=fixture(t);f.update();f.gal.openLibrary();await f.start();
 f.update({round:2});await tick();assert.equal(f.panel(),undefined);
 f.gal.openLibrary();await tick();assert.equal(f.panel().open,false);assert.equal(f.query().value,'');
});


// Exercise the real gallery renderer on the public studio.get projection. Images
// are intentionally unreadable in this Node DOM double; no other call is allowed.
test('a reopened gallery explains only the recorded delegation outcome for its current series',async t=>{
 const actions=[];
 const f=fixture(t,async q=>{actions.push(q.action);throw Error('No image in this fixture');});
 const boards=['a','b'].map((id,i)=>({id,title:'Tavola '+id,notes:[],frames:Object.fromEntries(
  ['desktop','mobile','interior','interaction'].map((k,j)=>[k,{sha256:(1+4*i+j).toString().repeat(64),width:480,height:320}]))}));
 let rev=4;
 const render=patch=>f.update({boards,state:'gallery',revision:rev++,...patch});
 const notice=()=>f.root.querySelectorAll('p').find(n=>/^Delega: /.test(n.textContent));
 f.outside.focus();
 render({delegation_attempted:true,delegation_reason:'DELEGATION_REVOKED'});
 assert.match(notice().textContent,/revocata/i,'the first read after reopening is enough');
 const choices=()=>f.root.querySelectorAll('button').map(n=>n.getAttribute('aria-label')).filter(x=>x?.startsWith('Scegli '));
 render({});assert.equal(notice(),undefined);const manual=choices();assert.equal(manual.length,2);
 render({delegation_armed:true,delegation_attempted:false});assert.equal(notice(),undefined);
 const cases=[
  ['DELEGATION_NO_UNIQUE_PASS',/un’unica direzione/i],
  ['DELEGATION_EVIDENCE_INCOMPLETE',/verifiche incomplete/i],
  ['DELEGATION_REVOKED',/revocata/i],
  ['DELEGATION_ENVIRONMENT_CHANGED',/ambiente di verifica è cambiato/i],
  ['DELEGATION_CONTEXT_CHANGED',/contesto del confronto è cambiato/i],
  ['DELEGATION_FINAL_RESERVE_UNAVAILABLE',/tempo riservato/i]
 ];
 for(const [reason,why] of cases){
  const doc={delegation_attempted:true,delegation_reason:reason};
  render(doc);const n=notice();assert.ok(n,reason);assert.match(n.textContent,why);
  assert.deepEqual(choices(),manual);assert.match(n.textContent,/scelta resta a te/i);assert.equal(n.getAttribute('role'),undefined);
  assert.equal(n.getAttribute('aria-live'),undefined);
  f.update({boards,state:'gallery',revision:rev-1,...doc});assert.equal(notice(),n,'an unchanged poll must leave the notice alone');
 }
 for(const reason of [null,'DO_NOT_DISPLAY','constructor']){
  render({delegation_attempted:true,delegation_reason:reason});assert.match(notice().textContent,/esito non è confermato/i);
  assert.doesNotMatch(notice().textContent,/revocata|parità|in corso|DO_NOT_DISPLAY|constructor/i);
 }
 render({delegation_attempted:true,delegation_reason:'DELEGATION_REVOKED',state:'selected',chosen:'b'});assert.equal(notice(),undefined);
 render({delegation_reason:'DELEGATION_REVOKED',delegation_attempted:false});assert.equal(notice(),undefined);
 for(const scope of [{round:2},{session_id:'other-s'},{project_id:'other-p'}]){
  render({delegation_attempted:true,delegation_reason:'DELEGATION_REVOKED'});assert.ok(notice());
  render(scope);assert.equal(notice(),undefined);
 }
 await tick();assert.ok(actions.length>0);assert.deepEqual([...new Set(actions)],['picture']);
 assert.equal(document.activeElement,f.outside);assert.deepEqual(f.calls,[]);
});

test('changing category, sector or aspect refines only the submitted search, never an unfinished draft',async t=>{
 const f=fixture(t);f.update();f.gal.openLibrary();
 const show=async()=>{f.panel().open=true;f.panel().dispatch('toggle');await tick();};
 const submit=async()=>{f.panel().querySelector('form').dispatch('submit',{preventDefault(){}});await tick();};
 const select=(title,value)=>setFacet(f,title,value);
 const status=()=>[...f.panel().tree()].find(n=>n.className==='pc-status').textContent;
 const sourceCalls=globalThis.fetch;t.after(()=>{globalThis.fetch=sourceCalls;});globalThis.fetch=()=>assert.fail('search must stay local');
 await show();assert.equal(f.query().value,'');assert.equal(f.rows().length,captures.length); // The placeholder is not a filter.
 const civic=captures.filter(e=>e.category==='publicData').map(e=>e.title);
 f.query().value='dati pubblici';await submit();assert.deepEqual(f.rows(),civic);
 f.query().value='   ';await select('Dove si usa','surface.web');assert.deepEqual(f.rows(),civic);assert.equal(f.query().value,'   ');
 f.query().value='비공개 메모';await select('Settore','sector.civic');assert.deepEqual(f.rows(),civic);
 await select('Mostra categoria','publicData');assert.deepEqual(f.rows(),civic);assert.equal(f.query().value,'비공개 메모');
 await submit();assert.deepEqual(f.rows(),[]);assert.match(status(),/Nessuna schermata corrisponde/);
 assert.ok(status().includes(String(captures.length)));assert.match(status(),/locale/i);assert.match(status(),/azzera/i);assert.ok(!status().includes('비공개'));
 f.query().value='public data';f.query().focus();f.update({revision:5});await tick();
 assert.deepEqual(f.rows(),[]);assert.equal(f.query().value,'public data');assert.equal(document.activeElement,f.query());
 await submit();assert.deepEqual(f.rows(),civic);
 const clear=f.panel().querySelectorAll('button').find(n=>n.textContent==='Azzera filtri');clear.dispatch('click');await tick();
 assert.equal(f.query().value,'');assert.equal(document.activeElement,f.query());assert.equal(f.rows().length,captures.length);
 assert.deepEqual(f.calls,['list','list']);assert.equal(f.panel().querySelectorAll('a').length,0);
});

const facet=(f,title)=>{
 const label=f.panel().querySelectorAll('label').find(n=>n.textContent===title);
 assert.ok(label,'missing labelled control: '+title);
 return label.querySelector('select');
};
async function setFacet(f,title,value){
 const control=facet(f,title);
 assert.ok(control.options.some(o=>o.value===value),'missing option: '+title+' '+value);
 control.value=value;control.focus();control.dispatch('change');await tick();
 assert.equal(document.activeElement,control,'refinement must not move focus into results');
}
async function openPublished(f){
 f.gal.openLibrary();f.panel().open=true;f.panel().dispatch('toggle');await tick();f.advanced().open=true;
}

test('published reader intersects task, place and aspect on one exact pictured state, not the whole sector',async t=>{
 const f=fixture(t);f.update();await openPublished(f);
 const previousFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=previousFetch;});globalThis.fetch=()=>assert.fail('local references must not be sent');
 const task='Compito dell’utente',place='Dove si usa',aspect='Aspetto da osservare';
 assert.ok(!facet(f,aspect).options.some(o=>/^(surface|task|motion)\./.test(o.value)));
 assert.ok(!facet(f,place).options.some(o=>o.value==='surface.mobile'));
 await setFacet(f,'Settore','sector.sport.courts');
 await setFacet(f,task,'task.choose-slot');await setFacet(f,place,'surface.web');
 await setFacet(f,aspect,'component.calendar');
 assert.deepEqual(f.rows(),['Odoo Appointments']);
 assert.deepEqual(f.panel().querySelectorAll('img').map(img=>img.src),['/published/odoo-tennis-resource-slot.png']);
 f.query().value='private unfinished text';await setFacet(f,place,'surface.tv');
 assert.deepEqual(f.rows(),[]);assert.equal(f.panel().querySelectorAll('img').length,0);
 const notice=[...f.panel().tree()].find(n=>n.className==='pc-status');
 assert.match(notice.textContent,/Nessuna schermata/);
 assert.match(notice.textContent,/filtro/i);assert.ok(!notice.textContent.includes(f.query().value));
 f.update({revision:5});await tick();assert.equal(f.panel().open,true);
 assert.equal(f.query().value,'private unfinished text');assert.deepEqual(f.rows(),[]);
 assert.equal(facet(f,task).value,'task.choose-slot');assert.equal(facet(f,aspect).value,'component.calendar');
 assert.equal(document.activeElement,facet(f,place));
 await setFacet(f,place,'surface.web');assert.deepEqual(f.rows(),['Odoo Appointments']);
 f.panel().querySelectorAll('button').find(b=>b.textContent==='Azzera filtri').dispatch('click');await tick();
 assert.equal(document.activeElement,f.query());assert.equal(f.query().value,'');assert.equal(f.rows().length,captures.length);
 assert.ok(f.panel().querySelectorAll('select').every(s=>s.value===''));
 await setFacet(f,'Settore','sector.civic');await setFacet(f,task,'task.compare');await setFacet(f,aspect,'layout.table');
 assert.deepEqual(f.rows(),['Pulse']);
 assert.equal(f.panel().querySelectorAll('a').length,0);assert.deepEqual(f.calls,['list','list']);
});

test('returning from editorial filters leaves generated direction choices alone',async t=>{
 const requests=[];const f=fixture(t,async q=>{requests.push(q.action);throw Error('No board PNG in this fixture');});
 const boards=['uno','due'].map((id,i)=>({id,title:'Tavola '+id,notes:[],frames:Object.fromEntries(
   ['desktop','mobile','interior','interaction'].map((k,j)=>[k,{sha256:(1+4*i+j).toString().repeat(64),width:480,height:320}]))}));
 const choices=()=>f.root.querySelectorAll('button').map(b=>b.getAttribute('aria-label')).filter(s=>s?.startsWith('Scegli '));
 f.update({boards,state:'gallery'});await tick();const before=choices();assert.equal(before.length,2);
 await openPublished(f);await setFacet(f,'Compito dell’utente','task.choose-slot');await setFacet(f,'Dove si usa','surface.web');
 assert.deepEqual(f.rows(),['Odoo Appointments']);
 f.root.querySelectorAll('button').find(b=>b.getAttribute('aria-label')==='Torna al lavoro').dispatch('click');await tick();
 assert.equal(f.panel(),undefined);assert.deepEqual(choices(),before);assert.equal(document.activeElement,f.root);
 assert.ok(requests.every(action=>action==='picture'));assert.deepEqual(f.calls,['list']);
 await openPublished(f);assert.ok(f.panel().querySelectorAll('select').every(s=>s.value===''));
});


test('the ordinary Library lets this user compare the slot criterion locally, without creating or transferring a reference',async t=>{
 const f=fixture(t);
 const brief='Brief fittizio: una richiesta non vale come prenotazione.';
 f.update({brief});f.gal.openLibrary();await tick();
 const find=()=>[...f.root.tree()].find(n=>n.className==='library-local-note');
 const text=()=>[...(find()?.tree()??[])].map(n=>n.textContent).join(' ');
 const priorFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=priorFetch;});globalThis.fetch=()=>assert.fail('the local criterion made a request');
 const open=()=>{const p=find();p.open=true;p.dispatch('toggle');return p;};
 const pick=value=>{const s=find().querySelector('select');assert.ok(s.options.some(o=>o.value===value));s.value=value;s.dispatch('change');};
 const button=label=>find().querySelectorAll('button').find(n=>n.getAttribute('aria-label')===label);
 const compare=()=>button('Confronta col brief in locale').dispatch('click');
 open();
 assert.doesNotMatch(text(),/Brief fittizio|Odoo Appointments/);
 pick('slot-vs-booking');
 assert.doesNotMatch(text(),/Brief fittizio|Odoo Appointments/);
 await compare();
 assert.match(text(),/Brief fittizio.*Odoo Appointments.*manuale 19\.0.*mostra giorno, orario e fuso.*prossimo passo.*non mostra incasso/);
 assert.equal(find().querySelectorAll('img').length,0);assert.equal(find().querySelectorAll('a').length,0);
 const hide=button('Nascondi il confronto');hide.dispatch('click');
 assert.doesNotMatch(text(),/Brief fittizio|Odoo Appointments/);
 assert.equal(document.activeElement,button('Confronta col brief in locale'));
 pick('empty-editor');await compare();assert.match(text(),/Godot Engine/);assert.doesNotMatch(text(),/Odoo Appointments/);
 const n=find();n.open=false;n.dispatch('toggle');await compare();open();
 assert.doesNotMatch(text(),/Brief fittizio|Godot Engine/);
 f.update({session_id:'other-session',brief:'Altro brief',revision:5});await tick();f.gal.openLibrary();await tick();open();
 assert.doesNotMatch(text(),/Brief fittizio|Altro brief|Odoo Appointments|Godot Engine/);
 assert.ok(f.calls.length>0&&f.calls.every(x=>x==='list'));
});


const localRow=(id,role,permissions,more={})=>({id,role,permissions,sha256:id[0].repeat(64),title:id,task:'Leggere il totale',...more});
const studyFlags={local:true,index:true,vision:true,external:false};
function projectLibrary(f){
 return {
  filters:()=>[...f.root.tree()].find(n=>n.className==='library-project-filters'),
  rows:()=>[...f.root.tree()].find(n=>n.className==='library-list'),
  actions:()=>f.root.querySelectorAll('button'),
  search:()=>[...f.root.tree()].find(n=>n.className==='library-search'),
  captions:()=>[...f.root.tree()].filter(n=>n.className==='library-caption')
 };
}
const tags=x=>[...x.tree()].map(e=>e.textContent).join(' ');
function changePrivateFilter(f,which,value){
 const field=projectLibrary(f).filters()?.querySelectorAll('select')[which];
 assert.ok(field,'missing project reference filter');
 assert.ok(field.options.some(o=>o.value===value),'missing filter value '+value);
 field.value=value;field.focus();field.dispatch('change');assert.equal(document.activeElement,field);
}

test('project references filter by actual roles and local analysis permissions while preserving order of chosen entries',async t=>{
 const a=localRow('a-foto','asset',studyFlags,{material:{kind:'photo',website:true,codex_vision:false}});
 const b=localRow('b-sola-lettura','asset',studyFlags,{material:{kind:'photo',website:false}});
 const c=localRow('c-ispirazione','inspiration',studyFlags);
 const d=localRow('d-incerta','approved_mockup',{...studyFlags,vision:undefined});
 const e=localRow('e-non-visibile','holdout',studyFlags);
 const g=localRow('f-senza-locale','asset',{...studyFlags,local:false});
 const sent=[],dialogs=[];
 const f=fixture(t,async q=>sent.push(q),{
  read:async q=>q.action==='list'?{sources:[a,b,c,d,e,g]}:{matches:[{id:a.id,sha256:a.sha256},{id:b.id,sha256:b.sha256}]},
  show:(...args)=>{dialogs.push(args);}
 });
 const shelf=projectLibrary(f);
 const headings=()=>shelf.rows().querySelectorAll('h2').map(x=>x.textContent);
 const click=label=>shelf.actions().find(b=>b.getAttribute('aria-label')===label)?.dispatch('click');
 f.update();await openPublished(f);
 assert.equal(f.rows().length,captures.length);assert.deepEqual(headings(),[a.id,b.id,c.id,d.id]);
 assert.match(tags(shelf.captions()[1]),/Sola consultazione locale.*Sito/);
 assert.match(tags(shelf.captions()[3]),/Permessi non verificabili/);
 changePrivateFilter(f,0,'inspiration');assert.deepEqual(headings(),[c.id]);click('Seleziona '+c.id);
 changePrivateFilter(f,0,'asset');changePrivateFilter(f,1,'recorded');assert.deepEqual(headings(),[a.id]);click('Seleziona '+a.id);
 changePrivateFilter(f,1,'consult');assert.deepEqual(headings(),[b.id]);assert.equal(click('Seleziona '+b.id),undefined);
 assert.ok(shelf.actions().find(b=>b.getAttribute('aria-label')==='Studia selezione'&&!b.hidden));
 const search=shelf.search();search.querySelector('input').value='totale';await search.onsubmit({preventDefault(){}});
 assert.deepEqual(headings(),[]);assert.match(tags(shelf.rows()),/Azzera la ricerca per vedere i riferimenti in sola consultazione/);
 changePrivateFilter(f,1,'recorded');assert.deepEqual(headings(),[a.id]);
 assert.equal(f.rows().length,captures.length);
 click('Studia selezione');assert.equal(dialogs.length,1);
 const confirm=dialogs[0][3];
 await confirm({question:'Qual è il totale?',query:'totale',dimension:'task'});
 assert.deepEqual(sent,[{action:'research',question:'Qual è il totale?',query:{task:'totale'},methods:[],source_ids:[c.id,a.id],revision:4}]);
 assert.deepEqual(f.calls,['list','search']);
});

test('project reference filters and pending authorization never outlive a removed row or changed context',async t=>{
 const a=localRow('a-vecchia','asset',studyFlags,{material:{kind:'photo',website:true}});
 const b=localRow('b-nuova','inspiration',{...studyFlags,vision:false});
 const dialogs=[],sent=[];let rows=[a];
 const f=fixture(t,async q=>sent.push(q),{
  read:async q=>{assert.equal(q.action,'list');return {sources:rows};},show:(...args)=>dialogs.push(args)
 });
 const shelf=projectLibrary(f);
 const click=label=>shelf.actions().find(b=>b.getAttribute('aria-label')===label)?.dispatch('click');
 f.update();f.gal.openLibrary();await tick();
 changePrivateFilter(f,0,'asset');click('Seleziona '+a.id);click('Studia selezione');
 assert.equal(dialogs.length,1);
 rows=[b];await click('Aggiorna');await tick();
 assert.doesNotMatch(tags(shelf.rows()),/a-vecchia/);
 changePrivateFilter(f,0,'inspiration');assert.match(tags(shelf.rows()),/b-nuova.*Sola consultazione locale/);
 assert.equal(click('Seleziona '+b.id),undefined);
 await assert.rejects(async()=>dialogs[0][3]({question:'Una domanda',query:'totale',dimension:'task'}),/riferimenti.*cambiat/i);
 f.update({project_id:'secondo',session_id:'seconda',round:2,revision:5,recovery_notice:'UNAVAILABLE'});f.gal.openLibrary();await tick();
 assert.deepEqual(shelf.filters().querySelectorAll('select').map(el=>el.value),['','']);
 assert.equal(shelf.search(),undefined);
 assert.equal(click('Studia selezione'),undefined);
 assert.match(tags(shelf.rows()),/b-nuova.*Sola consultazione locale/);
 assert.deepEqual(sent,[]);
});


test('refinement reuses only thumbnails from the current List, without repeating picture or decode',async t=>{
 const a=localRow('a-crop','asset',studyFlags),b=localRow('b-ispirazione','inspiration',studyFlags);
 let reads=[],decodes=[];
 const f=fixture(t,undefined,{
  observeThumbnails:true,decode:img=>{decodes.push(img.alt);},read:async q=>{
   if(q.action==='list')return {sources:[a,b]};
   if(q.action==='picture'){const row=[a,b].find(r=>r.id===q.id);reads.push(q.id);return {sha256:row.sha256,png:'fixture-pixels'};}
   if(q.action==='search')return {matches:[{id:a.id,sha256:a.sha256}]};
   assert.fail('Unexpected library action '+q.action);
  }
 });
 const shelf=projectLibrary(f);
 const click=label=>shelf.actions().find(b=>b.getAttribute('aria-label')===label)?.dispatch('click');
 f.update();f.gal.openLibrary();await tick();
 await f.visibleThumbnails();
 assert.deepEqual(reads,[a.id,b.id]);assert.deepEqual(decodes,[a.id,b.id]);
 changePrivateFilter(f,0,'asset');await f.visibleThumbnails();
 changePrivateFilter(f,0,'');await f.visibleThumbnails();
 assert.deepEqual(reads,[a.id,b.id],'refinement must not refetch the already decoded pictures');
 assert.deepEqual(decodes,[a.id,b.id],'refinement must not re-decode the already decoded pictures');
 assert.equal(shelf.rows().querySelectorAll('img').length,2);
 await click('Aggiorna');await tick();await f.visibleThumbnails();
 assert.deepEqual(reads,[a.id,b.id,a.id,b.id]);
 assert.deepEqual(decodes,[a.id,b.id,a.id,b.id]);
 assert.deepEqual(f.calls,['list','picture','picture','list','picture','picture']);
 shelf.search().querySelector('input').value='totale';await shelf.search().onsubmit({preventDefault(){}});
 await f.visibleThumbnails();
 assert.deepEqual(reads,[a.id,b.id,a.id,b.id,a.id],'new indexed result must revalidate picture');
 click('Azzera la ricerca');await f.visibleThumbnails();
 assert.deepEqual(reads,[a.id,b.id,a.id,b.id,a.id,a.id,b.id],'cleared query must not reuse indexed result context');
});
