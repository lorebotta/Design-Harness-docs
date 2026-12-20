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
