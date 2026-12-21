import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,readFile,rm,writeFile,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startBridge,rpcRequest} from '../server.mjs';
import {findBrowser} from '../launcher.mjs';
async function context(t,invoke=async r=>({v:1,id:r.id,ok:true,output:{projects:[],sessions:[]}})){
 const b=await startBridge({invoke});t.after(()=>b.close());const ticket=new URL(b.url).hash.slice(1);
 const post=(route,d,extra={})=>fetch(b.origin+route,{method:'POST',headers:{Origin:b.origin,'Content-Type':'application/json',...extra},body:JSON.stringify(d)});
 const login=async()=>{const r=await post('/session',{ticket});assert.equal(r.status,200);const h=r.headers.get('set-cookie');assert.match(h,/HttpOnly; SameSite=Strict; Path=\/rpc$/);return h.split(';')[0];};
 return {...b,ticket,post,login};
}
const request=(op='workspace.get',input={})=>({v:1,id:'a3c2',op,input});
test('client shell and public assets have no secrets, CSP or third party dependencies',async t=>{
 const b=await context(t);for(const path of ['/','/app.js','/style.css','/mark.svg']){const r=await fetch(b.origin+path);assert.equal(r.status,200);assert.equal(r.headers.get('x-frame-options'),'DENY');assert.match(r.headers.get('content-security-policy'),/connect-src 'self'/);assert.ok(!(await r.text()).includes(b.ticket));}
});
test('single-use bootstrap, matching host and origin, protected RPC',async t=>{
 const b=await context(t);assert.equal((await b.post('/rpc',request())).status,403);assert.equal((await b.post('/session',{ticket:'bad'})).status,403);
 assert.equal((await b.post('/session',{ticket:b.ticket},{Origin:'https://example.org'})).status,403);
 assert.equal(await new Promise((ok,no)=>{const req=http.request(b.origin+'/session',{method:'POST',headers:{Host:'localhost',Origin:b.origin,'Content-Type':'application/json'}},res=>{res.resume();ok(res.statusCode)});req.on('error',no);req.end(JSON.stringify({ticket:b.ticket}));}),403);
 const cookie=await b.login();assert.equal((await b.post('/session',{ticket:b.ticket})).status,403);
 assert.equal((await b.post('/rpc',request(),{Cookie:cookie})).status,200);assert.equal((await b.post('/rpc',request(),{Cookie:cookie,Origin:'null'})).status,403);
 assert.equal((await b.post('/rpc',request('not_supported'),{Cookie:cookie})).status,400);
});
test('studio exposes only local inspection, research and human decisions',async t=>{
 const seen=[];
 const b=await context(t,async v=>{seen.push(v.input.command.action);return {v:1,id:v.id,ok:true,output:{}}});
 const Cookie=await b.login();
 const submit=command=>b.post('/rpc',request('studio',{project_id:'p',session_id:'s',command}),{Cookie});
 const allowed=['get','picture','favorite','note','reject_all','choose','research','capture','compare','diagnose','restore'];
 for(const action of allowed)assert.equal((await submit({action})).status,200);
 assert.equal((await submit({action:'contrast',assessment:{author:'user'}})).status,200);
 for(const assessment of [undefined,null,{}, {author:'agent'}, {author:'USER'}, {author:['user']}]){
  assert.equal((await submit({action:'contrast',author:'user',assessment})).status,400);
 }
 for(const command of [null,[],{},...['import','compose','extend','context','handoff','approve','implement','plan','recheck','__proto__'].map(action=>({action}))]){
  assert.equal((await submit(command)).status,400);
 }
 assert.deepEqual(seen,[...allowed,'contrast']);
});
test('studio bridge preserves local exploration without forwarding development or the external trial',async t=>{
 const seen=[];
 const b=await context(t,async v=>{seen.push(v.input.command);return {v:1,id:v.id,ok:true,output:{}}});
 const Cookie=await b.login();
 const submit=command=>b.post('/rpc',request('studio',{project_id:'fixture-project',session_id:'fixture-session',command}),{Cookie});
 const explore={action:'explore',revision:4,max_studies:1,max_calls:2,max_seconds:180,max_new_tokens:384};
 // Inert contract examples: the callback only counts forwarding; no engine or model is started.
 const forbidden=[
  {...explore,develop:'sample-board'},
  {...explore,develop:{inspect:'sample-version',viewport:'390x844'}},
  {...explore,develop:{inspect:'sample-version',viewport:'390x844',revise_on_diagnosis:true}},
  {...explore,develop:{revise:'sample-version'}},
  {...explore,develop:null},
  {...explore,engine:'codex_sol'}
 ];
 const denied=[];
 for(const command of forbidden){
  const res=await submit(command);
  denied.push({status:res.status,ok:(await res.json()).ok});
 }
 assert.equal(seen.length,0,'Restricted Studio commands must not reach the engine callback');
 assert.deepEqual(denied,forbidden.map(()=>({status:400,ok:false})));
 const qwen={...explore,engine:'qwen3_vl'};
 const allowed=[
  explore,{...explore,engine:'compact'},qwen,
  {...qwen,study_id:'sample-study',max_calls:1},
  {...qwen,review:['sample-first','sample-second'],max_studies:0,max_calls:1},
  {...qwen,extend:{id:'sample-first',frame:'mobile'},max_studies:0,max_calls:1}
 ];
 for(const command of allowed){
  const res=await submit(command);
  assert.equal(res.status,200);
  assert.equal((await res.json()).ok,true);
 }
 assert.deepEqual(seen,allowed);
});
test('library is confined to the project and has no import, paths or outbound search',async t=>{
 const seen=[];
 const b=await context(t,async v=>{seen.push(v.input.command.action);return {v:1,id:v.id,ok:true,output:{}}});
 const Cookie=await b.login();
 const submit=command=>b.post('/rpc',request('library',{project_id:'p',command}),{Cookie});
 for(const command of [{action:'list'},{action:'methods'},{action:'picture',id:'sample'},{action:'search',query:{task:'leggere'}}]){
  assert.equal((await submit(command)).status,200);
 }
 for(const command of [{action:'import'},{action:'font_import'},{action:'picture',file:'/non-ammesso'},
  {action:'search',query:{},external:true},{action:'remove'},null]){
  assert.equal((await submit(command)).status,400);
 }
 assert.deepEqual(seen,['list','methods','picture','search']);
});
test('vision revocation requires the exact source, digest and user confirmation',async t=>{
 const seen=[];
 const b=await context(t,async v=>{seen.push(v.input.command);return {v:1,id:v.id,ok:true,output:{}}});
 const Cookie=await b.login();
 const valid={action:'revoke_codex_vision',id:'marca-01',sha256:'a'.repeat(64),confirm:true};
 const submit=extra=>b.post('/rpc',request('library',{project_id:'p',command:{...valid,...extra}}),{Cookie});
 for(const change of [{confirm:false},{confirm:undefined},{sha256:''},{id:'/'},{id:'..'},{external:true}]){
  assert.equal((await submit(change)).status,400);
 }
 assert.equal((await submit({})).status,200);
 assert.deepEqual(seen,[valid]);
});
test('only a bounded derivative of a library ID can be requested from the window',async t=>{
 const seen=[];
 const b=await context(t,async v=>{seen.push(v.input.command);return {v:1,id:v.id,ok:true,output:{}}});
 const Cookie=await b.login();
 const valid={action:'derive',parent_id:'studio.brand',id:'light',width:600,height:400,focus_x:0,focus_y:1,brightness:115};
 const submit=extra=>b.post('/rpc',request('library',{project_id:'p',command:{...valid,...extra}}),{Cookie});
 for(const change of [{file:'raw'},{external:true},{parent_id:'../original'},{id:'a.jpg'},{id:'open-image'},{focus_x:-1},
  {width:8000,height:8000},{height:1.5},{brightness:180},{focus_y:'1'},{brightness:undefined}]){
  assert.equal((await submit(change)).status,400);
 }
 assert.equal((await submit({})).status,200);
 assert.deepEqual(seen,[valid]);
});
test('client input size is bounded and query strings are rejected',async t=>{
 const b=await context(t);let ck=await b.login();assert.equal((await b.post('/rpc',request('message.send',{text:'x'.repeat(100_000)}),{Cookie:ck})).status,413);
 assert.equal((await fetch(b.origin+'/?query=1')).status,400);
});
test('preview is opaque, private, ephemeral, cannot run script or fetch externals',async t=>{
 const html='<link rel="stylesheet" href="theme/public.css"><h1>Anteprima locale di test</h1>', css='h1 {color:seagreen}',output={html,assets:{
  'theme/public.css':{media:'text/css',b64:Buffer.from(css).toString('base64')},
  'omesso.css':{media:'text/css',b64:Buffer.alloc(512*1024+1).toString('base64')},
  'carrier.svg':{media:'image/svg+xml',b64:Buffer.from('<svg></svg>').toString('base64')},
  '../outside.css':{media:'text/css',b64:'YQ=='}}};
 const b=await context(t,async v=>({v:1,id:v.id,ok:true,output})),ck=await b.login();
 const r=await b.post('/rpc',request('preview.get',{project_id:'p',session_id:'s',candidate_id:'c'}),{Cookie:ck});
 const out=(await r.json()).output;assert.deepEqual(Object.keys(out),['url','captures','warnings']);assert.match(out.url,/^\/preview\/[a-zA-Z0-9_-]{32}\/index\.html$/);
 assert.equal(out.warnings.length,1);const base=new URL(out.url,b.origin);
 const page=await fetch(base);assert.match(await page.text(),/Anteprima locale di test/);assert.match(page.headers.get('content-security-policy'),/sandbox;.*script-src 'none'.*connect-src 'none'.*form-action 'none'/);
 assert.ok(page.headers.get('content-security-policy').includes(base.href.replace('index.html','')));
 assert.equal(page.headers.get('set-cookie'),null);
 const local=await fetch(new URL('theme/public.css',base));assert.equal(local.status,200);assert.equal(await local.text(),css);assert.equal(local.headers.get('content-type'),'text/css');
 for(const path of ['omesso.css','carrier.svg','../outside.css','not-in-bundle.css'])assert.equal((await fetch(new URL(path,base))).status,404);
 for(let i=0;i<12;i++)await b.post('/rpc',request('preview.get'),{Cookie:ck});
 assert.equal((await fetch(base)).status,404);
});
test('one shot CLI protocol: Unicode, stderr separation, strict reply identity',async t=>{
 const tmp=await mkdtemp(join(tmpdir(),'dh-spazio è '));t.after(()=>rm(tmp,{force:true,recursive:true}));const path=join(tmp,'engine.mjs');
 await writeFile(path,`let a='';for await(const s of process.stdin)a+=s;const r=JSON.parse(a);process.stderr.write('fixture diagnostic');console.log(JSON.stringify({v:1,id:r.id,ok:true,output:{note:r.input.note}}));`);
 const out=await rpcRequest(process.execPath,request('workspace.get',{note:'due\nrighe è'}),{inputArgs:[path],timeout:3000});assert.equal(out.output.note,'due\nrighe è');
 await writeFile(path,`console.log(JSON.stringify({v:1,id:"other",ok:true,output:{}}))`);await assert.rejects(rpcRequest(process.execPath,request(),{inputArgs:[path]}),{code:'ENGINE_PROTOCOL'});
});
test('handoff reports missing binary and bounds noisy or hung children',async t=>{
 const tmp=await mkdtemp(join(tmpdir(),'dh-slow-'));t.after(()=>rm(tmp,{force:true,recursive:true}));
 await assert.rejects(rpcRequest(join(tmp,'missing'),request()),{code:'ENGINE_UNAVAILABLE'});
 const p=join(tmp,'bad.mjs');await writeFile(p,"setTimeout(()=>{},16000)");await assert.rejects(rpcRequest(process.execPath,request(),{inputArgs:[p],timeout:100}),{code:'ENGINE_TIMEOUT'});
 await writeFile(p,"process.stdout.write('a'.repeat(5*1024*1024))");await assert.rejects(rpcRequest(process.execPath,request(),{inputArgs:[p]}),{code:'OUTPUT_LIMIT'});
});
test('only studio and library PNG replies may cross 4 MiB and all stay bounded',async()=>{
 const large=(command,op='studio')=>rpcRequest(process.execPath,request(op,{command}),{inputArgs:['-e',
  "process.stdin.resume(); console.log(JSON.stringify({v:1,id:'a3c2',ok:true,output:{png:'x'.repeat("+command.size+"*1024*1024)}}))"]});
 await assert.rejects(large({action:'get',size:5}),{code:'OUTPUT_LIMIT'});
 await assert.rejects(large({action:'list',size:5},'library'),{code:'OUTPUT_LIMIT'});
 assert.equal((await large({action:'picture',size:5},'library')).output.png.length,5*1024*1024);
 await assert.rejects(large({action:'picture',size:24},'library'),{code:'OUTPUT_LIMIT'});
 assert.equal((await large({action:'capture',size:5})).output.png.length,5*1024*1024);
 await assert.rejects(large({action:'capture',size:24}),{code:'OUTPUT_LIMIT'});
 assert.equal((await large({action:'compare',size:5})).output.png.length,5*1024*1024);
 assert.equal((await large({action:'picture',size:5})).output.png.length,5*1024*1024);
 await assert.rejects(large({action:'picture',size:45}),{code:'OUTPUT_LIMIT'});
});
test('private font files require matching extensions, MIME types and sfnt signatures',async t=>{
 const font=await readFile(new URL('../public/fonts/Lora_400Regular.ttf',import.meta.url));
 const otf=Buffer.from(font);otf.write('OTTO');
 const assets={'body.ttf':{media:'font/ttf',b64:font.toString('base64')},
  'label.otf':{media:'font/otf',b64:otf.toString('base64')},
  'wrong.ttf':{media:'font/ttf',b64:otf.toString('base64')},
  'short.otf':{media:'font/otf',b64:Buffer.from('OTTO').toString('base64')},
  'bad.otf':{media:'font/ttf',b64:font.toString('base64')}};
 const b=await context(t,async v=>({v:1,id:v.id,ok:true,output:{html:'<p>Test</p>',assets}}));
 const Cookie=await b.login();
 const {output}=await (await b.post('/rpc',request('preview.get'),{Cookie})).json();
 for(const file of Object.keys(assets)){
  const res=await fetch(new URL(file,b.origin+output.url));
  if(file==='body.ttf'||file==='label.otf'){
   assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),assets[file].media);
   assert.equal(res.headers.get('access-control-allow-origin'),'null');
  }else assert.equal(res.status,404);
 }
});
test('browser finder only accepts absolute executable paths',async t=>{
 const tmp=await mkdtemp(join(tmpdir(),'dh-browser-'));t.after(()=>rm(tmp,{recursive:true,force:true}));const filename=join(tmp,'chromium');await writeFile(filename,'#!/bin/sh\nexit 0');await chmod(filename,0o700);
 assert.equal(await findBrowser({PATH:tmp},'linux'),filename);await assert.rejects(findBrowser({DESIGN_HARNESS_BROWSER:'../chromium'},'linux'));
});
