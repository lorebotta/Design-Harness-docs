import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createGallery} from '../public/gallery.js';

// Exercise the real Studio version picker, Restore dialog, POST/RPC and navigation.
// and app state. DOM, network replies and project records are all synthetic.
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const scaffold=readFileSync(new URL('studio-direction-record.test.mjs',import.meta.url),'utf8');
function section(source,first,last){
 const a=source.indexOf(first), b=source.indexOf(last,a);
 assert.ok(a>=0&&b>a,[first,last].join(' -> '));
 return source.slice(a,b);
}
const Element=vm.runInThisContext(section(scaffold,'class Element','const tick')+'\nElement');
Element.prototype.decode=async function(){const dimensions=/^(\d+)x(\d+)$/.exec(this.src.split(',')[1]);assert.ok(dimensions);this.naturalWidth=Number(dimensions[1]);this.naturalHeight=Number(dimensions[2]);this.complete=true;};
Element.prototype.getClientRects=function(){return this.isConnected&&!this.hidden?[{}]:[];};
Element.prototype.showModal=function(){this.open=true;};
Element.prototype.close=function(){this.open=false;};
Element.prototype.removeAttribute=function(k){delete this.attrs[k];};
const tick=()=>new Promise(ok=>setImmediate(ok));
const deferred=()=>{let resolve;const promise=new Promise(yes=>{resolve=yes;});return {promise,resolve};};
const program=new vm.Script([
 section(app,'const drafts=','function toast('),
 section(app,'async function post(','function currentItem('),
 section(app,'function closeRail()', "$('#rail-open').onclick"),
 section(app,"const dialog=$('#dialog');",'function rejectDialog('),
 'function drawActual(){const key=chatKey();\n'+section(app,' const scope=context();\n gallery.render(','\n if(model.studio){')+'\n}',
 'Object.assign(globalThis,{show,drawActual,switchContext,refresh});',
].join('\n'));
function fixture(t,{otherStudio=false}={}){
 const previousDocument=globalThis.document; t.after(()=>{globalThis.document=previousDocument;});
 const hold=deferred(),calls=[],alerts=[];
 const el=(...args)=>{
  const e=new Element(...args);
  e.classList=new Set();e.classList.remove=e.classList.delete.bind(e.classList);e.classList.contains=e.classList.has.bind(e.classList);
  return e;
 };
 const btn=(label,fn,cls)=>{const b=el('button',cls,label);b.addEventListener('click',fn);return b;};
 const by=new Map(),body=el('body');
 const $=s=>{if(!by.has(s)){const e=el(s==='#dialog'?'dialog':s==='#brief'?'textarea':'div');body.append(e);by.set(s,e);}return by.get(s);};
 const root=$('#directions');$('#dialog').append($('#dialog-body'),$('#dialog-cancel'),$('#dialog-submit'));
 globalThis.document={activeElement:null,createTextNode:s=>s,createElement:n=>el(n),createDocumentFragment:()=>el('fragment')};
 const board=(id,hash,title,favorite=false)=>({id,title,study_id:'draft-study',notes:[],observations:[],favorite,
  frames:Object.fromEntries(['desktop','mobile','interior','interaction'].map((name,i)=>[name,{sha256:((hash+i)%16).toString(16).repeat(64),width:480,height:320}]))});
 const version=(run_id,parent,c)=>({run_id,parent,board_id:'one-board',sha256:'f'.repeat(64),technical:'PASS',captures:[{sha256:c.repeat(64),viewport:'1440x900',route:'/',state:'ready'}]});
 const old={project_id:'A',session_id:'one',revision:4,round:2,state:'review',brief:'Prova fittizia',
  boards:[board('one-board',1,'Stampa ritmica'),board('two-board',6,'Riquadri',true)],studies:[{id:'draft-study',sources:[]}],
  versions:[version('parent',null,'c'),version('child-css','parent','d')],chosen:'one-board',active_version:'child-css',library_revision:0,explorations:[]};
 const selected={...old,revision:5,active_version:'parent'};
 const second={...old,project_id:'B',session_id:'two',revision:9,state:'gallery',versions:[],chosen:null,active_version:null,boards:[board('b1',9,'Stampa B'),board('b2',13,'Griglia B',true)]};
 const models=(p,s)=>({project_id:p,session_id:s,projects:[],sessions:[],studio:p==='A'?(accepted?selected:old):otherStudio?second:null,
  preview_id:p==='B'?'B-preview':null});
 let seq=0,accepted=false,ctx;
 const fetch=async (path,options)=>{
  assert.equal(path,'/rpc');assert.equal(options.credentials,'same-origin');const request=JSON.parse(options.body);calls.push(request);
  const {id,input,op}=request;let output;
  if(op==='studio'&&input.command.action==='picture'){
   const boardData=(input.project_id==='A'?old:second).boards.find(b=>b.id===input.command.id);
   const item=boardData.frames[input.command.frame];
   output={sha256:item.sha256,png:item.width+'x'+item.height};
  }else if(op==='studio'&&input.command.action==='capture'){
   const record=old.versions.find(v=>v.run_id===input.command.run_id);assert.ok(record);
   output={...record.captures[0],run_id:record.run_id,png:'1440x900'};
  }else if(op==='studio'){
   assert.deepEqual(input,{project_id:'A',session_id:'one',command:{action:'restore',run_id:'parent',reason:'Rivedere la versione precedente',revision:4}});
   const outcome=await hold.promise;
   if(outcome==='stale')return {ok:true,status:200,json:async()=>({v:1,id,ok:false,error:{code:'STALE_STUDIO'}})};
   accepted=true;output=selected;
  }else if(op==='workspace.get')output=models(input.project_id,input.session_id);
  else assert.fail(JSON.stringify(request));
  return {ok:true,status:200,json:async()=>({v:1,id,ok:true,output})};
 };
 $('#brief').value='Bozza A iniziale';
 ctx=vm.createContext({$,el,document:globalThis.document,fetch,crypto:{randomUUID(){return 'req-'+(++seq);}},
  p:'A',s:'one',model:models('A','one'),modal:null,tokenReady:true,epoch:0,fingerprint:null,selectedPreview:null,comparePair:[],
  busy:false,toastTimer:null,clearTimeout(){},clearFatal(){},siteErrors:{},FormData:class{*[Symbol.iterator](){yield ['reason','Rivedere la versione precedente'];}},
  clientMemory:{setProject(){}},toast:e=>alerts.push(e),fatal(s){assert.fail(s)},render(){ctx.drawActual();}});
 program.runInContext(ctx);
 ctx.gallery=createGallery(root,{el,btn,show:ctx.show,
  field(){return el('textarea');},action:fn=>fn(),toast:e=>alerts.push(e)});
 ctx.drawActual();
 const open=async()=>{
  await tick();
  const picker=root.querySelectorAll('select').find(e=>e.getAttribute('aria-label')==='Versione da esaminare');
  assert.ok(picker);picker.value='parent';picker.onchange();await tick();
  const restore=root.querySelectorAll('button').find(b=>b.getAttribute('aria-label')==='Ripristina versione');
  assert.ok(restore);restore.focus();restore.dispatch('click');assert.equal($('#dialog-submit').textContent,'Conferma ripristino');
  assert.match($('#dialog-body').textContent,/I file del progetto restano invariati/);
 };
 const openOther=()=>{
  const choose=root.querySelectorAll('button').find(b=>b.getAttribute('aria-label')==='Scegli Stampa B');
  assert.ok(choose);choose.focus();choose.dispatch('click');
 };
 const submit=()=>$('#dialog-form').onsubmit({target:{},preventDefault(){}});
 return {ctx,$,alerts,hold,calls,open,openOther,submit,dismiss:()=>$('#dialog-cancel').onclick(),
  navigate:(p,s)=>ctx.switchContext(p,s),route:()=>[ctx.p,ctx.s],
  reads:(from=0)=>calls.slice(from).filter(r=>r.op==='workspace.get').map(r=>r.input),
  mutations:()=>calls.filter(r=>r.op==='studio'&&r.input.command.action==='restore').map(r=>r.input),
  favorite:()=>ctx.model.studio?.boards.find(b=>b.favorite)?.id??null,
  didCommit:()=>accepted,
 };
}
async function start(t,options){
 const f=fixture(t,options);await f.open();assert.equal(f.mutations().length,0);
 const pending=f.submit();await tick();assert.equal(f.$('#dialog-cancel').textContent,'Chiudi finestra');
 assert.deepEqual(f.mutations(),[{project_id:'A',session_id:'one',command:{action:'restore',run_id:'parent',reason:'Rivedere la versione precedente',revision:4}}]);
 return {f,pending};
}

