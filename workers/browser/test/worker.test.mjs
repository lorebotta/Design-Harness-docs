import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile,mkdir,cp} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {envelope,parseInput,MAX_FRAME} from '../dist/protocol.js';
const base=fileURLToPath(new URL('../../../tests/acceptance/facts/',import.meta.url));
const worker=fileURLToPath(new URL('../dist/worker.js',import.meta.url));
const common={candidate:'anon-b',route:'/photo.html',origin_id:'preview1',state:'ready',viewport:{width:390,height:844,dpr:1},locale:'it-IT'};
const request=(id,op,input={})=>({v:1,id,run:'r1',op,timeout_ms:30000,input});
import {cases} from '../../../tests/acceptance/flows.mjs';
async function harness(t){
 const tmp=await mkdtemp(path.join(os.tmpdir(),'design-harness QA è ')),folder=path.join(tmp,'evidence'),site=path.join(tmp,'sito');
 await mkdir(folder);await cp(base,site,{recursive:true});
 const child=spawn(process.execPath,[worker,'--root',site,'--artifacts',folder],{stdio:['pipe','pipe','pipe']});
 const it=createInterface({input:child.stdout})[Symbol.asyncIterator]();let seq=0,stderr='';
 child.stderr.on('data',x=>{stderr+=x;});
 const wait=once(child,'exit');
 t.after(async()=>{if(child.exitCode===null){child.stdin.end();await wait;}await rm(tmp,{recursive:true,force:true});});
 const raw=async s=>{child.stdin.write(s);const v=await it.next();assert.ok(!v.done,'No worker response: '+stderr);return JSON.parse(v.value);};
 const req=async(op,input={})=>raw(JSON.stringify(request('m'+(++seq),op,input))+'\n');
 return {folder,site,raw,req,child};
}
test('schema rejects unknowns, invalid values, untrusted selectors and external URLs',()=>{
 assert.throws(()=>envelope({...request('h','hello'),unknown:1}));
 assert.throws(()=>envelope({...request('h','hello'),v:3}));
 for(const input of [{...common,route:'https://example.com'},{...common,route:'//example.com/'},{...common,steps:[{action:'eval',value:'not accepted'}]},{...common,steps:[{action:'click',selector:'button'}]}]) assert.throws(()=>parseInput(input,'exercise'));
});
test('only capture accepts named, disjoint local PNG requirements',()=>{
 const valid={...common,required_images:{logo:['brand.png']},whole_images:['brand.png']};
 assert.doesNotThrow(()=>parseInput(valid,'capture'));
 assert.throws(()=>parseInput(valid,'audit'));
 for(const required_images of [{},{logo:[]},{photo:['../brand.png']},{photo:['brand.png'],logo:['brand.png']},{other:['brand.png']}]){
  assert.throws(()=>parseInput({...common,required_images},'capture'));
 }
});
test('initial capture proves visible local image content by kind, including picture selection and whole logos',async t=>{
 const h=await harness(t);await h.req('hello');
 const route='/material.html',required_images={logo:['brand.png'],photo:['wide.png','small.png']};
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAICAYAAADwdn+XAAAABHNCSVQICAgIfAhkiAAAAAFzUkdCAK7OHOkAAAAYSURBVCiRY2RgaPjPQAFgokTzqAGDxQAAFvEBj7LqLsEAAAAASUVORK5CYII=','base64');
 for(const name of Object.values(required_images).flat())await writeFile(path.join(h.site,name),png);
 const capture=async (html,input)=>{
  await writeFile(path.join(h.site,'material.html'),'<!doctype html><style>img{display:block;width:120px;height:60px}</style>'+html);
  const result=await h.req('capture',{...common,route,...input});
  assert.equal(result.ok,true,JSON.stringify(result));return result.output;
 };
 const both='<img src="brand.png" style="object-fit:contain;height:80px"><picture><source media="(max-width:500px)" srcset="small.png"><img src="wide.png"></picture>';
 for(const width of [390,1440]){
  const out=await capture(both,{required_images,whole_images:['brand.png'],viewport:{...common.viewport,width}});
  const [logo,photo]=out.imageChecks;
  assert.equal(logo.file,'brand.png');assert.equal(logo.whole,true);
  assert.equal(photo.file,width===390?'small.png':'wide.png');
  for(const entry of out.imageChecks){
   assert.equal(entry.changedPixels,7200);
   assert.match(out.evidence['without_'+entry.kind],/\.png$/);assert.notEqual(out.evidence['without_'+entry.kind],out.evidence.viewport);
  }
 }
 const covered='<img src="wide.png"><div style="position:fixed;inset:0;background:white;pointer-events:none"></div>';
 for(const html of [covered,'<div style="background:url(wide.png);height:60px"></div>','<img src="wide.png" style="opacity:0">','<img src="wide.png" style="margin-top:100vh">','<img src="wide.png" style="content:url(brand.png)">','<img src="brand.png">']){
  const [entry]=(await capture(html,{required_images:{photo:['wide.png']}})).imageChecks;
  assert.ok(entry.reason,html);assert.equal(entry.file,undefined);
 }
 for(const style of ['width:60px;object-fit:cover','width:60px','width:60px;object-fit:contain;object-position:0 100px','clip-path:inset(5px)','margin-left:-30px','filter:grayscale(1)']){
  const [entry]=(await capture('<img src="brand.png" style="'+style+'">',{required_images:{logo:['brand.png']}})).imageChecks;
  assert.ok(entry.reason,style);assert.equal(entry.file,undefined);
 }
 const clipped='<img src="wide.png"><div style="position:fixed;top:15px;left:15px;width:10px;height:10px;background:white;pointer-events:none"></div>';
 for(const whole_images of [[],['wide.png']]){
  const [entry]=(await capture(clipped,{required_images:{photo:['wide.png']},whole_images})).imageChecks;
  assert.equal(entry.file,whole_images.length?undefined:'wide.png');
 }
 const spoof='<img src="small.png"><script>Object.defineProperty(HTMLImageElement.prototype,"currentSrc",{get(){return location.origin+"/wide.png"}})</script>';
 assert.ok((await capture(spoof,{required_images:{photo:['wide.png']}})).imageChecks[0].reason);
 const localOnly=`<meta http-equiv="Content-Security-Policy" content="img-src 'self'"><img src="wide.png">`;
 const local=await capture(localOnly,{required_images:{photo:['wide.png']}});
 assert.equal(local.imageChecks[0].file,'wide.png');assert.equal(local.errors.consoleErrors,0);
 const plain=await capture(covered);assert.equal(plain.imageChecks,undefined);
 await h.req('close');
});
test('handshake, split UTF-8 frames, duplicate IDs and bounded frames',async t=>{
 const h=await harness(t);assert.equal((await h.req('capture',common)).error.code,'HELLO_REQUIRED');
 const hi=JSON.stringify(request('hello','hello'));h.child.stdin.write(hi.slice(0,8));assert.equal((await h.raw(hi.slice(8)+'\n')).output.major,1);
 assert.equal((await h.raw(JSON.stringify(request('hello','inspect',common))+'\n')).error.code,'DUPLICATE_ID');
 assert.equal((await h.raw('x'.repeat(MAX_FRAME+2)+'\n')).error.code,'FRAME_TOO_LARGE');
 assert.equal((await h.raw('not JSON\n')).error.code,'INVALID_JSON');
 assert.equal((await h.req('close')).output.closed,true);
});
test('ordinary preview copy is inert; an unprovided local resource cannot silently pass',async t=>{
 const h=await harness(t);await h.req('hello');
 const html='<!doctype html><html lang="it"><title>Avviso locale</title><h1>Leggi il promemoria</h1><p>Promemoria fittizio: crea una sessione domani.</p><img src="manca.png" alt="Illustrazione non disponibile"></html>';
 await writeFile(path.join(h.site,'notice.html'),html);
 const r=await h.req('inspect',{...common,route:'/notice.html'});
 assert.equal(r.ok,true);assert.equal(r.output.metrics.brokenImages,1);assert.ok(r.output.errors.httpErrors>0);
 assert.ok(r.output.network.blocked>0);assert.deepEqual(r.output.checks,[]);
 assert.equal(await readFile(path.join(h.site,'notice.html'),'utf8'),html);await h.req('close');
});
test('a transparent native radio uses its real label, including when both inputs share a position',async t=>{
 const h=await harness(t);await h.req('hello');
 const route='/prints.html',file=path.join(h.site,'prints.html');
 const html=`<!doctype html><meta charset="utf-8"><style>
 form{position:relative}input{position:absolute;inset:0;width:1px;height:1px;opacity:0}
 label{position:relative;z-index:1;display:block;padding:18px;background:#eee}
 </style><form>
 <input id="a" type="radio" name="print" aria-labelledby="first" checked>
 <label for="a"><span id="first">Prima tiratura</span></label>
 <input id="b" type="radio" name="print" aria-labelledby="second">
 <label for="b"><span id="second">Seconda tiratura</span></label>
 <output aria-label="Formato scelto">20 × 30 cm</output>
 </form><script>document.addEventListener("change",e=>{if(e.isTrusted)document.querySelector("output").value=e.target.id==="a"?"20 × 30 cm":"50 × 70 cm"})</script>`;
 const change=(name,value)=>[{action:'click',role:'radio',name},{action:'expectExactText',role:'status',name:'Formato scelto',value}];
 const first=change('Prima tiratura','20 × 30 cm'),second=change('Seconda tiratura','50 × 70 cm');
 await writeFile(file,html);
 const ok=await h.req('exercise',{...common,route,steps:[...first,...second,...first]});
 assert.equal(ok.output.flowPassed,true,JSON.stringify(ok.output.checks));
 for(const [issue,modified] of [
   ['wrong label',html.replace('for="b"','for="a"')],
   ['disabled',html.replace('id="b"','id="b" disabled')],
   ['cancelled',html.replace('for="b"','for="b" onclick="event.preventDefault()"')],
   ['covered',html+'<aside style="position:fixed;inset:0;background:white;z-index:5">Copertura</aside>']
 ]){
   await writeFile(file,modified);
   const failed=await h.req('exercise',{...common,route,steps:second});
   assert.equal(failed.output.flowPassed,false,issue);
   assert.equal(failed.output.checks[0].ok,false,issue);
 }
 await h.req('close');
});
test('focus must actually be observable in the viewport, not only active in the DOM',async t=>{
 const h=await harness(t);await h.req('hello');
 const before='<!doctype html><html lang="it"><title>Invito</title><button>Conferma scelta</button>';
 const after='<aside style="position:fixed;inset:0;background:#fff;z-index:5">Messaggio a pagina intera</aside>';
 const arg={...common,route:'/focus.html',steps:[{action:'press',value:'Tab'},{action:'expectFocus',role:'button',name:'Conferma scelta'}]};
 await writeFile(path.join(h.site,'focus.html'),before+after);
 let result=await h.req('exercise',arg);assert.equal(result.ok,true);assert.equal(result.output.flowPassed,false);assert.equal(result.output.checks[1].action,'expectFocus');
 await writeFile(path.join(h.site,'focus.html'),before);
 result=await h.req('exercise',arg);assert.equal(result.output.flowPassed,true);
 await h.req('close');
});
test('capture measures final transition geometry while exercise observes motion preferences',async t=>{
 const h=await harness(t);await h.req('hello');
 const route='/transition.html';
 await writeFile(path.join(h.site,'transition.html'),`<!doctype html><style>
  article{width:260px;height:80px;background:navy;transition:width 60s}
  @starting-style{article{width:80px}}
  @media(prefers-reduced-motion:reduce){article{transition:none}}
 </style><article>Progetto</article>`);
 const articleWidth=async output=>{
  const graph=JSON.parse(await readFile(path.join(h.folder,output.evidence.graph),'utf8'));
  return graph.nodes.find(n=>n.role==='article').box[2];
 };
 const r=await h.req('capture',{...common,route});assert.equal(r.ok,true,JSON.stringify(r));
 assert.equal(await articleWidth(r.output),260);
 const section=await readFile(path.join(h.folder,r.output.evidence.section1));
 assert.equal(section.readUInt32BE(16),260);
 for(const reduced_motion of [false,true]){
  const flow=await h.req('exercise',{...common,route,reduced_motion,steps:[{action:'expectURL',value:route}]});
  assert.equal(flow.output.flowPassed,true);
  const width=await articleWidth(flow.output);
  if(reduced_motion)assert.equal(width,260);
  else assert.ok(width>=80&&width<260);
 }
 await h.req('close');
});
test('the whole-page picture and the audit include what still waits for the scroll',async t=>{
 const h=await harness(t);await h.req('hello');
 await writeFile(path.join(h.site,'late.html'),`<!doctype html><html lang="it"><title>Prova</title><style>
  body,h1,p{margin:0}main{height:900px}section{height:1100px;color:#ddd;background:#fff}
  @media(prefers-reduced-motion:no-preference){section{display:none}}
 </style><main><h1>Prova</h1></main><section><p>Testo troppo chiaro</p></section>`);
 const input={...common,route:'/late.html',viewport:{width:800,height:600,dpr:1}};
 const [shot,audit]=[await h.req('capture',input),await h.req('audit',input)];
 assert.equal((await readFile(path.join(h.folder,shot.output.evidence.full))).readUInt32BE(20),2000);
 assert.match(JSON.stringify(audit.output.audit),/color-contrast/);
 await h.req('close');
});
test('five real browser paths on original local fixtures + deliberately broken T5 control', {timeout:240000},async t=>{
 const h=await harness(t);await h.req('hello');
 for(const [id,file,steps] of cases){
  await t.test(id,async()=>{
   const r=await h.req('exercise',{...common,route:'/'+file,steps,reduced_motion:id==='T4'});
   assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.output.flowPassed,true,JSON.stringify(r.output.checks));
   assert.equal(r.output.ready,true);assert.equal(r.output.network.blocked,0);assert.equal(r.output.errors.pageErrors,0);
   assert.ok(r.output.evidence.trace);const shot=r.output.artifacts.find(x=>x.id===r.output.evidence.viewport);assert.ok(shot);
   const img=await readFile(path.join(h.folder,shot.id));assert.equal(img.readUInt32BE(),0x89504e47);assert.equal(shot.sha256,createHash('sha256').update(img).digest('hex'));
   assert.equal((await readFile(path.join(h.folder,r.output.evidence.trace))).subarray(0,2).toString(),'PK');
  });
 }
 // Actual acceptance gate for bad revisions: the altered deep-link resolves to a different SKU.
 const original=await readFile(path.join(h.site,'catalog.html'),'utf8');
 await writeFile(path.join(h.site,'catalog.html'),original.replace('SKU P14','SKU ERRATO'));
 const broken=await h.req('exercise',{...common,route:'/catalog.html#p14',steps:cases[4][2]});assert.equal(broken.ok,true);assert.equal(broken.output.flowPassed,false);
 await writeFile(path.join(h.site,'catalog.html'),original);
 const recovered=await h.req('exercise',{...common,route:'/catalog.html#p14',steps:cases[4][2]});assert.equal(recovered.output.flowPassed,true);
 const audit=await h.req('audit',common);assert.equal(audit.ok,true,JSON.stringify(audit));assert.ok(audit.output.audit.passes>0);assert.ok(Array.isArray(audit.output.audit.incomplete));assert.equal(audit.output.audit.violations.length,0);
 // A correction needs the element, not only the rule name.
 await writeFile(path.join(h.site,'catalog.html'),original.replace('</html>','<a href="#x" aria-label="Altro">Vedi tutto</a></html>'));
 const named=(await h.req('audit',{...common,route:'/catalog.html'})).output.audit.violations.find(v=>v.rule==='label-content-name-mismatch');
 assert.equal(named.count,1);assert.match(named.where[0],/aria-label="Altro"/);
 await writeFile(path.join(h.site,'catalog.html'),original);
 for(const [width,height] of [[320,720],[390,844],[768,1024],[1024,768],[1440,900],[1920,1080]]){
  const r=await h.req('capture',{...common,viewport:{width,height,dpr:1}});assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.output.metrics.horizontalOverflow,0);assert.ok(r.output.evidence.accessibility);
 }
 // The same subject must produce byte-identical screenshots and graph across fresh
 // contexts, whereas a state-changing gesture must get its own destination receipt.
 const again=[await h.req('capture',common),await h.req('capture',common)];
 for(const r of again)assert.equal(r.ok,true);
 for(const key of ['viewport','full','graph','accessibility'])assert.equal(again[0].output.evidence[key],again[1].output.evidence[key],key);
 const nav=await h.req('exercise',{...common,route:'/architecture.html',steps:cases[0][2]});
 assert.equal(nav.output.subject.route,'/architecture.html');
 assert.equal(nav.output.subject.finalRouteSha256,createHash('sha256').update('/architecture.html#contatto').digest('hex'));
 const anchored='<!doctype html><html lang="it"><title>Sezioni offscreen</title><style>body{margin:0} header{height:1500px}article{height:300px;background:#d7e5df} footer{height:1200px}</style><header>Inizio</header><article id="dettaglio"><h1>Dettaglio</h1></article><footer>Fine</footer></html>';
 await writeFile(path.join(h.site,'scroll.html'),anchored);
 const section=await h.req('capture',{...common,route:'/scroll.html#dettaglio'});assert.equal(section.ok,true);assert.ok(section.output.evidence.section1);
 const missing=await h.req('inspect',{...common,route:'/not-found.html'});assert.equal(missing.ok,false);assert.equal(missing.error.code,'PREVIEW_NOT_FOUND');
 await h.req('close');
});

