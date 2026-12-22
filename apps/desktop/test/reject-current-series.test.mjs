import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Exact shipped desktop controller functions, a minimal DOM and a synthetic RPC.
// Never starts the bridge, browser, provider, or a real project.
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
function section(a,b){
  const i=source.indexOf(a),j=source.indexOf(b,i);
  assert.ok(i>=0&&j>i,[a,b].join(' -> '));
  return source.slice(i,j);
}
const controllerCode=[
  section('const drafts=','function toast('),
  section('const context=','function currentItem('),
  section('function renderCompare()','const critiqueDimensions='),
  section('function closeRail()',"$('#rail-open').onclick"),
  section("const dialog=$('#dialog');",'function restoreDialog('),
].join('\n');
const digest=k=>k.repeat(64);
const direction=(id,key,title='Tavola '+id)=>({id,digest:digest(key),title});
const directions=[direction('A','a'),direction('B','b'),direction('C','c')];
const snapshot=(run='run-1',candidates=directions,s='S',p='P',extra={})=>({
  project_id:p,session_id:s,projects:[],sessions:[],studio:null,run:{id:run,can_reject:true},candidates,...extra,
});
function fixture(){
 const dom={};const toasts=[],calls=[],replies=[],updates=[];
 class El{
  constructor(tag='div',text=''){
    this.tag=tag;this.children=[];this.handlers={};this.open=false;this.value='';this.textContent=text;this.disabled=false;
    this.classList=new Set();this.classList.remove=this.classList.delete.bind(this.classList);
    this.classList.contains=this.classList.has.bind(this.classList);this.attrs={};
  }
  append(...nodes){this.children.push(...nodes.filter(x=>x instanceof El));}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attrs[k]=v;}
  addEventListener(ev,fn){this.handlers[ev]=fn;}
  focus(){dom.activeElement=this;}
  showModal(){this.open=true;}
  close(){this.open=false;}
  all(){return [this,...this.children.flatMap(n=>n.all())];}
  querySelector(name){return this.all().find(n=>name.split(',').includes(n.tag))??null;}
  get isConnected(){return true;}
  getClientRects(){return [{}];}
 }
 const nodes=new Map();
 const $=s=>{if(!nodes.has(s))nodes.set(s,new El());return nodes.get(s);};
 $('#dialog-form').children.push($('#dialog-body'));
 $('#dialog').children.push($('#dialog-form'));
 const el=(tag,_cls='',text='')=>new El(tag,text);
 const btn=(label,fn)=>{const b=el('button','',label);b.onclick=fn;return b;};
 const root=new El('section');
 let context;
 context=vm.createContext({
   $, el, btn, dom, document:dom, p:'P',s:'S',model:snapshot(),modal:null,comparePair:[],
   tokenReady:true,epoch:0,fingerprint:null,selectedPreview:null,busy:false,toastTimer:null,previewMode:'static',compareOptionsOpen:false,
   gallery:{clearLocalDrafts(){},clearLibraryCriterion(){}},clientMemory:{setProject(){}},clearTimeout(){},clearFatal(){},array:x=>Array.isArray(x)?x.filter(y=>y&&typeof y==='object'):[],
   render(){context.syncButtons();},toast(t){toasts.push(t);},fatal(text){throw Error(text);},note:str=>el('p','',str),view:()=>root,
   focusKey:node=>node,modeButtons(){},previewFrame:()=>el('iframe'),compareEvidence:()=>null,
   comparisonNeedsDirection:()=>false,decisionText(){},compareActions:()=>el('div'),navTarget:()=>$('nav'),
   FormData:class {constructor(form){this.fields=form.all().filter(n=>n.name);}*[Symbol.iterator](){for(const item of this.fields)yield [item.name,item.value];}},
   rpc(op,input){
     calls.push(JSON.parse(JSON.stringify({op,input})));
     if(op==='workspace.get')return Promise.resolve(updates.shift()??snapshot('run-1',directions,input.session_id,input.project_id,{}));
     assert.equal(op,'candidate.reject_all');
     return replies.shift()?.()??Promise.resolve({run_id:'new',project_id:input.project_id,session_id:input.session_id});
   },
 });
 new vm.Script(controllerCode+';Object.assign(globalThis,{renderCompare,refresh,switchContext,syncButtons});').runInContext(context);
 const draw=()=>{root.replaceChildren();context.renderCompare();return root.all().find(n=>n.textContent==='Nessuna di queste proposte');};
 const activate=trigger=>{assert.ok(trigger);trigger.focus();trigger.onclick();};
 const open=()=>{const trigger=draw();activate(trigger);return trigger;};
 const noteField=()=>$('#dialog-body').querySelector('textarea');
 const enter=()=>$('#dialog-form').onsubmit({target:$('#dialog-form'),preventDefault(){}});
 const cancel=()=>{let prevented=false;$('#dialog').handlers.cancel({preventDefault(){prevented=true;}});return prevented;};
 const poll=async state=>{updates.push(state);await context.refresh();};
 return {$,draw,activate,open,noteField,enter,cancel,poll,replies,toasts,context,
   navigate:(p,s)=>context.switchContext(p,s),
   holdWorkspace:()=>{let resolve;updates.push(new Promise(yes=>{resolve=yes;}));return resolve;},
   sent:()=>calls.filter(c=>c.op==='candidate.reject_all').map(c=>c.input)};
}

