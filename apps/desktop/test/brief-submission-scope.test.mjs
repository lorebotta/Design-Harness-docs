import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Shipped workspace and composer controllers, a minimal DOM and synthetic RPC.
// No bridge/backend, app startup, browser, network or provider is run.
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
function section(a,b){
  const i=source.indexOf(a),j=source.indexOf(b,i);
  assert.ok(i>=0&&j>i,[a,b].join(' -> '));
  return source.slice(i,j);
}
const controllerCode=[
  section('const drafts=','function toast('),
  section('const siteErrors=','const imageRead='),
  section('const context=','function currentItem('),
  section("$('#brief').oninput=",'async function sendBrief('),
  section('async function sendBrief(','syncButtons();load();setInterval'),
].join('\n');
const ack=(p,s,brief)=>({project_id:p,session_id:s,brief,state:'research',revision:1,round:1,view:'gallery'});
const scope=(p,s)=>JSON.stringify([p,s]);
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const dom={};const toasts=[],fatals=[],calls=[],replies=[],reads=[],frames=[],timers=[],previews=[],persisted=new Map();
 class El{
  constructor(id){this.id=id;this.value='';this.disabled=false;this.hidden=false;this.scrollTop=0;this.scrollHeight=200;this.children=[];}
  append(...children){this.children.push(...children);}
  querySelector(id){return this.children.find(x=>x.id===id)??null;}
  contains(n){return this.id==='#chat-form'&&['#brief','#send','#site-brief'].includes(n?.id);}
  focus(){dom.activeElement=this;}
 }
 const nodes=new Map();
 const $=s=>{if(!nodes.has(s))nodes.set(s,new El(s));return nodes.get(s);};
 dom.body=$('body');dom.activeElement=dom.body;
 const snapshot=(p,s)=>({project_id:p,session_id:s,projects:[],sessions:[],settings:{online_research:true,offline:false},studio:persisted.get(scope(p,s))??null});
 let c;
 c=vm.createContext({
   $,dom,document:dom,p:'P',s:'A',model:snapshot('P','A'),modal:null,
   tokenReady:true,epoch:0,fingerprint:null,selectedPreview:null,comparePair:[],busy:false,toastTimer:null,
   gallery:{clearLocalDrafts(){},clearLibraryCriterion(){},previewSite(...args){previews.push(args);}},
   clientMemory:{setProject(){}},clearTimeout(){},clearFatal(){},closeRail(){},guardRejectDialog:()=>true,
   el:(tag)=>new El(tag),note:t=>t,URL,TextEncoder,btn:()=>new El('button'),show(_title,_nodes,_label,onSubmit){c.modal={onSubmit};},
   field(_title,_name,kind,value=''){const e=new El('label');const input=new El(kind==='select'?'select':kind==='textarea'?'textarea':'input');input.value=value;e.append(input);return e;},
   toast:t=>toasts.push(t),fatal:t=>fatals.push(t),render(){
    c.syncButtons();
    $('#directions').hidden=!c.model.studio;
   },
   requestAnimationFrame:cb=>frames.push(cb),setTimeout:cb=>timers.push(cb),
   rpc(op,input){
    calls.push(JSON.parse(JSON.stringify({op,input})));
    if(op==='workspace.get')return reads.shift()?.(input)??Promise.resolve(snapshot(input.project_id,input.session_id));
    assert.equal(op,'message.send');
    const send=replies.shift();assert.ok(send,'unexpected additional send');
    send.input=input;
    return send.promise;
   },
 });
 new vm.Script(controllerCode+';Object.assign(globalThis,{sendBrief,syncButtons,switchContext,drafts,post,siteDialog,refresh});').runInContext(c);
 $('#chat-form').requestSubmit=()=>$('#chat-form').onsubmit({preventDefault(){}});
 const edit=(value,caret=value.length)=>{const e=$('#brief');e.value=value;e.selectionStart=caret;e.selectionEnd=caret;e.oninput();};
 const send=()=>c.sendBrief();
 const key=(over={})=>{let prevented=false;
  $('#brief').onkeydown({key:'Enter',isComposing:false,shiftKey:false,repeat:false,...over,preventDefault(){prevented=true;}});
  return prevented;
 };
 const submit=()=>{
  const send=deferred();
  replies.push(send);
  send.accept=(p,s,brief)=>{const receipt=ack(p,s,brief);persisted.set(scope(p,s),receipt);send.resolve(receipt);};
  return send;
 };
 const flushFocus=()=>{frames.splice(0).forEach(f=>f());timers.splice(0).forEach(f=>f());};
 return {$,c,dom,persisted,toasts,fatals,reads,previews,edit,send,key,submit,flushFocus,snapshot,
  move:(p,s)=>c.switchContext(p,s),sent:()=>calls.filter(x=>x.op==='message.send').map(x=>x.input),calls};
}

