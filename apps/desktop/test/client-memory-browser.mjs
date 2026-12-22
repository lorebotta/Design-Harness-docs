// Real browser → bridge → Rust → SQLite. Every operation uses a new synthetic home.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdir,mkdtemp,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {rpcRequest,startBridge} from '../server.mjs';

const args=Object.fromEntries(['DESIGN_HARNESS_BIN','DESIGN_HARNESS_RESOURCES','PLAYWRIGHT_MODULE','CHROMIUM_BIN'].map(name=>{
  if(!process.env[name])throw Error('Indica '+name+' per il checkout e browser di test verificati.');
  return [name,process.env[name]];
}));
const binary=await realpath(args.DESIGN_HARNESS_BIN),resources=await realpath(args.DESIGN_HARNESS_RESOURCES);
const home=await mkdtemp(join(tmpdir(),'harness-memory-browser-synthetic-'));
const env={HOME:home,DESIGN_HARNESS_HOME:home,DESIGN_HARNESS_RESOURCES:resources,TEMP:home,TMP:home,TMPDIR:home,PATH:dirname(process.execPath)};
const cli=(op,input)=>rpcRequest(binary,{v:1,id:randomUUID(),op,input},{env,cwd:home,timeout:25000});
const result=async(op,input)=>{
  const reply=await cli(op,input);assert.equal(reply.ok,true,reply.error?.code);return reply.output;
};
const cmd=(id,command)=>result('client_memory.manage',{project_id:id,command});
const added='Usa un ritmo editoriale. FINTO A',newer='Mostra le immagini intere. FINTO REV2',draft='Preferenza non salvata. FINTO';
let bridge,browser,heldGet;
try{
  const pathA=join(home,'A'),pathB=join(home,'B');await Promise.all([mkdir(pathA),mkdir(pathB)]);
  const {project_id:a}=await result('project.create',{name:'Progetto prova A',path:pathA});
  const {project_id:b}=await result('project.create',{name:'Progetto prova B',path:pathB});
  assert.notEqual(a,b);
  const observe=[];let hold=false,busyGetId=null,busyReadCount=0;
  bridge=await startBridge({invoke:async v=>{
    assert.ok(['workspace.get','client_memory.manage'].includes(v.op));
    // Deterministic one-shot failure on the recovery read only; normal operations below still use the real engine.
    if(v.op==='client_memory.manage'&&v.input.project_id===a&&v.input.command.action==='get'&&
       busyGetId!==null&&v.input.command.id===busyGetId){
      busyGetId=null;busyReadCount++;
      return {v:1,id:v.id,ok:false,error:{code:'PROJECT_BUSY',detail:'Synthetic recovery-read fault.'}};
    }
    const reply=await rpcRequest(binary,v,{env,cwd:home,timeout:25000});
    if(v.op==='workspace.get')assert.ok(!JSON.stringify(reply).includes('FINTO'));
    else{
      observe.push({action:v.input.command.action,project:v.input.project_id});
      if(hold&&v.input.project_id===a&&v.input.command.action==='get'){
        hold=false;heldGet.held.resolve();await heldGet.release.promise;
      }
    }
    return reply;
  }});
  const {chromium}=createRequire(import.meta.url)(resolve(args.PLAYWRIGHT_MODULE));
  browser=await chromium.launch({executablePath:await realpath(args.CHROMIUM_BIN),headless:true,chromiumSandbox:true});
  const page=await browser.newPage({viewport:{width:1280,height:840},reducedMotion:'reduce'});
  page.setDefaultTimeout(25000);
  const origins=new Set();
  await page.route('**/*',r=>{
    const origin=new URL(r.request().url()).origin;origins.add(origin);
    return origin===bridge.origin?r.continue():r.abort();
  });
  const button=(name,target=page)=>target.getByRole('button',{name,exact:typeof name==='string'});
  const dialog=page.getByRole('dialog',{name:'Memoria del cliente',exact:true});
  const textBox=()=>dialog.getByRole('textbox',{name:'Preferenze di design',exact:true});
  await page.goto(bridge.url);
  await button('Progetto prova A').click();
  await page.getByText('Progetto prova A',{exact:true}).and(page.locator('#project-name')).waitFor();
  const open=button('Memoria del cliente');
  await open.waitFor();
  assert.equal(observe.length,0,'opening a workspace must not read its memory');
  await open.focus();await page.keyboard.press('Enter');
  await dialog.getByText('Non è ancora stato creato alcun profilo.').waitFor();
  await button('Nuovo profilo',dialog).click();
  assert.equal(await textBox().evaluate(e=>e===document.activeElement),true);
  await textBox().fill(added);await button('Crea profilo',dialog).click();
  await dialog.getByText('Profilo creato.',{exact:true}).waitFor();
  const profile=button(/^Profilo [a-f0-9]+ · 1 preferenza$/,dialog);await profile.waitFor();
  const [{id}]= (await cmd(a,{action:'list'})).profiles;
  assert.equal((await cmd(a,{action:'get',id})).profile.preferences[0],added);
  assert.equal((await cmd(b,{action:'list'})).profiles.length,0);
  assert.equal((await cli('client_memory.manage',{project_id:b,command:{action:'get',id}})).error.code,'MEMORY_PROFILE_UNAVAILABLE');

  await profile.click();await textBox().fill(draft);
  await cmd(a,{action:'replace',id,expected_revision:1,preferences:[newer]});
  const staleSave=button('Salva modifiche',dialog);
  await staleSave.focus();await page.keyboard.press('Enter');
  const stale=dialog.getByText(/^Il profilo è cambiato altrove/);await stale.waitFor();
  assert.equal(await stale.getAttribute('role'),'alert');
  const reread=button('Scarta bozza e rileggi',dialog);
  assert.equal(await reread.evaluate(e=>e===document.activeElement),true);
  assert.equal(await staleSave.isDisabled(),true);
  assert.equal(await textBox().inputValue(),draft);
  assert.equal((await cmd(a,{action:'get',id})).profile.preferences[0],newer);
  // A transient failure must leave the *old* revision write-locked and the draft available.
  busyGetId=id;
  const beforeRetryWrites=observe.filter(v=>['replace','delete','create'].includes(v.action)).length;
  await page.keyboard.press('Enter');
  await dialog.getByRole('alert').filter({hasText:'Il progetto è occupato'}).waitFor();
  assert.equal(busyReadCount,1);
  assert.equal(await staleSave.isDisabled(),true);
  assert.equal(await button('Elimina profilo',dialog).isDisabled(),true);
  assert.equal(await reread.isEnabled(),true);
  assert.equal(await reread.evaluate(e=>document.activeElement===e),true);
  assert.equal(await textBox().inputValue(),draft);
  assert.equal(observe.filter(v=>['replace','delete','create'].includes(v.action)).length,beforeRetryWrites);
  await page.keyboard.press('Enter');
  await dialog.getByText(/revisione 2/).waitFor();
  assert.equal(await staleSave.isEnabled(),true);
  assert.equal(await button('Elimina profilo',dialog).isEnabled(),true);assert.equal(await textBox().inputValue(),newer);
  const corrected='Usa alternative distinguibili. FINTO UI';
  await textBox().fill(corrected);await button('Salva modifiche',dialog).click();
  await dialog.getByText('Modifiche salvate.',{exact:true}).waitFor();await profile.click();
  await dialog.getByText(/revisione 3/).waitFor();
  assert.equal(await textBox().inputValue(),corrected);
  assert.deepEqual((await cmd(a,{action:'get',id})).profile.preferences,[corrected]);
  await button('Elimina profilo',dialog).click();
  const cancel=button('Annulla eliminazione',dialog);
  assert.equal(await cancel.evaluate(e=>e===document.activeElement),true);
  await page.keyboard.press('Escape');
  assert.equal(observe.filter(v=>v.action==='delete').length,0);
  assert.equal(await button('Elimina profilo',dialog).evaluate(e=>e===document.activeElement),true);
  await button('Chiudi',dialog).click();assert.equal(await open.evaluate(e=>e===document.activeElement),true);
  assert.equal(await page.locator('#chat-feed').getByText(/FINTO/).count(),0);

  await open.click();await profile.waitFor();
  heldGet={held:Promise.withResolvers(),release:Promise.withResolvers()};hold=true;
  await profile.click();await heldGet.held.promise;
  await page.keyboard.press('Escape');
  await button('Progetto prova B').click();
  await page.getByText('Progetto prova B',{exact:true}).and(page.locator('#project-name')).waitFor();
  await open.click();
  await dialog.getByText('Non è ancora stato creato alcun profilo.').waitFor();
  const settled=page.waitForEvent('requestfinished',r=>r.url()===bridge.origin+'/rpc'&&r.postDataJSON().input?.command?.action==='get');
  heldGet.release.resolve();await settled;
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.equal(await dialog.getByText(/FINTO/).count(),0);assert.equal(await textBox().count(),0);
  await button('Chiudi',dialog).click();await button('Progetto prova A').click();
  await page.getByText('Progetto prova A',{exact:true}).and(page.locator('#project-name')).waitFor();
  await open.click();await profile.click();await textBox().waitFor();
  await button('Elimina profilo',dialog).click();await button('Elimina definitivamente',dialog).click();
  await dialog.getByText('Profilo eliminato.',{exact:true}).waitFor();
  assert.equal(observe.filter(v=>v.action==='delete').length,1);
  assert.equal((await cmd(a,{action:'list'})).profiles.length,0);
  assert.equal((await cli('client_memory.manage',{project_id:a,command:{action:'get',id}})).error.code,'MEMORY_PROFILE_UNAVAILABLE');
  await page.reload();await open.waitFor();await page.setViewportSize({width:390,height:760});
  await button('Apri navigazione').click();await open.click();
  await dialog.getByText('Non è ancora stato creato alcun profilo.').waitFor();
  assert.ok(await dialog.evaluate(el=>el.getBoundingClientRect().right<=window.innerWidth&&el.scrollWidth<=el.clientWidth));
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await button('Apri navigazione').getAttribute('aria-expanded'),'true');
  assert.equal(await open.evaluate(e=>e===document.activeElement),true);
  // The other local actor can also remove the profile: reloading a tombstone is not a recovery.
  const gone=await cmd(a,{action:'create',preferences:[added]});
  await open.click();await profile.click();await textBox().fill(draft);
  await cmd(a,{action:'delete',id:gone.receipt.id,expected_revision:1,confirm:true});
  await staleSave.focus();await page.keyboard.press('Enter');
  const absent=dialog.getByRole('alert').filter({hasText:'non è più disponibile'});await absent.waitFor();
  const discard=button('Scarta bozza e torna ai profili',dialog);
  assert.equal(await discard.evaluate(e=>document.activeElement===e),true);
  assert.equal(await reread.isVisible(),false);assert.equal(await staleSave.isDisabled(),true);
  assert.equal(await textBox().inputValue(),draft);assert.equal(await textBox().evaluate(e=>e.readOnly),true);
  await page.keyboard.press('Enter');await dialog.getByText('Non è ancora stato creato alcun profilo.').waitFor();
  assert.equal((await cmd(a,{action:'list'})).profiles.length,0);
  assert.equal((await cli('client_memory.manage',{project_id:a,command:{action:'get',id:gone.receipt.id}})).error.code,'MEMORY_PROFILE_UNAVAILABLE');
  assert.deepEqual([...origins],[bridge.origin]);
  console.log('PASS client memory UI: actual browser/bridge/Rust/SQLite, two independent projects, stale draft retained, late reply ignored, delete confirmation and persistence, keyboard and 390px. No model or external request.');
}finally{
  heldGet?.release.resolve();
  await browser?.close();await bridge?.close();await rm(home,{recursive:true,force:true});
}
