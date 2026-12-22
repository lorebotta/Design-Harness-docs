import assert from 'node:assert/strict';
import test from 'node:test';
import {createGallery} from '../public/gallery.js';

// Exercise the exact gallery renderer exported by the app. A DOM/RPC decoder
// double allows accounting for real registered controls without running a browser,
// engine, database, provider, or image/render pipeline.
class Element {
 constructor(tag,cls='',str=''){
  Object.assign(this,{tag,className:cls,_text:str,children:[],handlers:{},attrs:{},dataset:{},
   open:false,hidden:false,value:'',parent:null,scrollTop:0});
 }
 get textContent(){return String(this._text)+this.children.map(n=>n instanceof Element?n.textContent:String(n)).join('');}
 set textContent(s){this._text=s;this.replaceChildren();}
 *tree(){yield this;for(const child of this.children)if(child instanceof Element)yield* child.tree();}
 append(...items){for(const i of items){if(i instanceof Element)i.parent=this;this.children.push(i);}}
 prepend(...items){for(const i of items){if(i instanceof Element)i.parent=this;this.children.unshift(...items);}}
 replaceChildren(...items){for(const child of this.children)if(child instanceof Element)child.parent=null;this.children=[];this.append(...items);}
 get lastChild(){return this.children.at(-1);}
 get isConnected(){return this.tag==='body'||!!this.parent?.isConnected;}
 contains(x){return [...this.tree()].includes(x);}
 matches(s){
  if(s==='[aria-label]')return Object.hasOwn(this.attrs,'aria-label');
  if(s==='article[data-board-id]')return this.tag==='article'&&!!this.dataset.boardId;
  if(s==='article[data-board-id] .folio-detail[open]')return this.open&&this.className==='folio-detail'&&!!this.closest('article[data-board-id]');
  if(s==='.folio-detail > summary')return this.tag==='summary'&&this.parent?.className==='folio-detail';
  if(s.startsWith('.'))return this.className.split(' ').includes(s.slice(1));
  return this.tag===s;
 }
 closest(s){for(let n=this;n;n=n.parent)if(n.matches(s))return n;return null;}
 querySelectorAll(s){return [...this.tree()].slice(1).filter(x=>x.matches(s));}
 querySelector(s){return this.querySelectorAll(s)[0]??null;}
 addEventListener(k,f){this.handlers[k]=f;}
 dispatch(k,e){return this.handlers[k]?.(e);}
 setAttribute(k,v){this.attrs[k]=v;}
 getAttribute(k){return this.attrs[k];}
 focus(){document.activeElement=this;}
 cloneNode(){return Object.assign(new Element(this.tag,this.className),{src:this.src});}
 async decode(){const raw=this.src.split(',')[1];assert.match(raw,/^\d+x\d+$/);[this.naturalWidth,this.naturalHeight]=raw.split('x').map(Number);this.complete=true;}
}
const tick=()=>new Promise(ok=>setImmediate(ok));
const h=k=>k.repeat(64);
const frame=(k)=>({sha256:h(k),width:480,height:320});
const board=(id,k,title='Tavola '+id)=>({id,title,study_id:'studioA',frames:{desktop:frame(k)},notes:[]});
const boards=[board('stable','1','Stampa ritmica'),board('variation','2','Riquadri')];
const capture=(k='4')=>({sha256:h(k),route:'/',state:'ready',viewport:'1440x900'});
const version=(id,board_id='stable',parent=null,captures=[capture()])=>({run_id:id,board_id,parent,sha256:h('3'),technical:'PASS',captures,checkpoints:[]});
const initial=version('base');
const viewKey=(d)=>JSON.stringify([d.project_id,d.session_id]);
const shape=(more={})=>({...{
 project_id:'p',session_id:'s',revision:4,round:2,state:'selected',
 brief:'Esempio fittizio',boards,studies:[],versions:[],chosen:'stable',delegation_attempted:false,
 delegation_armed:false,delegation_reason:null,library_revision:0,explorations:[],
},...more});
const delegated=(more={})=>shape({state:'review',selected_by:'system',delegation_attempted:true,versions:[initial],active_version:'base',...more});
const unchosen=more=>shape({state:'gallery',chosen:null,...more});
const actionName='Apri la cattura della versione iniziale';

