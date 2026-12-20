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
test('browser finder only accepts absolute executable paths',async t=>{
 const tmp=await mkdtemp(join(tmpdir(),'dh-browser-'));t.after(()=>rm(tmp,{recursive:true,force:true}));const filename=join(tmp,'chromium');await writeFile(filename,'#!/bin/sh\nexit 0');await chmod(filename,0o700);
 assert.equal(await findBrowser({PATH:tmp},'linux'),filename);await assert.rejects(findBrowser({DESIGN_HARNESS_BROWSER:'../chromium'},'linux'));
});