test('closing a pending restore then leaving A never reinterprets B’s draft as A’s',async t=>{
 const {f,pending}=await start(t);f.dismiss();await f.navigate('B','two');
 const draft=f.$('#brief');draft.value='Bozza privata B';draft.focus();const after=f.calls.length;
 f.hold.resolve('ok');await pending;
 assert.deepEqual(f.route(),['B','two']);assert.equal(f.ctx.model.preview_id,'B-preview');assert.equal(draft.value,'Bozza privata B');assert.equal(globalThis.document.activeElement,draft);
 assert.deepEqual(f.reads(after),[]);assert.deepEqual(f.alerts,[]);assert.equal(f.didCommit(),true);assert.equal(f.mutations().length,1);
 await f.navigate('A','one');assert.equal(draft.value,'Bozza A iniziale');assert.equal(f.ctx.model.studio.active_version,'parent');
 await f.navigate('B','two');assert.equal(draft.value,'Bozza privata B');
});

test('A→B→A protects renewed navigation; explicit refresh reads the original restore once',async t=>{
 const {f,pending}=await start(t);f.dismiss();await f.navigate('B','two');await f.navigate('A','one');
 f.$('#brief').value='Bozza A dopo ritorno';const after=f.calls.length;
 assert.equal(f.ctx.model.studio.active_version,'child-css');f.hold.resolve('ok');await pending;
 assert.deepEqual(f.route(),['A','one']);assert.equal(f.didCommit(),true);assert.equal(f.ctx.model.studio.active_version,'child-css');assert.deepEqual(f.reads(after),[]);
 assert.equal(f.$('#brief').value,'Bozza A dopo ritorno');await f.ctx.refresh(true);assert.equal(f.ctx.model.studio.active_version,'parent');assert.equal(f.mutations().length,1);
});