test('accepted first brief opens the owned Studio locally; the exact submitted text, not its padded draft, is sent once',async()=>{
 const f=fixture(),reply=f.submit();f.edit('  Primo compito  ');f.$('#brief').focus();
 const pending=f.send();reply.accept('P','A','Primo compito');f.dom.activeElement=f.dom.body;
 await pending;f.flushFocus();
 assert.deepEqual(f.sent(),[{project_id:'P',session_id:'A',text:'Primo compito'}]);
 assert.equal(f.$('#brief').value,'');assert.equal(f.c.drafts.has(scope('P','A')),false);
 assert.equal(f.c.model.studio.brief,'Primo compito');
 assert.equal(f.dom.activeElement,f.$('#directions'));
 assert.deepEqual(f.toasts,[]);assert.deepEqual(f.fatals,[]);
});

test('a late acknowledgment cannot open the abandoned session or copy B text, selection, focus or scroll into A',async()=>{
 const f=fixture(),reply=f.submit();f.edit('Compito A');f.$('#brief').focus();
 const pending=f.send();await f.move('P','B');f.edit('Bozza privata B',4);
 f.$('#brief').focus();f.$('#chat-feed').scrollTop=7;
 reply.accept('P','A','Compito A');await pending;f.flushFocus();
 assert.equal(f.c.s,'B','late A acknowledgment must not replace selected session B');
 assert.equal(f.$('#brief').value,'Bozza privata B');assert.equal(f.$('#brief').selectionStart,4);
 assert.equal(f.dom.activeElement,f.$('#brief'));assert.equal(f.$('#chat-feed').scrollTop,7);
 assert.deepEqual(f.toasts,[]);assert.deepEqual(f.fatals,[]);
 await f.move('P','C');assert.equal(f.c.drafts.has(scope('P','A')),false);
 await f.move('P','B');assert.equal(f.$('#brief').value,'Bozza privata B');
 const next=f.submit(),after=f.send();next.accept('P','B','Bozza privata B');await after;
 assert.deepEqual(f.sent(),[
  {project_id:'P',session_id:'A',text:'Compito A'},
  {project_id:'P',session_id:'B',text:'Bozza privata B'},
 ]);
});

test('same text after content-equivalent re-edit or a round trip belongs to a newer draft, not the acknowledged one',async()=>{
 for(const roundTrip of [false,true]){
  const f=fixture(),reply=f.submit();f.edit('Obiettivo');const pending=f.send();
  f.edit('Temporaneo');
  if(roundTrip){await f.move('P','B');f.edit('Solo B');await f.move('P','A');}
  f.edit('Obiettivo',2);f.$('#brief').focus();const scroll=f.$('#chat-feed').scrollTop=13;
  reply.accept('P','A','Obiettivo');await pending;f.flushFocus();
  assert.equal(f.$('#brief').value,'Obiettivo','newer edit survives even with equivalent characters');
  assert.equal(f.$('#brief').selectionStart,2);assert.equal(f.dom.activeElement,f.$('#brief'));
  if(roundTrip){assert.equal(f.$('#chat-feed').scrollTop,scroll);await f.move('P','B');assert.equal(f.$('#brief').value,'Solo B');}
  assert.deepEqual(f.toasts,[]);assert.deepEqual(f.fatals,[]);
 }
});

test('raw spaces edited in flight remain local even when their trimmed text is equal',async()=>{
 const f=fixture(),reply=f.submit();f.edit('Soluzione A');const pending=f.send();
 f.edit('  Soluzione A  ',5);reply.accept('P','A','Soluzione A');await pending;
 assert.equal(f.$('#brief').value,'  Soluzione A  ');
 assert.equal(f.$('#brief').selectionStart,5);
});

