// The real window in a real browser, with a scripted engine: no AI, no project on disk.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {startBridge} from '../apps/desktop/server.mjs';

const {chromium}=createRequire(new URL('../workers/browser/package.json',import.meta.url))('playwright');
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const frames={desktop:{width:1,height:1,sha256:'a'},mobile:{width:1,height:1,sha256:'a'}};

test('a work that has started is followed even when the project is busy',async()=>{
  const doc={revision:1,brief:'x',boards:[{id:'b1',title:'La cartiera',concept:'x',frames,layouts:{page:'p'}}],explorations:[],versions:[],chosen:'b1',active_version:null,round:1};
  const space={language:'it',project_id:'p1',session_id:'s1',projects:[{id:'p1',name:'Prova'}],sessions:[{id:'s1',title:'Prova'}],providers:[{id:'codex',available:true}],settings:{provider:'codex'},studio:true};
  let busy=0,finish;
  const invoke=async v=>{
    const action=v.input.command?.action,ok=output=>({v:1,id:v.id,ok:true,output});
    if(v.op==='workspace.get')return ok(space);
    if(v.op==='language.set'){space.language=v.input.language;return ok({});}
    if(action==='picture')return ok({png});
    if(action==='realize'){busy=2;await new Promise(done=>{finish=done;});doc.active_version='r1';doc.versions=[{run_id:'r1',technical:'pass'}];return ok({});}
    if(action==='get'&&busy-->0)return {v:1,id:v.id,ok:false,error:{code:'PROJECT_BUSY',detail:'PROJECT_BUSY'}};
    if(action==='get')return ok(doc);
    return ok({files:{'index.html':{media:'text/html',b64:Buffer.from('<h1>Sito</h1>').toString('base64')}}});
  };
  const bridge=await startBridge({invoke}),browser=await chromium.launch({executablePath:process.env.DESIGN_HARNESS_CHROMIUM||undefined});
  try{
    const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(bridge.url);
    await page.getByRole('button',{name:'Realizza il sito'}).click();
    await page.getByRole('heading',{name:'Sto costruendo il sito'}).waitFor({timeout:5000});
    finish();
    await page.getByRole('heading',{name:'Il tuo sito è pronto'}).waitFor({timeout:15000});
    // A work that ends badly says why, also after the page is opened again.
    doc.active_version=null;doc.versions=[];doc.revision=2;doc.explorations=[{id:'e1',status:'open',reason:'QUOTA_EXHAUSTED',receipts:[]}];
    await page.reload();
    await page.getByText('Hai raggiunto il limite di utilizzo').waitFor({timeout:5000});
    // The other language takes over the whole window, and is still there afterwards.
    await page.getByRole('button',{name:'English'}).click();
    await page.getByText('You have reached your AI’s usage limit').waitFor({timeout:5000});
    await page.reload();
    await page.getByRole('button',{name:'Build the site'}).waitFor({timeout:5000});
    assert.equal(await page.getAttribute('html','lang'),'en');
    assert.doesNotMatch(await page.innerText('body'),/\b(che|sito|della|tuoi|proposta|richieste)\b/i);
    await page.getByRole('button',{name:'New site'}).click();
    assert.equal(await page.locator('[name=brief]').inputValue(),'Redesign my site.');
    await page.locator('[name=url]').fill('www.prova.it');
    await page.getByRole('button',{name:'Italiano'}).click();
    await page.getByRole('heading',{name:'Che sito rifacciamo?'}).waitFor({timeout:5000});
    assert.equal(await page.locator('[name=url]').inputValue(),'www.prova.it');
    assert.equal(await page.locator('[name=brief]').inputValue(),'Rifammi il design del mio sito.');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await bridge.close();}
});