function fixture(t,options={}){
 const oldDocument=globalThis.document; t.after(()=>{globalThis.document=oldDocument;});
 const el=(...args)=>new Element(...args);
 const btn=(label,fn,cls)=>{const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b;};
 const root=el('main'),outside=el('button'),body=el('body');body.append(root,outside);
 globalThis.document={activeElement:outside,createDocumentFragment:()=>el('fragment'),createTextNode:s=>s,createElement:n=>el(n)};
 const calls=[];let doc,owns=true;
 const noWrites=()=>assert.fail('an explainability action is not permitted to mutate, open a provider, dialog or unrelated panel');
 const gal=createGallery(root,{el,btn,show:noWrites,field:noWrites,action:noWrites,
  sessionDialog:noWrites,siteDialog:noWrites,toast:noWrites});
 const request=async command=>{
  calls.push(command);
  if(command.action==='picture'){
   const f=doc.boards.find(b=>b.id===command.id).frames[command.frame];
   return {sha256:f.sha256,png:f.width+'x'+f.height};
  }
  assert.equal(command.action,'capture'); // Existing evidence read, not session mutation.
  const v=doc.versions.find(v=>v.run_id===command.run_id);
  const c=v.captures.find(c=>c.viewport===command.viewport);
  return {...c,run_id:v.run_id,png:c.viewport,...options.captureOverride};
 };
 const update=(d,key=viewKey(d))=>{doc=d;gal.render(key,d,request,noWrites,noWrites,()=>owns);};
 const paint=d=>{update(unchosen({revision:d.revision-1,round:d.round}));update(d);};
 const record=()=>root.querySelector('[aria-labelledby]')??[...root.tree()].find(n=>n.getAttribute('aria-labelledby')==='studio-direction-decision');
 const button=label=>root.querySelectorAll('button').find(n=>n.textContent===label);
 return {root,update,paint,outside,calls,record,button,dropOwnership:()=>{owns=false;},
  evidenceReads:()=>calls.filter(c=>c.action!=='picture'),
  tech:()=>root.querySelector('.review-results')?.textContent};
}

test('manual decision is an attributed recorded action, not technical validation or release approval',async t=>{
 const f=fixture(t),d=shape({selected_by:'user'});f.update(d);
 const panel=f.record();assert.ok(panel,'the view has a labelled decision record');
 assert.equal(panel.tag,'section');assert.equal(panel.getAttribute('aria-labelledby'),'studio-direction-decision');
 const heading=panel.querySelector('h2');assert.equal(heading.id,'studio-direction-decision');
 assert.match(heading.textContent,/Decisione della serie 02/);
 assert.equal(panel.querySelector('.folio-choice').textContent,'Direzione scelta · Stampa ritmica');assert.match(panel.textContent,/Scelta manuale/);
 assert.match(panel.textContent,/non.*verifica tecnica/i);
 assert.ok(panel.querySelector('dl'));assert.equal(panel.getAttribute('aria-live'),undefined);
 assert.ok(!f.button(actionName));await tick();assert.deepEqual(f.evidenceReads(),[]);
});

test('selection by Delega is presented as automatic, independently of actual technical evidence',async t=>{
 const f=fixture(t);f.paint(delegated());
 const panel=f.record();assert.ok(panel);assert.match(panel.textContent,/selezione automatica/i);
 assert.match(panel.textContent,/non è un’approvazione umana/i);
 assert.match(panel.textContent,/Stampa ritmica/);assert.doesNotMatch(panel.textContent,/scelta manuale/i);
 const c=f.button(actionName);assert.ok(c);assert.equal(c.type,'button');
 assert.equal(c.getAttribute('aria-label'),c.textContent);
 assert.equal(c.handlers.keydown,undefined,'native button activation, not simulated keyboard events');
 f.outside.focus();await tick();assert.equal(document.activeElement,f.outside);assert.deepEqual(f.evidenceReads(),[]);
 c.focus();c.dispatch('click');await tick();
 assert.equal(document.activeElement,f.root);
 assert.match(f.root.querySelector('h1').textContent,/Versioni/);
 assert.match(f.record().textContent,/selezione automatica/i);
 assert.doesNotMatch(f.record().textContent,/PASS/);assert.match(f.tech(),/Verifica tecnica · PASS/);
 assert.equal(f.button(actionName),undefined);
 assert.deepEqual(f.evidenceReads(),[{action:'capture',run_id:'base',viewport:'1440x900',step:undefined}]);
});