test('current successful restore keeps the ordinary refresh, and does not change the equal HTML hash or version list',async t=>{
 const {f,pending}=await start(t);const after=f.calls.length;
 f.hold.resolve('ok');await pending;
 assert.deepEqual(f.route(),['A','one']);assert.deepEqual(f.reads(after),[{project_id:'A',session_id:'one'}]);
 assert.equal(f.ctx.model.studio.active_version,'parent');assert.equal(f.ctx.model.studio.revision,5);
 const v=f.ctx.model.studio.versions;assert.equal(v.length,2);assert.equal(v[0].sha256,v[1].sha256);assert.notEqual(v[0].captures[0].sha256,v[1].captures[0].sha256);
 assert.ok(!f.$('#dialog').open);assert.equal(f.mutations().length,1);assert.deepEqual(f.alerts,[]);
});

test('a stale response in the owning dialog explains the conflict without retrying a restore',async t=>{
 const {f,pending}=await start(t);const after=f.calls.length;f.hold.resolve('stale');await pending;
 assert.equal(f.didCommit(),false);assert.equal(f.ctx.model.studio.active_version,'child-css');assert.ok(f.$('#dialog').open);
 assert.match(f.$('#dialog-error').textContent,/sessione è cambiata/i);assert.equal(f.mutations().length,1);assert.deepEqual(f.reads(after),[]);
});

for(const result of ['ok','stale'])test('a late '+result+' restore result does not move focus into A or affect the new B dialog',async t=>{
 const {f,pending}=await start(t,{otherStudio:true});f.dismiss();await f.navigate('B','two');
 f.openOther();const owner=f.ctx.modal,focused=globalThis.document.activeElement,after=f.calls.length;
 assert.equal(f.$('#dialog').open,true);assert.match(f.$('#dialog-title').textContent,/Stampa B/);
 f.hold.resolve(result);await pending;
 assert.deepEqual(f.route(),['B','two']);assert.deepEqual(f.reads(after),[]);assert.equal(f.ctx.model.studio.revision,9);
 assert.equal(f.ctx.modal,owner);assert.equal(globalThis.document.activeElement,focused);assert.equal(f.$('#dialog-error').textContent,'');
 assert.deepEqual(f.alerts,[]);assert.equal(f.mutations().length,1);
});
