import assert from 'node:assert/strict';
import test from 'node:test';
import {startBridge} from '../server.mjs';

test('desktop memory wire is opt-in, project-bound, bounded and denies extra capabilities',async t=>{
  const seen=[];
  const bridge=await startBridge({invoke:async envelope=>{
    seen.push(envelope);
    return {v:1,id:envelope.id,ok:true,output:{}};
  }});
  t.after(()=>bridge.close());
  const headers={'content-type':'application/json',origin:bridge.origin};
  const post=(path,input,extra={})=>fetch(bridge.origin+path,{method:'POST',headers:{...headers,...extra},body:JSON.stringify(input)});
  const login=await post('/session',{ticket:new URL(bridge.url).hash.slice(1)});
  assert.equal(login.status,200);await login.json();
  const cookie=login.headers.get('set-cookie').split(';',1)[0], project_id='fictional-project';
  const id='a'.repeat(32), req=command=>({v:1,id:'fixture',op:'client_memory.manage',input:{project_id,command}});
  const allowed=[{action:'list'},{action:'get',id},{action:'create',preferences:['caffè']},
    {action:'replace',id,expected_revision:2,preferences:[]},{action:'delete',id,expected_revision:3,confirm:true}];
  for(const cmd of allowed){
    const res=await post('/rpc',req(cmd),{cookie});
    assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');await res.json();
  }
  assert.deepEqual(seen.map(v=>v.input.command),allowed);
  const disallowed=[{action:'get',id,external:true},{action:'list',project_id},{action:'get',id:'..'},
    {action:'create',preferences:['€'.repeat(171)]},{action:'create',preferences:Array(13).fill('a')},
    {action:'replace',id,expected_revision:0,preferences:[]},{action:'replace',id,expected_revision:2**32,preferences:[]},
    {action:'delete',id,expected_revision:1,confirm:false},{action:'delete',id,expected_revision:1,confirm:'true'},
    {action:'delegate',id},{action:'export',id}];
  const bad=[
    ...disallowed.map(req),
    {...req({action:'list'}),input:{...req({action:'list'}).input,session_id:'not-authority'}},
    {...req({action:'list'}),input:{command:{action:'list'}}},
    {...req({action:'get',id}),op:'memory.get'}
  ];
  for(const value of bad){
    const res=await post('/rpc',value,{cookie});
    assert.equal(res.status,400);await res.json();
  }
  assert.equal((await post('/rpc',req({action:'list'}))).status,403);
  assert.equal((await post('/rpc',req({action:'list'}),{cookie,origin:'http://untrusted.invalid'})).status,403);
  assert.deepEqual(seen.map(v=>v.input.command),allowed);
});
