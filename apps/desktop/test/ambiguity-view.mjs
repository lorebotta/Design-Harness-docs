/** Chromium desktop + read-only/pick-only synthetic workspace protocol, no reviews/providers. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {startBridge} from '../server.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const reason='comparison_without_agreement';
const visibleText='Il confronto non ha stabilito una preferenza comune';
const base={id:'review-open',phase:'report',state:'completed',verdict:'OPEN',can_apply:false};
const candidates=[{id:'one',title:'Per orario',summary:'L’orario viene prima.'},{id:'two',title:'Per persona',summary:'La scheda della persona viene prima.'}];
const state={
 projects:[{id:'pro',name:'Studio locale'}],project_id:'pro',sessions:[{id:'ses',title:'Le alternative'}],session_id:'ses',
 run:{...base,attention:reason},candidates,preview_id:'one',
 evidence:[{id:'conclusion',label:'Esito della lavorazione',status:'OPEN',detail:'Manca una verifica necessaria.'}],messages:[]
};
const calls=[];
const transport=await startBridge({invoke:async({v,id,op,input})=>{
 calls.push({op,input});let output={};
 if(op==='workspace.get')output=state;
 else if(op==='preview.get')output={html:'<!doctype html><h1>Anteprima locale di test</h1>'};
 else if(op==='candidate.select'){
  assert.deepEqual(input,{project_id:'pro',session_id:'ses',candidate_id:'one'});
  state.preview_id=input.candidate_id;output={run_id:base.id};
 }else throw Error('A different operation was not authorized by the test');
 return {v,id,ok:true,output};
}});
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,headless:true,chromiumSandbox:true});
 const page=await browser.newPage({viewport:{width:1440,height:900},locale:'it-IT',reducedMotion:'reduce'});page.setDefaultTimeout(7500);
 const errors=[],external=new Set();
 page.on('pageerror',e=>errors.push(String(e)));page.on('request',req=>{if(new URL(req.url()).origin!==transport.origin)external.add(req.url());});
 await page.goto(transport.url);await page.getByText('Studio connesso',{exact:true}).waitFor();await page.getByRole('button',{name:'Verifiche',exact:true}).click();
 const explanation=page.getByRole('region',{name:visibleText,exact:true});
 await explanation.waitFor();
 await explanation.getByText('Non è stata applicata alcuna modifica.',{exact:false}).waitFor();
 await explanation.getByText('La scelta non avvia un’altra verifica e non vale come PASS.',{exact:false}).waitFor();
 const dir=process.env.DESIGN_HARNESS_UI_EVIDENCE;
 if(dir){await mkdir(dir,{recursive:true});await page.screenshot({path:join(dir,'comparison-open-desktop.png')});}
 const comparison=explanation.getByRole('button',{name:'Confronta le proposte',exact:true});
 const n=calls.length;await comparison.focus();await page.keyboard.press('Enter');
 await page.getByRole('heading',{name:'Alternative',exact:true}).waitFor();
 assert.equal(calls.slice(n).some(c=>!['workspace.get','preview.get'].includes(c.op)),false);
 const first=page.getByRole('button',{name:'Usa questa direzione · Per orario',exact:true});
 const other=page.getByRole('button',{name:'Usa questa direzione · Per persona',exact:true});
 await other.waitFor();await first.waitFor();
 // The provisional preview is also selectable as an explicit direction.
 await first.focus();await page.keyboard.press('Enter');
 await page.getByText('Direzione salvata per il prossimo messaggio.',{exact:true}).waitFor();
 assert.equal(calls.filter(c=>c.op==='candidate.select').length,1);
 assert.ok(calls.every(c=>['workspace.get','preview.get','candidate.select'].includes(c.op)));
 await page.getByRole('button',{name:'Cronologia',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'Applica al progetto',exact:true}).count(),0);
 await page.getByRole('button',{name:'Verifiche',exact:true}).click();await explanation.waitFor();

 const cases=[
  {name:'technical-error',run:{...base,state:'failed',verdict:'ERROR',attention:reason}},
  {name:'different-open-reason',run:{...base,attention:'professional_reference_missing'}},
  {name:'legacy-report',run:{...base}},
  {name:'paused',run:{...base,state:'paused',attention:reason}},
  {name:'one-candidate',run:{...base,attention:reason},alternatives:candidates.slice(0,1)}
 ];
 for(const item of cases){
  state.run=item.run;state.candidates=item.alternatives??candidates;
  state.evidence=[{id:'conclusion',label:'Caso '+item.name,status:item.run.verdict,detail:'Esito di test.'}];
  await page.getByText('Caso '+item.name,{exact:true}).waitFor();
  assert.equal(await explanation.count(),0,item.name);
  await page.getByRole('button',{name:'Alternative',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:/Usa questa direzione/}).count(),0,item.name);
  await page.getByRole('button',{name:'Verifiche',exact:true}).click();
 }
 state.run={...base,attention:reason};state.candidates=candidates;
 state.evidence=[{id:'conclusion',label:'Esito della lavorazione',status:'OPEN',detail:'Manca una verifica necessaria.'}];
 await explanation.waitFor();
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Tavolo di lavoro',exact:true}).click();
 await explanation.waitFor();assert.ok(await explanation.evaluate(e=>e.scrollWidth<=e.clientWidth));
 if(dir)await page.screenshot({path:join(dir,'comparison-open-phone.png')});
 assert.deepEqual(errors,[]);assert.deepEqual([...external],[]);
 console.log(JSON.stringify({browser:browser.version(),fixture:'read-only workspace and preference action, not the live review',
  explained:true,negativeCases:cases.map(x=>x.name),bothDirectionsSelectable:true,noRunOrApplyStarted:true,verdictRemains:'OPEN',
  mobile390pxNoOverflow:true,uncaughtJsErrors:0,externalRequests:0},null,2));
}finally{await browser?.close();await transport.close();}
