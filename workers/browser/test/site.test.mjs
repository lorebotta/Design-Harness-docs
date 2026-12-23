import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import http from 'node:http';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {connect} from 'node:net';
import {chromium} from 'playwright';
import {gateway,settle,shoot,study,unfold} from '../site.mjs';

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

test('the picture of a page reaches its end, or says that it does not',{timeout:90_000},async t=>{
  const browser=await chromium.launch({executablePath:process.env.DESIGN_HARNESS_CHROMIUM||undefined});
  const out=await mkdtemp(join(tmpdir(),'dh-shoot-'));
  t.after(async()=>{await browser.close();await rm(out,{recursive:true,force:true});});
  const tall=h=>`<div style="height:${h-50}px"></div><footer style="height:50px;background:red"></footer>`;
  const cases={
    long:['<!doctype html><body style="margin:0">'+tall(9843),9843,false],
    box:['<!doctype html><body style="margin:0;height:100vh;overflow:hidden"><main style="height:100vh;overflow:auto">'+tall(7000)+'</main>',7000,false],
    locked:['<!doctype html><style>html,body{margin:0;height:100%;overflow:hidden}</style>'+tall(5000),5000,false],
    endless:['<!doctype html><body style="margin:0">'+tall(20000),16000,true]};
  await Promise.all(Object.entries(cases).map(async([name,[html,height,cut]])=>{
    const page=await browser.newPage({viewport:{width:600,height:900}});
    await page.setContent(html);
    const shot=await shoot(await unfold(page),name,out);
    assert.equal(shot.cut,cut,name);
    const png=await readFile(join(out,shot.files.page));
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[600,height],name);
    // Not only as tall as the page: its last line is really there.
    const last=await page.evaluate(async src=>{
      const i=new Image();i.src=src;await i.decode();
      const g=new OffscreenCanvas(1,1).getContext('2d');g.drawImage(i,300,i.naturalHeight-5,1,1,0,0,1,1);
      return [...g.getImageData(0,0,1,1).data];
    },'data:image/png;base64,'+png.toString('base64'));
    assert.deepEqual(last,cut?[255,255,255,255]:[255,0,0,255],name);
  }));
  // One screen is one picture.
  const page=await browser.newPage({viewport:{width:600,height:900}});
  await page.setContent('<!doctype html><p>Forno');
  assert.deepEqual(await shoot(await unfold(page),'short',out),{files:{view:'short-view.png'},cut:false});
});

test('a board shows the moments of a page, and a still or closed one is skipped',{timeout:90_000},async t=>{
  const chrome=await chromium.launch({executablePath:process.env.DESIGN_HARNESS_CHROMIUM||undefined});
  const out=await mkdtemp(join(tmpdir(),'dh-study-'));
  t.after(async()=>{await chrome.close();await rm(out,{recursive:true,force:true});});
  const scene=(i,c)=>`<section style="height:800px;background:repeating-linear-gradient(${i*40}deg,${c} 0 ${60+i*30}px,#fff 0 ${120+i*60}px)"><h2>Scena</h2></section>`;
  // Locked behind a notice nobody can see, as many real sites are.
  const pages={'open.example.com':['navy','red','green','black','orange'].map((c,i)=>scene(i,c)).join(''),
    'locked.example.com':'<style>html,body{height:100%;overflow:hidden}</style><div style="position:fixed;inset:auto 0 0;height:90px">Usiamo i cookie</div>'+['navy','red','green','black','orange'].map((c,i)=>scene(i,c)).join(''),
    'gate.example.com':'<body style="background:#000">','refuses.example.com':'x'};
  const browser={version:()=>chrome.version(),newContext:async o=>{
    const context=await chrome.newContext(o);
    const own=context.route.bind(context);
    context.route=(glob,handler)=>own(glob,route=>handler({request:()=>route.request(),abort:()=>route.abort(),
      continue:()=>route.fulfill({contentType:'text/html',body:pages[new URL(route.request().url()).hostname]??''})}));
    return context;
  }};
  const allowed=async root=>()=>root.hostname!=='refuses.example.com';
  const ids=Object.keys(pages),{boards}=await study({out,items:ids.map(h=>({id:h.split('.')[0],url:`https://${h}/`}))},browser,allowed);
  const by=Object.fromEntries(boards.map(b=>[b.id,b]));
  assert.ok(by.open.moments>=2,JSON.stringify(by.open));
  assert.ok(by.locked.moments>=2,JSON.stringify(by.locked));
  assert.equal(by.gate.error,'NOTHING_TO_SEE');
  assert.equal(by.refuses.error,'RESEARCH_ROBOTS');
  assert.deepEqual((await readdir(out)).sort(),['locked.jpg','open.jpg']);
});