test('unknown actor is not deduced from favorites, a technical outcome, a stale attempt or legacy history',async t=>{
 const f=fixture(t);let revision=3;
 for(const value of [undefined,null,'constructor','actual-human','System']){
  f.paint(delegated({revision:++revision,selected_by:value,history:[{round:1,chosen:'stable',selected_by:'user'}],
   boards:[{...boards[0],favorite:true},boards[1]]}));
  const panel=f.record();assert.ok(panel);assert.match(panel.textContent,/autore non attestato/i);
  assert.doesNotMatch(panel.textContent,/Scelta manuale|Selezione automatica/);
 }
});

test('a later manual choice does not become Delega just because a previous attempt is recorded',t=>{
 const f=fixture(t);f.update(shape({selected_by:'user',delegation_attempted:true,delegation_reason:'DELEGATION_NO_UNIQUE_PASS'}));
 assert.match(f.record().textContent,/scelta manuale/i);
 assert.doesNotMatch(f.record().textContent,/selezione automatica/i);
});

test('contradictory system flags never imply recorded approval or automatic choice',t=>{
 const f=fixture(t);
 for(const extra of [
  {delegation_armed:true},{delegation_armed:undefined},{delegation_armed:'false'},
  {delegation_reason:'DELEGATION_REVOKED'},{delegation_attempted:false},{state:'selected'},
 ]){
  f.paint(delegated(extra));
  assert.doesNotMatch(f.record()?.textContent??'',/selezione automatica|scelta manuale/i);
  assert.equal(f.button(actionName),undefined);
 }
});

test('wrong project/session identity, absent/duplicated board and a rejected prior round do not leak the actor',t=>{
 const f=fixture(t);
 f.update(delegated(),JSON.stringify(['owner-other','s']));
 assert.equal(f.record(),undefined);assert.equal(f.button(actionName),undefined);
 f.update(shape({revision:5,selected_by:'user',chosen:'removed'}));
 assert.doesNotMatch(f.record()?.textContent??'',/Scelta manuale|Stampa ritmica/);
 f.paint(delegated({revision:7,boards:[...boards,board('stable','6','Tavola ambigua')]}));
 assert.equal(f.button(actionName),undefined);
 assert.doesNotMatch(f.record()?.textContent??'',/Scelta manuale|Stampa ritmica/);
 f.update(unchosen({revision:8,round:3,selected_by:'system',history:[{round:2,chosen:'stable',selected_by:'system'}]}));
 assert.equal(f.record(),undefined);assert.equal(f.button(actionName),undefined);
});

test('reviewing proof of a different version or derivative does not attach the direction decision to it',async t=>{
 const f=fixture(t);const child=version('child','stable','base'),foreign=version('foreign','variation');
 f.paint(delegated({versions:[initial,child,foreign]}));const open=f.button(actionName);assert.ok(open);
 open.dispatch('click');await tick();assert.ok(f.record());
 const picker=f.root.querySelectorAll('select').find(n=>n.getAttribute('aria-label')==='Versione da esaminare');
 picker.value='child';picker.onchange();await tick();
 assert.doesNotMatch(f.record()?.textContent??'',/selezione automatica/i);
 const current=f.root.querySelectorAll('select').find(n=>n.getAttribute('aria-label')==='Versione da esaminare');
 current.value='foreign';current.onchange();await tick();
 assert.doesNotMatch(f.record()?.textContent??'',/selezione automatica/i);
});

test('no action for duplicate subjects, no capture, malformed capture or only derived versions',async t=>{
 const f=fixture(t);f.paint(delegated());assert.ok(f.button(actionName));
 let revision=10;
 for(const extra of [
  {versions:[initial,version('base','variation')]},
  {versions:[initial,version('second')]},
  {versions:[version('base','stable',null,[])]},
  {versions:[version('base','stable',null,[{...capture(),sha256:'unattested'}])]},
  {versions:[version('base','stable',null,[capture(),capture('5')])]},
  {versions:[initial,version('child','stable','base')],active_version:'child'},
  {versions:[version('base','variation')]},
 ]){
  f.paint(delegated({revision:++revision,...extra}));
  assert.equal(f.button(actionName),undefined);
 }
 await tick();assert.deepEqual(f.evidenceReads(),[]);
});

