import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Real app.js controller functions in an isolated VM: local DOM and RPC doubles.
// This does not start Node bridge, prove Chromium focus or touch a project.
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
function section(a,b){
  const i=source.indexOf(a),j=source.indexOf(b,i);
  assert.ok(i>=0&&j>i,[a,b].join(' -> '));
  return source.slice(i,j);
}
const controllerCode=[
  section('const drafts=','function toast('),
  section('const context=','function currentItem('),
  section('function closeRail()',"$('#rail-open').onclick"),
  section("const dialog=$('#dialog');",'function rejectDialog('),
].join('\n');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
function fixture(){
 const dom={};const toasts=[],calls=[],renders=[],leases=[];
 class El {
  constructor(tag='div'){
    this.tag=tag;this.children=[];this.open=false;this.value='';this.textContent='';this.disabled=false;
    this.classList=new Set();this.classList.remove=this.classList.delete.bind(this.classList);
    this.classList.contains=this.classList.has.bind(this.classList);this.attrs={};
  }
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attrs[k]=v;}
  addEventListener(){}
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
 $('#dialog').children.push($('#dialog-body'));
 const el=(tag,cls='',str='')=>{const out=new El(tag);out.textContent=str;return out;};
 const snapshot=(p,s)=>({project_id:p,session_id:s,projects:[],sessions:[],studio:null});
 $('#brief').value='Bozza A non inviata';
 const view=vm.createContext({
   $, el, dom, document:dom, p:'A',s:'A1',model:snapshot('A','A1'),modal:null,
   tokenReady:true,epoch:0,fingerprint:null,selectedPreview:null,comparePair:[],busy:false,toastTimer:null,
   gallery:{clearLocalDrafts(){},clearLibraryCriterion(){}},clientMemory:{setProject(){}}, clearTimeout(){}, clearFatal(){},
   render(){renders.push([view.p,view.s]);}, toast(t){toasts.push(t);},
   fatal(text){throw Error(text);}, note:str=>el('p','',str),
   FormData:class {constructor(form){this.data=form.data;}*[Symbol.iterator](){yield* Object.entries(this.data);}},
   rpc(op,input){
     calls.push(JSON.parse(JSON.stringify({op,input})));
     if(op==='workspace.get'){
       const held=leases.shift();return held?.promise??Promise.resolve(snapshot(input.project_id,input.session_id??'picked'));
     }
     assert.ok(['session.create','project.create'].includes(op));return request.promise;
   },
 });
 const request=deferred();
 new vm.Script(controllerCode+';Object.assign(globalThis,{sessionDialog,projectDialog,switchContext});').runInContext(view);
 const submit=(kind,data)=>{
   $(kind==='session'?'#new-session':'#new-project').focus();
   view[kind+'Dialog']();
   return $('#dialog-form').onsubmit({target:{data},preventDefault(){}});
 };
 const navigate=(p,s)=>view.switchContext(p,s);
 return {$,toasts,calls,renders,view,request,submit,navigate,dismiss:()=>$('#dialog-cancel').onclick(),
  holdNextRefresh:()=>{const d=deferred();leases.push(d);return d;},snapshot,
  route:()=>[view.p,view.s],railOpen:()=>$('#rail').classList.contains('open'),
  setRail:()=>$('#rail').classList.add('open')};
}

test('a late successful session creation does not take over a manually chosen project or overwrite its draft',async()=>{
 const f=fixture(),pending=f.submit('session',{title:'Proposta fittizia'});
 f.dismiss();await f.navigate('B','B1');
 f.$('#brief').value='Bozza B non inviata';f.setRail();f.$('#brief').focus();
 f.request.resolve({project_id:'A',session_id:'A2'});await pending;
 assert.deepEqual(f.route(),['B','B1'],'late create must not navigate away from chosen B');
 assert.equal(f.$('#brief').value,'Bozza B non inviata');assert.equal(f.railOpen(),true);
 assert.equal(f.view.dom.activeElement,f.$('#brief'));assert.deepEqual(f.toasts,[]);
 assert.deepEqual(f.calls,[
   {op:'session.create',input:{project_id:'A',title:'Proposta fittizia'}},
   {op:'workspace.get',input:{project_id:'B',session_id:'B1'}},
 ]);
});