test('a failed attempt leaves original draft and caret intact; a fresh Enter may send a distinct later attempt',async()=>{
 const f=fixture(),first=f.submit();f.edit('  Compito mantenuto  ',3);f.$('#brief').focus();
 assert.equal(f.key(),true);first.reject(Object.assign(Error('Motore occupato.'),{code:'PROJECT_BUSY'}));await tick();
 assert.equal(f.$('#brief').value,'  Compito mantenuto  ');assert.equal(f.$('#brief').selectionStart,3);assert.equal(f.dom.activeElement,f.$('#brief'));
 assert.deepEqual(f.toasts,['Motore occupato.']);
 const second=f.submit();f.edit('Nuova scelta');
 assert.equal(f.key(),true);second.accept('P','A','Nuova scelta');await tick();
 assert.equal(f.$('#brief').value,'');
 assert.deepEqual(f.sent().map(x=>x.text),['Compito mantenuto','Nuova scelta']);
});

test('repeat Enter is consumed, including after a denial; composing Enter and Shift+Enter are left to the input',async()=>{
 const f=fixture(),reply=f.submit();f.edit('Primo gesto');
 assert.equal(f.key({shiftKey:true}),false);assert.equal(f.key({isComposing:true}),false);
 assert.deepEqual(f.sent(),[]);
 assert.equal(f.key(),true);reply.reject(Object.assign(Error('Non disponibile.'),{code:'PROJECT_BUSY'}));await tick();
 assert.equal(f.key({repeat:true}),true);assert.equal(f.key({repeat:true}),true);await tick();
 assert.deepEqual(f.sent(),[{project_id:'P',session_id:'A',text:'Primo gesto'}]);
 assert.deepEqual(f.toasts,['Non disponibile.']);
});

test('a late denial stays out of the selected new project and resumes the own untouched draft on return',async()=>{
 const f=fixture(),reply=f.submit();f.edit('  Testo solo A  ');f.$('#brief').focus();
 assert.equal(f.key(),true);await f.move('Q','B');f.edit('Bozza Q privata',2);f.$('#brief').focus();
 reply.reject(Error('Rifiuto della sessione A.'));await tick();f.flushFocus();
 assert.deepEqual(f.toasts,[]);assert.deepEqual(f.fatals,[]);
 assert.equal(f.c.p,'Q');assert.equal(f.c.s,'B');assert.equal(f.$('#brief').value,'Bozza Q privata');
 assert.equal(f.$('#brief').selectionStart,2);assert.equal(f.dom.activeElement,f.$('#brief'));
 await f.move('P','A');assert.equal(f.$('#brief').value,'  Testo solo A  ');
 assert.deepEqual(f.sent(),[{project_id:'P',session_id:'A',text:'Testo solo A'}]);
});

test('an accepted send is not reported as failed if the confirmation view refresh times out',async()=>{
 const f=fixture(),reply=f.submit();f.edit('Accettato dal motore');
 assert.equal(f.key(),true);f.reads.push(()=>Promise.reject(Error('Refresh timeout.')));
 reply.accept('P','A','Accettato dal motore');await tick();
 assert.equal(f.$('#brief').value,'');assert.deepEqual(f.toasts,[]);
 assert.match(f.fatals[0],/brief inviato/i);
 assert.match(f.fatals[0],/aggiorn/i);
 assert.equal(f.sent().length,1);assert.equal(f.c.busy,false);
});

test('a reply for another project/session never confirms or clears the draft',async()=>{
 const f=fixture(),reply=f.submit();f.edit('Mio testo');
 assert.equal(f.key(),true);reply.resolve(ack('Q','Z','Mio testo'));await tick();
 assert.equal(f.c.p,'P');assert.equal(f.c.s,'A');assert.equal(f.$('#brief').value,'Mio testo');
 assert.deepEqual(f.calls.map(x=>x.op),['message.send']);
 assert.match(f.toasts[0],/non confermato/i);
});