test('a removed inspected version never draws stale actor and an unbound click cannot navigate',async t=>{
 const f=fixture(t);f.paint(delegated());const first=f.button(actionName);assert.ok(first);
 f.dropOwnership();first.dispatch('click');
 assert.equal(f.root.querySelector('h1').textContent,'Direzioni visive');
 assert.deepEqual(f.evidenceReads(),[]);
 f.update(delegated({revision:5,active_version:'newbase',versions:[version('newbase')]}));
 first.dispatch('click');await tick();
 assert.equal(f.root.querySelector('h1').textContent,'Direzioni visive');
 assert.deepEqual(f.evidenceReads(),[]);
});

test('same evidence can regain focus after a poll, a different proof with identical button label cannot',async t=>{
 const f=fixture(t),d=delegated();
 f.paint(d);let link=f.button(actionName);
 assert.ok(link);link.focus();
 f.update({...d,revision:5});const refreshed=f.button(actionName);
 assert.notEqual(refreshed,link);
 assert.equal(document.activeElement,refreshed,'the same evidence, not the same label, restores focus');
 f.update({...d,revision:6,versions:[version('base','stable',null,[capture('8')])]});
 assert.notEqual(f.button(actionName),refreshed);
 assert.equal(document.activeElement,f.root,'a different capture cannot take over the focused button');
 await tick();assert.deepEqual(f.evidenceReads(),[]);
});

test('same-revision contradictory decision is neutral; Versioni with no active scope does not borrow an actor',async t=>{
 const f=fixture(t),d=delegated();
 f.paint(d);assert.match(f.record().textContent,/selezione automatica/i);
 f.update({...d,delegation_reason:'DELEGATION_REVOKED'});
 assert.match(f.record().textContent,/autore non attestato/i);assert.equal(f.button(actionName),undefined);
 f.update({...d,revision:6,active_version:undefined});
 const versions=f.button('Versioni');assert.ok(versions);versions.dispatch('click');await tick();
 assert.doesNotMatch(f.record()?.textContent??'',/selezione automatica|scelta manuale/i);
 assert.match(f.root.textContent,/non è più disponibile/i);
 assert.deepEqual(f.evidenceReads(),[]);
});

test('a same-revision read that changes the chosen witness or active target cannot keep the earlier proof button',async t=>{
 const f=fixture(t),d=delegated();
 f.paint(d);let stale=f.button(actionName);
 assert.ok(stale);
 f.update({...d,boards:[...boards,board('stable','9','secondo testimone')]});
 assert.equal(f.button(actionName),undefined);assert.equal(f.record(),undefined);
 assert.ok(!f.root.querySelectorAll('strong').some(n=>n.textContent==='Scelta'),'both ambiguous cards must lose the selection marker');
 stale.dispatch('click');await tick();assert.deepEqual(f.evidenceReads(),[]);
 f.update({...d,boards:[{...boards[0],title:'Titolo verificato'},boards[1]]});
 assert.match(f.record().textContent,/Titolo verificato/);stale=f.button(actionName);assert.ok(stale);
 const child=version('child','stable','base'),both={...d,versions:[initial,child]};
 f.update(both);const old=f.button(actionName);assert.ok(old);
 f.update({...both,active_version:'child'});
 assert.equal(f.button(actionName),undefined);
 old.dispatch('click');await tick();assert.deepEqual(f.evidenceReads(),[]);
});

test('when its actual stored capture does not match the mounted version, a link makes no rendered evidence or activation claim',async t=>{
 const f=fixture(t,{captureOverride:{sha256:h('9')}});f.paint(delegated());
 const open=f.button(actionName);assert.ok(open);open.dispatch('click');await tick();
 assert.match(f.root.textContent,/Cattura non verificabile/);
 assert.deepEqual(f.evidenceReads(),[{action:'capture',run_id:'base',viewport:'1440x900',step:undefined}]);
 assert.equal(f.record(),undefined,'a failed read must not attach an actor to this version');
 assert.equal(f.root.querySelector('.review-images').querySelector('img'),null);
 f.button('Torna alle tavole').dispatch('click');await tick();
 assert.match(f.record().textContent,/selezione automatica/i,'the separately attested direction remains for its own view');
});
