/** Layout/focus of the real desktop shell in Chromium. Candidate data is controlled, not an aesthetic-model test. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {startBridge} from '../server.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
let selected='schedule',releaseDelayedPreview,evidenceLabel='Apertura del dettaglio';
const candidates=[
 {id:'schedule',title:'Per orario',summary:'Il prossimo appuntamento sta in apertura. Le altre visite restano in ordine cronologico.',reason:'Adatto a chi torna per controllare un orario, senza dover ricordare il nome esatto.'},
 {id:'appointment',title:'Per persona',summary:'La scheda di ogni persona tiene insieme visita e informazioni utili. Un solo clic apre i dettagli.',reason:'Rende distinti gli omonimi grazie a data e contesto, ma riduce lo spazio per il riepilogo.'},
 {id:'today',title:'Solo oggi',summary:'Una vista breve per le visite di oggi.',reason:'Focalizza il giorno corrente, ma mostra meno contesto.'},
];
const state=input=>({projects:[{id:'p',name:'Studio locale'},{id:'other',name:'Altro studio'}],project_id:input.project_id||'p',sessions:[{id:'s',title:'Gli appuntamenti'}],session_id:'s',
 messages:[],preview_id:selected,run:{id:'r',state:'completed',phase:'decide',verdict:'OPEN',can_reject:true},candidates,evidence:[{id:'proof',label:evidenceLabel,status:'OPEN',detail:'Manca la verifica da tastiera.'}]});
const b=await startBridge({invoke:async({v,id,op,input})=>{
 let output={};if(op==='workspace.get')output=state(input);
 else if(op==='preview.get'&&input.candidate_id==='today'){
  if(!releaseDelayedPreview)await new Promise(resolve=>{releaseDelayedPreview=resolve;});
  return {v,id,ok:false,error:{code:'PREVIEW_TEST_OPEN',detail:'Anteprima non disponibile per questa direzione.'}};
 }
 else if(op==='preview.get')output={html:'<!doctype html><html lang="it"><title>'+input.candidate_id+'</title><style>body{margin:0;padding:24px;color:#172a23;background:#e8f4eb;font:18px system-ui}h1{font:normal 35px Georgia}</style><main><h1>'+candidates.find(c=>c.id===input.candidate_id).title+'</h1><p>Artefatto sintetico per misurare la shell, non una proposta generata.</p></main></html>'};
 else if(op==='candidate.select')selected=input.candidate_id;
 else throw Error('Unexpected layout-test operation: '+op);
 return {v,id,ok:true,output};
}});
let browser;
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,chromiumSandbox:true,headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:900},locale:'it-IT',reducedMotion:'reduce'});
 page.setDefaultTimeout(7500);
 const proofDir=process.env.DESIGN_HARNESS_UI_EVIDENCE;if(proofDir)await mkdir(proofDir,{recursive:true});
 await page.goto(b.url); await page.getByText('Studio connesso',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Alternative',exact:true}).click();
 await page.frameLocator('#workspace-view iframe').first().getByRole('heading',{name:'Per orario',exact:true}).waitFor();
 async function measure(){
  return page.evaluate(()=>{
   const bounds=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
   const v=document.querySelector('#workspace-view'),nav=document.querySelector('#tabs');
   const a=[...v.querySelectorAll('button')].find(x=>x.textContent.startsWith('Preferisci'));
   const r=[...v.querySelectorAll('button')].find(x=>x.textContent==='Nessuna di queste proposte');
   const summary=[...v.querySelectorAll('p')].find(x=>x.textContent.startsWith('Il prossimo appuntamento'));
   const frame=v.querySelector('iframe');
   return {width:innerWidth,height:innerHeight,foldBottom:bounds(v).bottom,scrollTop:v.scrollTop,preferenceBottom:bounds(a).bottom,rejectBottom:bounds(r).bottom,firstSummaryBottom:bounds(summary).bottom,frameTop:bounds(frame).y,tabNav:bounds(nav),tabs:[...nav.querySelectorAll('button')].map(e=>({label:e.textContent,...bounds(e)}))};
  });
 }
 const desktop=await measure();if(proofDir)await page.screenshot({path:join(proofDir,'compare-desktop.png')});
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Tavolo di lavoro',exact:true}).click();
 await page.locator('#work-section').selectOption('compare');
 await page.frameLocator('#workspace-view iframe').first().getByRole('heading',{name:'Per orario',exact:true}).waitFor();
 const phone=await measure();if(proofDir)await page.screenshot({path:join(proofDir,'compare-phone.png')});
 function fits(r){
  assert.equal(r.scrollTop,0);
  assert.ok(r.rejectBottom<r.frameTop,'global escape path precedes the document at '+r.width);
  assert.ok(r.frameTop<Math.min(500,r.foldBottom-200),'actual document visible without passing a wall of controls at '+r.width);
  assert.ok(r.firstSummaryBottom>r.frameTop,'each note follows its visual, not both selectors and decisions before either');
  if(r.width>850)assert.ok(r.tabs.every(t=>t.x>=r.tabNav.x&&t.right<=r.tabNav.right+.5&&t.height>=32),'desktop section labels fit');
 }
 fits(desktop);fits(phone);
 const reject=page.getByRole('button',{name:'Nessuna di queste proposte',exact:true});
 await reject.focus();await page.keyboard.press('Enter');await page.getByRole('dialog').waitFor();
 await page.keyboard.press('Escape');assert.equal(await reject.evaluate(el=>document.activeElement===el),true);
 // The browser receives a real workspace poll while the second disclosure is focused.
 // Both visible captions are identical: opening or returning focus to the other one is a failure.
 const motives=page.locator('.compare-detail summary');
 const first=page.getByLabel('Prima direzione'),second=page.getByLabel('Seconda direzione');
 const checkMotive=idx=>motives.nth(idx).evaluate(summary=>({
  candidate:summary.closest('.compare-card').querySelector('select').value,
  open:summary.parentElement.open,focus:document.activeElement===summary
 }));
 async function pollEvidence(label){evidenceLabel=label;await page.getByText('Da verificare · '+label,{exact:true}).waitFor();}
 await motives.nth(1).focus();await page.keyboard.press('Enter');
 assert.deepEqual(await checkMotive(1),{candidate:'appointment',open:true,focus:true});
 await pollEvidence('Controllo aggiornato');
 const same=await checkMotive(1),other=await checkMotive(0);
 assert.deepEqual({same,other},{same:{candidate:'appointment',open:true,focus:true},other:{candidate:'schedule',open:false,focus:false}},'evidence polling preserves the original candidate’s disclosure and keyboard focus');
 await first.focus();await first.press('ArrowDown');await first.press('Enter');
 assert.equal(await first.inputValue(),'appointment');assert.equal(await second.inputValue(),'schedule');
 assert.deepEqual(await checkMotive(0),{candidate:'appointment',open:true,focus:false},'open state follows the candidate, not its old slot');
 await pollEvidence('Controllo dopo lo scambio');
 assert.equal(await first.evaluate(e=>document.activeElement===e),true,'polling does not move focus from the comparison selector');
 await motives.first().focus();await pollEvidence('Controllo sulla candidata spostata');
 assert.deepEqual(await checkMotive(0),{candidate:'appointment',open:true,focus:true});
 if(proofDir)await page.screenshot({path:join(proofDir,'compare-disclosure-focus-phone.png')});
 // Even reused candidate IDs do not carry disclosure state through a project switch.
 for(const name of ['Altro studio','Studio locale']){
  await page.getByRole('button',{name:'Apri navigazione',exact:true}).click();
  await page.getByRole('button',{name,exact:true}).click();
  await page.locator('#project-name').getByText(name,{exact:true}).waitFor();
  await page.locator('#work-section').selectOption('compare');
  assert.equal(await page.locator('.compare-detail[open]').count(),0);
 }
 await pollEvidence('Apertura del dettaglio');
 await second.focus();await second.press('ArrowDown');await second.press('Enter');
 assert.equal(await second.inputValue(),'today');assert.equal(await second.evaluate(el=>document.activeElement===el),true);
 await page.getByText('Una vista breve per le visite di oggi.',{exact:true}).waitFor();
 await page.locator('.compare-render').last().getByRole('status').filter({hasText:'Caricamento anteprima…'}).waitFor();
 for(let i=0;i<100&&!releaseDelayedPreview;i++)await new Promise(r=>setTimeout(r,10));
 assert.equal(typeof releaseDelayedPreview,'function');releaseDelayedPreview();
 await page.locator('.compare-render').last().getByRole('status').filter({hasText:'Anteprima non disponibile per questa direzione.'}).waitFor();
 assert.equal(await page.locator('.compare-grid iframe').count(),1,'error is not replaced with the other candidate preview');
 const preference=page.getByRole('button',{name:'Preferisci questa · Solo oggi',exact:true});
 await preference.focus();await page.keyboard.press('Enter');await page.getByText('Preferenza registrata.',{exact:true}).waitFor();
 assert.equal(await second.evaluate(el=>document.activeElement===el),true,'focus moves to selector in same card when its enabled action is replaced by status');
 await page.getByText('Da verificare · Apertura del dettaglio',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Apri verifiche',exact:true}).focus();await page.keyboard.press('Enter');
 await page.getByText('Manca la verifica da tastiera.',{exact:true}).waitFor();
 const picker=page.locator('#work-section');
 assert.equal(await picker.evaluate(e=>document.activeElement===e),true,'after in-pane link focus returns to visible section control');
 await picker.focus();await page.keyboard.press('End');await page.keyboard.press('Enter');
 await page.getByRole('heading',{name:'Cronologia',exact:true}).waitFor();
 if(proofDir)await page.screenshot({path:join(proofDir,'focus-history-phone.png')});
 const navChecks=[];
 for(const width of [320,390,768,850,851,1024,1440]){
  await page.setViewportSize({width,height:844});
  const result=await page.evaluate(()=>{const narrow=innerWidth<=850,els=narrow?[document.querySelector('#work-section')]:[...document.querySelectorAll('#tabs button')];return {width:innerWidth,allVisible:els.every(b=>{const r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+.5&&r.width>=24&&r.height>=24}),documentOverflow:document.documentElement.scrollWidth>innerWidth};});
  navChecks.push(result);assert.equal(result.allVisible,true,'clipped view switcher at '+width);assert.equal(result.documentOverflow,false,'document overflow at '+width);
 }
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});await picker.focus();await page.keyboard.press('ArrowUp');assert.ok(await picker.evaluate(b=>b.matches(':focus-visible')&&parseFloat(getComputedStyle(b).outlineWidth)>=2));
 console.log(JSON.stringify({browser:browser.version(),fixture:'synthetic candidate descriptions and markup; real UI layout',desktop,phone,navChecks,menuKeyboardReachable:true,selectorFocusRetained:true,preferFocusRemainsInCard:true,escapeRestoresFocus:true,loadingStatusAnnounced:true,failedPreviewIsHonest:true,missingEvidenceKeyboardReachable:true,forcedColorsFocusVisible:true,motivationFollowsCandidateOnRefreshAndSwap:true,motivationDoesNotLeakAcrossProjects:true},null,2));
}finally{await browser?.close();await b.close();}