test('transport or incomplete positive results are not described as an explicit refusal',async()=>{
 for(const failure of ['transport','no-revision','later-revision','different-brief','different-round','different-view']){
  const f=fixture(),reply=f.submit();f.edit('Brief privato',1);f.$('#brief').focus();
  assert.equal(f.key(),true);
  if(failure==='transport')reply.reject(Error('Connection reset'));
  else{
   const response=ack('P','A','Brief privato');
   if(failure==='no-revision')delete response.revision;
   if(failure==='later-revision')response.revision=2;
   if(failure==='different-brief')response.brief='Testo estraneo';
   if(failure==='different-round')response.round=2;
   if(failure==='different-view')response.view='not-the-gallery';
   reply.resolve(response);
  }
  await tick();assert.equal(f.$('#brief').value,'Brief privato');assert.equal(f.$('#brief').selectionStart,1);
  assert.match(f.toasts[0],/invio non confermato.*controlla lo stato/i);
  assert.deepEqual(f.calls.map(x=>x.op),['message.send']);
 }
});

test('trustworthy refusal codes in the actual local post handler stay distinct from transport',async()=>{
 const f=fixture(),op={op:'message.send',input:{text:'Prova'}};
 for(const [code,re] of [['PROJECT_BUSY',/occupato/],['STUDIO_ALREADY_OPEN',/già aperto/],['INVALID_BRIEF',/brief/]]){
  f.c.fetch=async()=>({ok:true,json:async()=>({ok:false,error:{code,detail:'raw private placeholder'}})});
  await assert.rejects(()=>(f.c.post('/rpc',op)),e=>e.code===code&&re.test(e.message));
 }
 f.c.fetch=async()=>{throw Error('Network failed');};
 await assert.rejects(()=>(f.c.post('/rpc',op)),e=>e.code===undefined&&/Network failed/.test(e.message));
});

test('an accepted send never opens the wrong workspace when the readback has mismatched IDs',async()=>{
 const f=fixture(),reply=f.submit();f.edit('Accettato, ma letto altrove');
 assert.equal(f.key(),true);f.reads.push(()=>Promise.resolve(f.snapshot('Q','B')));
 reply.accept('P','A','Accettato, ma letto altrove');await tick();
 assert.equal(f.c.p,'P');assert.equal(f.c.s,'A');assert.equal(f.$('#brief').value,'');
 assert.match(f.fatals[0],/brief inviato/i);assert.deepEqual(f.toasts,[]);
});

test('new route with old workspace data does not send before the observed workspace reconciles',async()=>{
 const f=fixture(),load=deferred();f.reads.push(()=>load.promise);
 f.edit('Vecchio');
 const moving=f.move('Q','B');f.edit('Nuova bozza');await f.send().catch(()=>{});
 assert.deepEqual(f.sent(),[]);
 load.resolve(f.snapshot('Q','B'));await moving;
 const real=f.submit(),p=f.send();real.accept('Q','B','Nuova bozza');await p;
 assert.deepEqual(f.sent(),[{project_id:'Q',session_id:'B',text:'Nuova bozza'}]);
});

test('scheduled focus only reaches acknowledged work while its owning view is still active',async()=>{
 const f=fixture(),reply=f.submit();f.edit('Prima vista');f.$('#brief').focus();
 const pending=f.send();f.dom.activeElement=f.dom.body;reply.accept('P','A','Prima vista');await pending;
 await f.move('P','B');f.$('#brief').focus();f.edit('B desiderata');
 f.flushFocus();assert.equal(f.dom.activeElement,f.$('#brief'));
 assert.equal(f.$('#brief').value,'B desiderata');assert.equal(f.c.s,'B');
});

test('accepted but not reread blocks only the already opened session; keeps a newer draft until authoritative reread',async()=>{
 const f=fixture(),reply=f.submit();f.edit('Brief inviato',5);f.$('#brief').focus();
 assert.equal(f.key(),true);f.edit('Bozza più nuova',2);
 f.reads.push(()=>Promise.reject(Error('Readback failed')));
 reply.accept('P','A','Brief inviato');await tick();
 assert.equal(f.$('#brief').value,'Bozza più nuova');assert.equal(f.$('#brief').selectionStart,2);
 assert.equal(f.$('#send').disabled,true);assert.equal(f.$('#site-brief').disabled,true);
 assert.equal(f.$('#brief').disabled,false,'a person can keep or copy their newer text');
 await f.send().catch(()=>{});assert.equal(f.sent().length,1);
 await f.move('P','B');assert.equal(f.$('#send').disabled,true,'empty B remains the usual case');
 f.edit('Nuova sessione B');assert.equal(f.$('#send').disabled,false);
 await f.move('P','A');assert.equal(f.c.model.studio.brief,'Brief inviato');
 assert.equal(f.$('#brief').value,'Bozza più nuova');assert.equal(f.$('#brief').disabled,true);
 assert.equal(f.sent().length,1);
});