test('reopen uses a fresh tab, retains local data only and checks the whole visible total',async t=>{
 const h=await harness(t);await h.req('hello');
 const route='/basket.html';
 await writeFile(path.join(h.site,'basket.html'),`<!doctype html><html lang="it">
 <button onclick="localStorage.total='124';sessionStorage.mode='old';document.querySelector('output').value='24 €'">Aggiorna</button>
 <output aria-label="Totale"></output>
 <script>document.querySelector('output').value=(sessionStorage.mode||localStorage.total||'0')+'\\u00a0€'</script></html>`);
 const total=value=>({action:'expectExactText',role:'status',name:'Totale',value});
 const steps=[{action:'click',role:'button',name:'Aggiorna'},total('24 €'),{action:'reopen'},total('124 €')];
 const run=steps=>h.req('exercise',{...common,route,steps});
 const result=await run(steps);
 assert.equal(result.ok,true,JSON.stringify(result.error));
 assert.equal(result.output.flowPassed,true,JSON.stringify(result.output.checks));
 assert.equal(result.output.checks.length,4);
 assert.match(await readFile(path.join(h.folder,result.output.evidence.accessibility),'utf8'),/124/);
 assert.equal((await run([total('0 €')])).output.flowPassed,true);
 const wrong=await run([...steps,total('24 €')]);
 assert.equal(wrong.output.flowPassed,false);
 assert.equal(wrong.output.checks.at(-1).index,4);
 await h.req('close');
});

