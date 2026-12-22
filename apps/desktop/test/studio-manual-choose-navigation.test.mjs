import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createGallery} from '../public/gallery.js';

// Exercise the real Studio choose control, dialog, POST/RPC, route switching
// and app state. DOM, network replies and project records are all synthetic.
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const scaffold=readFileSync(new URL('studio-direction-record.test.mjs',import.meta.url),'utf8');
function section(source,first,last){
 const a=source.indexOf(first), b=source.indexOf(last,a);
 assert.ok(a>=0&&b>a,[first,last].join(' -> '));
 return source.slice(a,b);
}
const Element=vm.runInThisContext(section(scaffold,'class Element','const tick')+'\nElement');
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
 globalThis.document={activeElement:null,createTextNode:s=>s,createElement:n=>el(n)};
 const board=(id,hash,title,favorite=false)=>({id,title,study_id:'draft-study',notes:[],observations:[],favorite,
  frames:Object.fromEntries(['desktop','mobile','interior','interaction'].map((name,i)=>[name,{sha256:((hash+i)%16).toString(16).repeat(64),width:480,height:320}]))});
 const old={project_id:'A',session_id:'one',revision:4,round:2,state:'gallery',brief:'Prova fittizia',
  boards:[board('one-board',1,'Stampa ritmica'),board('two-board',6,'Riquadri',true)],studies:[{id:'draft-study',sources:[]}],
  versions:[],chosen:null,library_revision:0,explorations:[]};
 const selected={...old,revision:5,state:'selected',chosen:'one-board',selected_by:'user'};
 const second={...old,project_id:'B',session_id:'two',revision:9,boards:[board('b1',9,'Stampa B'),board('b2',13,'Griglia B',true)]};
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
  }else if(op==='studio'){
   assert.deepEqual(input,{project_id:'A',session_id:'one',command:{action:'choose',id:'one-board',revision:4}});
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
  busy:false,toastTimer:null,clearTimeout(){},clearFatal(){},siteErrors:{},FormData:class{*[Symbol.iterator](){}},
  clientMemory:{setProject(){}},toast:e=>alerts.push(e),fatal(s){assert.fail(s)},render(){ctx.drawActual();}});
 program.runInContext(ctx);
 ctx.gallery=createGallery(root,{el,btn,show:ctx.show,
  field(){assert.fail('manual choose has no form field');},action:fn=>fn(),toast:e=>alerts.push(e)});
 ctx.drawActual();
 const open=title=>{
  const click=root.querySelectorAll('button').find(b=>b.getAttribute('aria-label')==='Scegli '+title);
  assert.ok(click,title);click.focus();click.dispatch('click');
  assert.equal($('#dialog-submit').textContent,'Conferma scelta');
 };
 const submit=()=>{
  open('Stampa ritmica');
  return $('#dialog-form').onsubmit({target:{},preventDefault(){}});
 };
 return {ctx,$,alerts,hold,calls,open,submit,dismiss:()=>$('#dialog-cancel').onclick(),
  navigate:(p,s)=>ctx.switchContext(p,s),route:()=>[ctx.p,ctx.s],
  reads:(from=0)=>calls.slice(from).filter(r=>r.op==='workspace.get').map(r=>r.input),
  mutations:()=>calls.filter(r=>r.op==='studio'&&r.input.command.action!=='picture').map(r=>r.input),
  favorite:()=>ctx.model.studio?.boards.find(b=>b.favorite)?.id??null,
  hasSavedChoice:()=>accepted,
 };
}
async function submit(t,options){
 const f=fixture(t,options); await tick();const pending=f.submit();await tick();
 assert.deepEqual(f.mutations(),[{project_id:'A',session_id:'one',command:{action:'choose',id:'one-board',revision:4}}]);
 return {f,pending};
}
test('leave A while its choice is pending: late acknowledgement cannot replace B or reassign its draft',async t=>{
 const {f,pending}=await submit(t);
 f.dismiss();await f.navigate('B','two'); f.$('#brief').value='Bozza non inviata B';
 const afterNavigation=f.calls.length; const focused=f.$('#brief');focused.focus();
 f.hold.resolve('ok');await pending;
 assert.deepEqual(f.route(),['B','two']);assert.equal(f.ctx.model.preview_id,'B-preview');
 assert.equal(f.$('#brief').value,'Bozza non inviata B');assert.equal(globalThis.document.activeElement,focused);
 assert.deepEqual(f.reads(afterNavigation),[]);assert.deepEqual(f.alerts,[]);
 assert.equal(f.mutations().length,1);assert.equal(f.hasSavedChoice(),true);
 await f.navigate('A','one');
 assert.equal(f.$('#brief').value,'Bozza A iniziale');assert.equal(f.ctx.model.studio.chosen,'one-board');
 assert.equal(f.ctx.model.studio.selected_by,'user');assert.equal(f.favorite(),'two-board');
 await f.navigate('B','two');assert.equal(f.$('#brief').value,'Bozza non inviata B');
});
test('leave and return to the same IDs: the old navigation token does not revive; explicit refresh reads the choice',async t=>{
 const {f,pending}=await submit(t);
 f.dismiss();await f.navigate('B','two');await f.navigate('A','one');
 f.$('#brief').value='Bozza A dopo ritorno';const afterReturn=f.calls.length;
 assert.equal(f.ctx.model.studio.chosen,null);assert.equal(f.favorite(),'two-board');
 f.hold.resolve('ok');await pending;
 assert.deepEqual(f.route(),['A','one']);assert.equal(f.$('#brief').value,'Bozza A dopo ritorno');
 assert.deepEqual(f.reads(afterReturn),[]);assert.equal(f.ctx.model.studio.chosen,null);assert.equal(f.hasSavedChoice(),true);
 await f.ctx.refresh(true);
 assert.equal(f.ctx.model.studio.chosen,'one-board');assert.equal(f.ctx.model.studio.revision,5);
 assert.equal(f.favorite(),'two-board');assert.equal(f.mutations().length,1);
});
test('without new navigation the confirmed choice refreshes A and is not the favorite',async t=>{
 const {f,pending}=await submit(t);const after=f.calls.length;
 f.hold.resolve('ok');await pending;
 assert.deepEqual(f.route(),['A','one']);assert.deepEqual(f.reads(after),[{project_id:'A',session_id:'one'}]);
 assert.equal(f.ctx.model.studio.chosen,'one-board');assert.equal(f.ctx.model.studio.selected_by,'user');
 assert.equal(f.favorite(),'two-board');assert.equal(f.ctx.model.studio.revision,5);assert.equal(f.$('#dialog').open,false);
 assert.equal(f.mutations().length,1);assert.deepEqual(f.alerts,[]);
});
for(const result of ['ok','stale']){
 test('B owns its own gallery dialog when A later '+(result==='ok'?'succeeds':'fails'),async t=>{
  const {f,pending}=await submit(t,{otherStudio:true});
  f.dismiss();await f.navigate('B','two');
  f.open('Stampa B');const owner=f.ctx.modal,focused=globalThis.document.activeElement,after=f.calls.length;
  assert.equal(f.$('#dialog').open,true);assert.match(f.$('#dialog-title').textContent,/Stampa B/);
  f.hold.resolve(result);await pending;
  assert.deepEqual(f.route(),['B','two']);assert.deepEqual(f.reads(after),[]);
  assert.equal(f.ctx.model.studio.revision,9);assert.equal(f.ctx.model.studio.chosen,null);assert.equal(f.favorite(),'b2');
  assert.equal(f.$('#dialog').open,true);assert.equal(f.ctx.modal,owner);assert.match(f.$('#dialog-title').textContent,/Stampa B/);
  assert.equal(globalThis.document.activeElement,focused);assert.equal(f.$('#dialog-error').textContent,'');
  assert.equal(f.$('#dialog-submit').disabled,false);assert.deepEqual(f.alerts,[]);assert.equal(f.mutations().length,1);
 });
}
test('a stale response in the still-current A dialog is visible and never records a choice',async t=>{
 const {f,pending}=await submit(t);const after=f.calls.length;
 f.hold.resolve('stale');await pending;
 assert.deepEqual(f.route(),['A','one']);assert.equal(f.ctx.model.studio.chosen,null);assert.equal(f.favorite(),'two-board');
 assert.equal(f.$('#dialog').open,true);assert.match(f.$('#dialog-error').textContent,/sessione è cambiata/);
 assert.equal(f.hasSavedChoice(),false);assert.equal(f.mutations().length,1);assert.deepEqual(f.reads(after),[]);
});