test('a late project creation does not auto-open it after the person navigates away',async()=>{
 const f=fixture(),pending=f.submit('project',{name:'Progetto prova',path:''});
 f.dismiss();await f.navigate('B','B1');f.$('#brief').value='Bozza B';
 f.request.resolve({project_id:'Z'});await pending;
 assert.deepEqual(f.route(),['B','B1'],'late create must not open the saved project');
 assert.equal(f.$('#brief').value,'Bozza B');assert.deepEqual(f.toasts,[]);
 assert.deepEqual(f.calls,[
  {op:'project.create',input:{name:'Progetto prova'}},
  {op:'workspace.get',input:{project_id:'B',session_id:'B1'}},
 ]);
});

test('returning to the same project and session does not revive an earlier create intent',async()=>{
 const f=fixture(),pending=f.submit('session',{title:'Proposta fittizia'});
 f.dismiss();await f.navigate('B','B1');await f.navigate('A','A1');
 f.$('#brief').value='Nuova bozza nello stesso contesto';
 f.request.resolve({project_id:'A',session_id:'A2'});await pending;
 assert.deepEqual(f.route(),['A','A1'],'new navigation to the same IDs still wins');
 assert.equal(f.$('#brief').value,'Nuova bozza nello stesso contesto');assert.deepEqual(f.toasts,[]);
 assert.deepEqual(f.calls.map(x=>x.op),['session.create','workspace.get','workspace.get']);
});

test('without new navigation, normal success opens the new session and announces it exactly once',async()=>{
 const f=fixture();f.setRail();
 const pending=f.submit('session',{title:'Proposta fittizia'});f.request.resolve({project_id:'A',session_id:'A2'});
 await pending;
 assert.deepEqual(f.route(),['A','A2']);assert.equal(f.$('#brief').value,'');assert.equal(f.railOpen(),false);
 assert.deepEqual(f.toasts,['Sessione creata.']);
 assert.deepEqual(f.calls.map(x=>x.op),['session.create','workspace.get']);
});

test('a navigation during the success refresh keeps the new target and suppresses old focus and notices',async()=>{
 const f=fixture(),held=f.holdNextRefresh(),pending=f.submit('session',{title:'Proposta fittizia'});
 f.request.resolve({project_id:'A',session_id:'A2'});await tick();
 f.dismiss();await f.navigate('B','B1');f.setRail();f.$('#brief').value='Bozza B durante il refresh';
 held.resolve(f.snapshot('A','A2'));await pending;
 assert.deepEqual(f.route(),['B','B1']);
 assert.equal(f.$('#brief').value,'Bozza B durante il refresh');assert.deepEqual(f.toasts,[]);
 assert.equal(f.railOpen(),true);
});

test('a refused create reports the error in its open dialog without changing the existing draft',async()=>{
 const f=fixture(),pending=f.submit('session',{title:'Proposta fittizia'});
 f.request.reject(Error('Operazione fittizia respinta'));await pending;
 assert.deepEqual(f.route(),['A','A1']);assert.equal(f.$('#brief').value,'Bozza A non inviata');
 assert.equal(f.$('#dialog').open,true);assert.match(f.$('#dialog-error').textContent,/respinta/);
 assert.deepEqual(f.calls.map(x=>x.op),['session.create']);
});

test('normal project creation opens the confirmed project and leaves the previous session draft recoverable',async()=>{
 const f=fixture();f.setRail();
 const pending=f.submit('project',{name:'Progetto prova',path:''});f.request.resolve({project_id:'Z'});
 await pending;
 assert.deepEqual(f.route(),['Z','picked']);
 assert.equal(f.$('#brief').value,'');assert.equal(f.railOpen(),false);
 assert.deepEqual(f.toasts,['Progetto aperto.']);
 await f.navigate('A','A1');
 assert.equal(f.$('#brief').value,'Bozza A non inviata');
 assert.deepEqual(f.calls,[
   {op:'project.create',input:{name:'Progetto prova'}},
   {op:'workspace.get',input:{project_id:'Z'}},
   {op:'workspace.get',input:{project_id:'A',session_id:'A1'}},
 ]);
});