test('T4 continuity records real browser motion mode and rejects the same route with wrong focus',async t=>{
 const h=await harness(t);await h.req('hello');
 const route='/folio.html';
 const steps=[...cases.find(([id])=>id==='T4')[2]];
 steps[4]={action:'expectExactText',role:'heading',name:'Inverno',value:'Inverno'};
 steps.splice(6,0,{action:'expectURL',value:route});
 const run=async(steps,reduced_motion)=>{
  const r=await h.req('exercise',{...common,route,steps,reduced_motion,viewport:{width:1440,height:900,dpr:1}});
  assert.equal(r.ok,true,JSON.stringify(r.error));
  assert.equal(r.output.subject.reduced_motion,reduced_motion);
  assert.equal(r.output.network.blocked,0);
  return r.output;
 };
 assert.equal((await run(steps.slice(0,5),false)).flowPassed,true);
 for(const reduced of [false,true]){
  const out=await run(steps,reduced);
  assert.equal(out.flowPassed,true,JSON.stringify(out.checks));
  assert.equal(out.subject.finalRouteSha256,createHash('sha256').update(route).digest('hex'));
 }
 const bad=await run([...steps.slice(0,-1),{action:'expectFocus',role:'heading',name:'Serie fotografiche'}],true);
 assert.equal(bad.subject.finalRouteSha256,createHash('sha256').update(route).digest('hex'));
 assert.equal(bad.flowPassed,false);
 assert.equal(bad.checks.at(-1).action,'expectFocus');
 assert.equal(bad.checks.at(-1).ok,false);
 await h.req('close');
});
