import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import http from 'node:http';
import {test} from 'node:test';
import {connect} from 'node:net';
import {chromium} from 'playwright';
import {gateway,settle} from '../site.mjs';

const tunnel=(proxy,target)=>new Promise((ok,no)=>{
  const u=new URL(proxy);
  http.request({host:u.hostname,port:u.port,method:'CONNECT',path:target})
    .on('connect',(res,socket,head)=>{if(head.length)socket.unshift(head);ok({status:res.statusCode,socket});}).on('error',no).end();
});

test('a page can only reach the public address that was checked',async t=>{
  const inside=createServer(s=>s.end('reached')).listen(0,'127.0.0.1');
  await new Promise(r=>inside.once('listening',r));t.after(()=>inside.close());
  const names={'good.example.com':['93.184.216.34'],'home.example.com':['192.168.1.1'],
    'mixed.example.com':['93.184.216.34','127.0.0.1'],'none.example.com':[]};
  const dialled=[];
  const gate=await gateway(async h=>names[h].map(address=>({address,family:4})),
    o=>{dialled.push(o);return connect(inside.address().port,'127.0.0.1');});
  t.after(()=>gate.close());
  for(const target of ['home.example.com:443','mixed.example.com:443','none.example.com:443','good.example.com:80',
    'good.example.com:22','127.0.0.1:443','[::1]:443','localhost:443','router.local:443']){
    const r=await tunnel(gate.url,target);r.socket.destroy();
    assert.equal(r.status,403,target);
  }
  assert.equal(dialled.length,0);
  const {status,socket}=await tunnel(gate.url,'good.example.com:443');
  assert.equal(status,200);
  assert.equal(String(await new Promise(r=>socket.once('data',r))),'reached');
  assert.deepEqual(dialled,[{host:'93.184.216.34',port:443}]);
  assert.equal(gate.stats().refused,9);
});

test('plain requests never leave the gateway',async t=>{
  const gate=await gateway(()=>assert.fail('no lookup'));t.after(()=>gate.close());
  const status=await new Promise(r=>http.get(gate.url+'/http://example.com/',x=>{x.resume();r(x.statusCode);}));
  assert.equal(status,403);
});

test('a social link called X is never taken for a close button',async t=>{
  const browser=await chromium.launch({executablePath:process.env.DESIGN_HARNESS_CHROMIUM||undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.setContent('<a href="https://x.com/forno" onclick="window.left=1;return false">X</a><button onclick="window.closed_=1">Rifiuta tutti</button>');
  await settle(page);
  assert.deepEqual(await page.evaluate(()=>[!!window.left,!!window.closed_]),[false,true]);
});