test('show the entire affected series, including a third proposal not visible in the paired comparison',()=>{
 const f=fixture();f.open();
 assert.deepEqual(f.$('#dialog-body').all().filter(n=>n.tag==='li').map(n=>n.textContent),['Tavola A','Tavola B','Tavola C']);
 assert.match(f.$('#dialog-title').textContent,/tutte/i);
 assert.equal(f.context.dom.activeElement,f.noteField());
});

test('unchanged series still submits once even if reordered on poll; optional empty note stays supported',async()=>{
 const f=fixture(),trigger=f.open();
 await f.poll(snapshot('run-1',[directions[2],directions[0],directions[1]]));
 assert.equal(f.$('#dialog-submit').disabled,false);
 await Promise.all([f.enter(),f.enter()]);
 assert.deepEqual(f.sent(),[{project_id:'P',session_id:'S',reason:''}]);assert.equal(f.$('#dialog').open,false);
 assert.equal(f.context.dom.activeElement,trigger);assert.deepEqual(f.toasts,['Alternative rifiutate.']);
});

test('a replaced run invalidates confirmation without losing the note or caret even if the old run returns',async()=>{
 const f=fixture(),trigger=f.open(),note=f.noteField();
 note.value='Motivo da conservare';note.selectionStart=3;note.selectionEnd=6;note.focus();
 await f.poll(snapshot('run-2'));await f.poll(snapshot());
 assert.equal(f.$('#dialog-submit').disabled,true,'first observed change must remain latched');
 assert.match(f.$('#dialog-error').textContent,/non è stato inviato/i);
 assert.equal(f.noteField(),note);assert.equal(note.value,'Motivo da conservare');
 assert.deepEqual([note.selectionStart,note.selectionEnd],[3,6]);assert.equal(f.context.dom.activeElement,note);
 await f.enter();assert.deepEqual(f.sent(),[]);
 assert.equal(f.cancel(),true);assert.equal(f.$('#dialog').open,false);assert.equal(f.noteField(),null);
 assert.equal(f.context.dom.activeElement,trigger);
});

for(const [name,state] of [
 ['a proposal is replaced',snapshot('run-1',[directions[0],directions[1],direction('X','c')])],
 ['same proposal IDs but different artifact bytes',snapshot('run-1',[directions[0],directions[1],direction('C','d')])],
 ['the policy no longer permits rejection',snapshot('run-1',directions,'S','P',{run:{id:'run-1',can_reject:false}})],
 ['the same IDs are now under Studio',snapshot('run-1',directions,'S','P',{studio:{project_id:'P',session_id:'S'}})],
]){
 test(name+' disables this confirmation without sending',async()=>{
  const f=fixture();f.open();await f.poll(state);await f.enter();
  assert.equal(f.$('#dialog-submit').disabled,true);assert.deepEqual(f.sent(),[]);
  assert.equal(f.$('#dialog').open,true);
 });
}

test('a detached old action cannot open confirmation against a newer known series',async()=>{
 const f=fixture(),trigger=f.draw();
 await f.poll(snapshot('run-2'));f.activate(trigger);
 assert.equal(f.$('#dialog').open,false);assert.match(f.toasts[0],/cambiate/i);assert.deepEqual(f.sent(),[]);
});

test('explicit navigation A–B–A closes and drops the private note; it does not rearm on return',async()=>{
 const f=fixture(),trigger=f.open(),note=f.noteField();note.value='Non trasportare';
 await f.navigate('P','Other');assert.equal(f.$('#dialog').open,false);assert.equal(f.noteField(),null);
 assert.notEqual(f.context.dom.activeElement,trigger);
 await f.navigate('P','S');await f.enter();assert.deepEqual(f.sent(),[]);
 f.open();assert.equal(f.noteField().value,'');
});

