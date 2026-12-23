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
    if(v.op==='provider.status')return ok({ready:true,models:[]});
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

test('the AI is signed in, chosen and set from the window, with the models it has today',async()=>{
  const row=(model,name,more={})=>({model,name,default:false,effort:null,efforts:['low','xhigh','max'],...more});
  const space={language:'it',projects:[],sessions:[],providers:[{id:'claude',available:true},{id:'codex',available:true}],settings:{provider:'claude',model:'',allow_remote:false}};
  const offers={codex:[row('gpt-new','GPT New',{default:true,effort:'medium',efforts:['medium','ultra','brandnew']})],claude:[row('opus','Opus 9',{default:true}),row('tiny','Tiny',{efforts:[]})]};
  const opened=[],sent=[];let signedIn=false;
  const invoke=async v=>{
    const ok=output=>({v:1,id:v.id,ok:true,output}),{provider,action,command}=v.input;
    if(v.op==='workspace.get')return ok(v.input.project_id?{...space,project_id:'p1',session_id:'s1',projects:[{id:'p1',name:'x'}],sessions:[{id:'s1',title:'x'}]}:space);
    if(v.op==='provider.status')return provider==='claude'&&!signedIn?{v:1,id:v.id,ok:false,error:{code:'AUTH_REQUIRED',detail:'x'}}:ok({ready:true,models:offers[provider]});
    if(v.op==='provider.open'){opened.push([provider,action]);signedIn=true;return ok({});}
    if(v.op==='project.create')return ok({project_id:'p1'});
    if(v.op==='session.create')return ok({session_id:'s1'});
    if(v.op==='settings.update'||command?.action==='propose')sent.push(command??v.input);
    return ok({revision:1,brief:'x',boards:[],explorations:[],versions:[],chosen:null,active_version:null});
  };
  const bridge=await startBridge({invoke}),browser=await chromium.launch({executablePath:process.env.DESIGN_HARNESS_CHROMIUM||undefined});
  try{
    const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(bridge.url);
    const labels=name=>page.locator(`[name=${name}] option`).allTextContents();
    await page.locator('[name=provider]').selectOption('codex');
    await page.getByText('Collegata al tuo account.').waitFor({timeout:5000});
    assert.deepEqual(await labels('model'),['Predefinito (GPT New)','GPT New']);
    assert.deepEqual(await labels('effort'),['Predefinito (Medio)','Medio','Ultra','Brandnew']);
    // Without a sign-in nothing starts, and the window offers it.
    await page.locator('[name=provider]').selectOption('claude');
    await page.getByRole('button',{name:'Accedi'}).waitFor({timeout:5000});
    await page.locator('[name=url]').fill('www.prova.it');await page.getByRole('checkbox').check();
    await page.getByRole('button',{name:'Crea le proposte'}).click();
    assert.deepEqual(sent,[]);
    await page.getByRole('button',{name:'Accedi'}).click();
    await page.getByText('Collegata al tuo account.').waitFor({timeout:10000});
    assert.deepEqual(opened,[['claude','sign_in']]);
    await page.locator('[name=model]').selectOption('tiny');
    assert.equal(await page.locator('[name=effort]').isVisible(),false);
    await page.locator('[name=model]').selectOption('opus');await page.locator('[name=effort]').selectOption('max');
    await page.getByRole('button',{name:'Crea le proposte'}).click();
    await page.getByRole('heading',{name:'Sto lavorando alle proposte'}).waitFor({timeout:5000}).catch(()=>{});
    const [settings,propose]=sent;
    assert.deepEqual([settings.provider,settings.model,settings.effort],['claude','opus','max']);
    assert.deepEqual([propose.provider,propose.model,propose.effort],['claude','opus','max']);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await bridge.close();}
});

test('a work is deleted only after a confirmation, and a cut picture says so',async()=>{
  const seen={frames:{...frames,page:{width:1440,height:16000,sha256:'a'},mobile_page:{width:390,height:9000,sha256:'a'}},cut:['page']};
  const doc=id=>({revision:1,brief:'x',boards:[{id:'b'+id,title:'Proposta '+id,concept:'x',frames,layouts:{page:'p'}}],atelier:{site:seen},explorations:[],versions:[],chosen:null,active_version:null,round:1});
  let projects=[{id:'p1',name:'uno.it'},{id:'p2',name:'due.it'}],busy=true;const asked=[];
  const invoke=async v=>{
    const ok=output=>({v:1,id:v.id,ok:true,output}),{project_id,command}=v.input;
    if(v.op==='workspace.get'){
      const id=project_id??projects[0]?.id??null;
      return ok({language:'it',projects,project_id:id,session_id:id&&'s'+id,sessions:id?[{id:'s'+id,title:'Rifammi il sito '+id,created:1766450000}]:[],providers:[{id:'codex',available:true}],settings:{provider:'codex'},studio:!!id});
    }
    if(v.op==='provider.status')return ok({ready:true,models:[]});
    if(v.op==='project.delete'){
      asked.push(v.input);
      if(busy){busy=false;return {v:1,id:v.id,ok:false,error:{code:'WORK_STILL_RUNNING',detail:'x'}};}
      projects=projects.filter(p=>p.id!==project_id);return ok({complete:true});
    }
    return ok(command.action==='picture'?{png}:doc(project_id));
  };
  const bridge=await startBridge({invoke}),browser=await chromium.launch({executablePath:process.env.DESIGN_HARNESS_CHROMIUM||undefined});
  try{
    const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(bridge.url);
    await page.getByRole('button',{name:'Il tuo sito oggi'}).click();
    await page.getByText('Il tuo sito oggi. La foto si ferma prima della fine').waitFor({timeout:5000});
    assert.equal(await page.getByText('La foto si ferma').count(),1);
    const open=()=>page.getByRole('button',{name:'Elimina',exact:true}).click(),dialog=page.getByRole('dialog');
    await open();
    await dialog.getByRole('heading',{name:'Eliminare «uno.it»?'}).waitFor({timeout:5000});
    assert.match(await dialog.innerText(),/Rifammi il sito p1/);
    // Enter, pressed without reading, deletes nothing.
    await page.keyboard.press('Enter');
    assert.equal(await dialog.isVisible(),false);assert.deepEqual(asked,[]);
    await open();const sure=dialog.getByRole('button',{name:'Elimina per sempre'});
    await sure.click();await dialog.getByText('Questo lavoro è ancora in corso').waitFor({timeout:5000});
    await sure.click();
    await page.getByRole('heading',{name:'Una proposta per te'}).waitFor({timeout:5000});
    await page.getByText('Proposta p2').first().waitFor({timeout:5000});
    assert.deepEqual(asked.at(-1),{project_id:'p1',confirm:true});
    await open();await sure.click();
    await page.getByRole('heading',{name:'Che sito rifacciamo?'}).waitFor({timeout:5000});
    assert.equal(await page.getByRole('button',{name:'Elimina',exact:true}).isVisible(),false);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await bridge.close();}
});
