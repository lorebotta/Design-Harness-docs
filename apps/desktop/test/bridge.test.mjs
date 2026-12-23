import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import {startBridge} from '../server.mjs';

const scope={project_id:'p',session_id:'s'};
async function open(invoke){
  const bridge=await startBridge({invoke}),{origin}=bridge;
  const post=(path,body,headers={})=>fetch(origin+path,{method:'POST',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(body)});
  const first=await post('/session',{ticket:new URL(bridge.url).hash.slice(1)});
  const cookie=first.headers.get('set-cookie').split(';')[0];
  const rpc=async(op,input)=>{const r=await post('/rpc',{v:1,id:'t',op,input},{cookie});return {status:r.status,...await r.json()};};
  return {...bridge,post,rpc,cookie};
}
const ok=(v,output)=>({v:1,id:v.id,ok:true,output});

test('only this window, from this address, with its one-use ticket, can talk to the engine',async()=>{
  const seen=[],b=await open(async v=>{seen.push(v.op);return ok(v,{});});
  try{
    assert.equal((await b.post('/session',{ticket:new URL(b.url).hash.slice(1)})).status,403);
    assert.equal((await b.post('/rpc',{v:1,id:'t',op:'workspace.get',input:{}})).status,403);
    assert.equal((await b.post('/rpc',{},{cookie:b.cookie,origin:'https://evil.example'})).status,403);
    const {port}=new URL(b.origin);
    const status=await new Promise(done=>http.get({host:'127.0.0.1',port,path:'/',headers:{host:'evil.example'}},r=>{r.resume();done(r.statusCode);}));
    assert.equal(status,403);
    assert.deepEqual(seen,[]);
    assert.equal((await b.rpc('workspace.get',{})).ok,true);
  }finally{await b.close();}
});
test('the window reaches only the commands of its own path',async()=>{
  const b=await open(async v=>ok(v,{}));
  try{
    for(const action of ['get','picture','choose','reject_all','restore','deliver','stop_exploration'])
      assert.equal((await b.rpc('studio',{...scope,command:{action}})).ok,true,action);
    for(const action of ['site','implement','explore','export_bundle','plan',undefined])
      assert.equal((await b.rpc('studio',{...scope,command:{action}})).status,400,String(action));
    for(const op of ['provider.status','provider.open'])assert.equal((await b.rpc(op,{provider:'claude'})).ok,true,op);
    for(const op of ['version.apply','library','pr1.message','constructor'])assert.equal((await b.rpc(op,scope)).status,400,op);
    assert.equal((await b.rpc('studio',{project_id:'../x',session_id:'s',command:{action:'get'}})).status,400);
  }finally{await b.close();}
});
test('long work answers at once, reports its end and never runs twice',async()=>{
  let finish;const calls=[];
  const b=await open(v=>{
    calls.push(v.input.command.action);
    return v.input.command.action==='propose'?new Promise(done=>{finish=()=>done({v:1,id:v.id,ok:false,error:{code:'PAGE_UNAVAILABLE',detail:'x'}});}):Promise.resolve(ok(v,{revision:1}));
  });
  try{
    assert.deepEqual((await b.rpc('studio',{...scope,command:{action:'propose'}})).output,{started:true});
    assert.deepEqual((await b.rpc('studio',{...scope,command:{action:'get'}})).output.job,{action:'propose',running:true,error:null});
    assert.equal((await b.rpc('studio',{...scope,command:{action:'realize'}})).status,409);
    finish();await new Promise(r=>setTimeout(r,20));
    const {job}=(await b.rpc('studio',{...scope,command:{action:'get'}})).output;
    assert.deepEqual([job.running,job.error.code],[false,'PAGE_UNAVAILABLE']);
    assert.deepEqual(calls,['propose','get','get']);
  }finally{await b.close();}
});
test('the finished page runs its own scripts and nothing else',async()=>{
  const b64=s=>Buffer.from(s).toString('base64');
  const b=await open(async v=>{
    assert.deepEqual(v.input.command,{action:'site',run_id:'r'});
    return ok(v,{files:{'index.html':{media:'text/html',b64:b64('<h1>Forno</h1>')},'Lora.ttf':{media:'font/ttf',b64:b64('x')},
      'run.js':{media:'text/javascript',b64:b64('x')},'../x.css':{media:'text/css',b64:b64('x')}}});
  });
  try{
    const {url}=(await b.rpc('preview.open',{...scope,run_id:'r'})).output,page=await fetch(b.origin+url),csp=page.headers.get('content-security-policy');
    assert.match(csp,/^sandbox allow-scripts;/);
    for(const rule of ["default-src 'none'","connect-src 'none'","form-action 'none'","frame-src 'none'","worker-src 'none'"])assert.ok(csp.includes(rule),rule);
    assert.ok(!/allow-same-origin|allow-popups|allow-top-navigation|allow-forms/.test(csp));
    assert.match(await page.text(),/<h1>Forno<\/h1>/);
    const font=await fetch(b.origin+url.replace('index.html','Lora.ttf'));
    assert.equal(font.headers.get('access-control-allow-origin'),'null');
    assert.equal((await fetch(b.origin+url.replace('index.html','run.js'))).status,404);
    assert.equal((await fetch(b.origin+'/preview/'+'a'.repeat(32)+'/index.html')).status,404);
    assert.match((await fetch(b.origin+'/')).headers.get('content-security-policy'),/script-src 'self'/);
  }finally{await b.close();}
});