test('a genuine request error stays attached to the original dialog and never auto-retries',async()=>{
 const f=fixture();f.open();f.noteField().value='  Nota chiara  ';
 f.replies.push(()=>Promise.reject(Error('Errore di prova.')));
 await f.enter();assert.equal(f.$('#dialog').open,true);
 assert.match(f.$('#dialog-error').textContent,/Errore di prova\./);
 assert.doesNotMatch(f.$('#dialog-error').textContent,/non è stato inviato/i);
 assert.deepEqual(f.sent(),[{project_id:'P',session_id:'S',reason:'Nota chiara'}]);
 assert.equal(f.noteField().value,'  Nota chiara  ');
 await f.enter();assert.deepEqual(f.sent(),[{project_id:'P',session_id:'S',reason:'Nota chiara'}]);
 assert.equal(f.$('#dialog-submit').disabled,true);
});

for(const [name,state] of [
 ['a duplicate proposal identity',snapshot('run-1',[directions[0],{...directions[1],id:'A'}])],
 ['a proposal without a valid digest',snapshot('run-1',[directions[0],{...directions[1],digest:'guess'}])],
 ['a digest with a trailing line break',snapshot('run-1',[directions[0],{...directions[1],digest:digest('b')+'\n'}])],
 ['an ID with a trailing line break',snapshot('run-1',[directions[0],{...directions[1],id:'B\n'}])],
]){
 test(name+' cannot offer a rejection confirmation',()=>{
  const f=fixture();f.context.model=state;assert.equal(f.draw(),undefined);assert.deepEqual(f.sent(),[]);
 });
}

test('a redraw during live navigation must not bind the old displayed list to the new route',async()=>{
 const f=fixture(),oldTrigger=f.draw(),deliver=f.holdWorkspace(),nav=f.navigate('P','Other');
 assert.equal(f.context.s,'Other');
 assert.equal(f.draw(),undefined,'run and candidates still belong to S during the pending GET');
 f.activate(oldTrigger);assert.equal(f.$('#dialog').open,false);assert.deepEqual(f.sent(),[]);
 deliver(snapshot('run-B',directions,'Other'));await nav;
 f.open();await f.enter();assert.deepEqual(f.sent(),[{project_id:'P',session_id:'Other',reason:''}]);
});

test('if the now-disabled confirmation had focus, return it to the retained note',async()=>{
 const f=fixture();f.open();const note=f.noteField();note.value='Nota';note.selectionStart=2;
 f.$('#dialog-submit').focus();await f.poll(snapshot('run-2'));
 assert.equal(f.$('#dialog-submit').disabled,true);assert.equal(f.context.dom.activeElement,note);
 assert.equal(note.selectionStart,2);assert.equal(note.value,'Nota');assert.deepEqual(f.sent(),[]);
});

test('show one named proposal precisely, using a local ordinal if its title is missing',()=>{
 const f=fixture();f.context.model=snapshot('run-1',[direction('INTERNAL','a','')]);f.open();
 assert.equal(f.$('#dialog-title').textContent,'Rifiuta la proposta');
 assert.deepEqual(f.$('#dialog-body').all().filter(n=>n.tag==='li').map(n=>n.textContent),['Proposta 1']);
 assert.match(f.$('#dialog-body').all().find(n=>n.tag==='p').textContent,/unica proposta/);
});

test('closing a pending dialog does not undo the submitted action and its acknowledgment cannot navigate back',async()=>{
 const f=fixture();f.open();f.noteField().value='Decisione già inviata';
 let resolve;const reply=new Promise(yes=>{resolve=yes;});f.replies.push(()=>reply);
 const pending=f.enter();assert.match(f.$('#dialog-progress').textContent,/non annulla/i);
 assert.equal(f.cancel(),true);await f.navigate('P','Other');
 f.$('#brief').value='Bozza dell’altra sessione';
 resolve({run_id:'new',project_id:'P',session_id:'S'});await pending;
 assert.equal(f.context.s,'Other');assert.equal(f.$('#brief').value,'Bozza dell’altra sessione');
 assert.deepEqual(f.toasts,[]);assert.deepEqual(f.sent(),[{project_id:'P',session_id:'S',reason:'Decisione già inviata'}]);
});