test('accepting the exact unedited draft after A–B–A clears only that draft, not current focus, feedback or scroll',async()=>{
 const f=fixture(),reply=f.submit();f.edit('Originale');
 const pending=f.send();await f.move('P','B');f.edit('Solo B');await f.move('P','A');
 const active=f.$('#brief');active.focus();f.$('#chat-feed').scrollTop=21;
 reply.accept('P','A','Originale');await pending;f.flushFocus();
 assert.equal(f.$('#brief').value,'');assert.equal(f.c.drafts.has(scope('P','A')),false);
 assert.equal(f.dom.activeElement,active);assert.equal(f.$('#chat-feed').scrollTop,21);
 assert.deepEqual(f.toasts,[]);assert.deepEqual(f.fatals,[]);
 await f.move('P','B');assert.equal(f.$('#brief').value,'Solo B');
});

test('optional explicitly authorized previews only follow a confirmed local workspace read in the owning dialog',async()=>{
 const page='https://example.invalid/references';
 for(const policy of ['owned','closed-dialog','replaced-dialog','refresh-failure','more-recent-study','round-trip']){
  const f=fixture(),reply=f.submit();f.edit('Primo brief');
  f.$('#site-brief').onclick();
  const content=f.c.modal.onSubmit({public_page:page,confirm:'on',previews:'on'});
  if(policy==='closed-dialog')f.c.modal=null;
  if(policy==='replaced-dialog')f.c.modal={onSubmit:()=>{}};
  if(policy==='refresh-failure')f.reads.push(()=>Promise.reject(Error('Readback failed')));
  if(policy==='more-recent-study')f.reads.push(()=>Promise.resolve({...f.snapshot('P','A'),
   studio:{...ack('P','A','Primo brief'),revision:2}}));
  if(policy==='round-trip'){await f.move('Q','B');await f.move('P','A');}
  reply.accept('P','A','Primo brief');await content;
  assert.deepEqual(f.sent(),[{project_id:'P',session_id:'A',text:'Primo brief',public_page:page}]);
  assert.deepEqual(f.previews,policy==='owned'?[[page,0]]:[],policy);
 }
});

test('a workspace read begun before the acknowledgment cannot unlock sending from an old empty projection',async()=>{
 const f=fixture(),reply=f.submit();f.edit('Brief A');
 const accepted=f.send();await f.move('P','B');f.edit('Bozza B');
 const intervening=deferred();f.reads.push(()=>intervening.promise);
 const beforeAck=f.move('P','A');const old=f.snapshot('P','A');
 reply.accept('P','A','Brief A');await accepted;
 intervening.resolve(old);await beforeAck;
 assert.equal(f.c.model.studio,null);assert.equal(f.$('#send').disabled,true);
 f.edit('Più nuovo');
 assert.equal(f.$('#send').disabled,true);await f.send().catch(()=>{});
 assert.equal(f.sent().length,1);
 await f.c.refresh(true);assert.equal(f.c.model.studio.brief,'Brief A');
 assert.equal(f.$('#brief').value,'Più nuovo');
 await f.move('P','B');assert.equal(f.$('#brief').value,'Bozza B');assert.equal(f.$('#send').disabled,false);
});

test('old initial site dialog on returning to the same IDs cannot initiate submission',async()=>{
 const f=fixture();f.edit('Primo brief');f.$('#site-brief').onclick();
 const old=f.c.modal;await f.move('Q','B');await f.move('P','A');
 await assert.rejects(()=>(old.onSubmit({public_page:'https://example.invalid',confirm:'on',previews:'on'})),/sessione è cambiata/i);
 assert.deepEqual(f.sent(),[]);assert.deepEqual(f.previews,[]);
});
