/** Real Chromium and desktop transport, with labelled fixture IPC notes only. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {startBridge} from '../server.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const frame={route:'/catalogo/',state:'ready',viewport:[390,844]};
const evidence={alias:'E1',exhibit_id:'proposal0-390-a',artifact_id:'proposal0-shot-abab12',sha256:'b'.repeat(64),kind:'screenshot'};
const current={candidate_id:'proposal0',snapshot:'a'.repeat(64),ballot:'p-test-1',dimension:'composition',status:'observed',
 severity:'major',...frame,evidence,region:null,measurement:'qualitative_not_measured',disposition:'selected_snapshot',
 observation:'Il risultato della ricerca resta sotto il pannello delle opzioni.',
 impact:'Chi torna per l’orario potrebbe non trovare subito il prossimo appuntamento.',
 change:'Fai precedere il risultato alle opzioni meno urgenti.',
 retest:'Riapri a 390 px e verifica l’ordine visivo prima di scorrere.'};
const alternative={...current,candidate_id:'proposal1',snapshot:'c'.repeat(64),ballot:'p-test-2',dimension:'typography',
 evidence:{...evidence,alias:'E2',artifact_id:'proposal1-shot-cdcd34'},severity:'minor',disposition:'other_candidate_or_revision',
 observation:'Il testo esplicativo è vicino a <strong>Fascia oraria</strong>; non è una misura del contrasto.',
 impact:'La seconda istruzione può sembrare un’etichetta.',
 change:'Distanzia la frase di aiuto.',retest:'Controlla la separazione fra etichetta e aiuto.'};
const unknown={candidate_id:'proposal0',snapshot:current.snapshot,ballot:'p-test-3',dimension:'interaction',status:'not_observable',
 measurement:'not_observable_from_current_receipts',disposition:'selected_snapshot',severity:null,route:null,viewport:null,region:null,
 observation:'Manca una traccia da tastiera per sapere se si arriva alla scheda.',impact:null,change:null,
 retest:'Registra il percorso da tastiera fino al dettaglio.'};
const state={
 projects:[{id:'p',name:'Studio locale'}],project_id:'p',sessions:[{id:'s',title:'Catalogo'}],session_id:'s',
 candidates:[{id:'proposal0',title:'Prima direzione'},{id:'proposal1',title:'Seconda direzione'}],
 messages:[],run:{id:'r',phase:'critique',state:'completed',verdict:'OPEN'},
 evidence:[{id:'t',label:'Controllo automatico di contrasto',status:'PASS',detail:'Esito automatico della fixture tecnica.'}],
};
const make=(coverage,findings=[])=>({schema:'design-critique/1',coverage,findings,structured_ballots:coverage==='legacy_ballot_without_findings'?0:2,ballots:2,discarded:{},technical_gates_changed:false,auto_repair:false});
const transport=await startBridge({invoke:async({v,id,op})=>{
 if(op==='workspace.get')return {v,id,ok:true,output:state};
 if(op==='preview.get')return {v,id,ok:true,output:{html:'<!doctype html><h1>Fixture di impaginazione, non una prova di design</h1>'}};
 throw Error('Read-only test does not permit mutations.');
}});
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,headless:true,chromiumSandbox:true});
 const page=await browser.newPage({viewport:{width:1440,height:900},locale:'it-IT',reducedMotion:'reduce'});page.setDefaultTimeout(7500);
 const jsErrors=[],external=new Set();
 page.on('pageerror',e=>jsErrors.push(e));
 page.on('request',r=>{if(new URL(r.url()).origin!==transport.origin)external.add(r.url());});
 await page.goto(transport.url);await page.getByText('Studio connesso',{exact:true}).waitFor();await page.getByRole('button',{name:'Verifiche',exact:true}).click();
 await page.getByText('Controllo automatico di contrasto',{exact:true}).waitFor();
 const region=page.getByRole('region',{name:'Rilievi di design'});
 assert.equal(await region.count(),0,'absent critique does not render a panel');
 const pendingSeen=page.waitForResponse(async response=>{
  if(response.url()!==transport.origin+'/rpc'||!response.ok())return false;
  return (await response.json()).output?.design_findings?.coverage==='not_observed';
 });
 state.design_findings=make('not_observed');
 await pendingSeen;assert.equal(await region.count(),0,'no review does not render a panel');

 // An invalid "observed" fixture row is excluded rather than borrowing proof.
 state.design_findings={...make('structured_findings_returned',[alternative,unknown,current,{...current,candidate_id:'invalid-proof',evidence:null}]),
  discarded:{CRITIQUE_UNKNOWN_PROOF:1}};
 await region.waitFor();
 const tech=page.getByRole('region',{name:'Controlli tecnici'});
 await tech.getByText('Verificato',{exact:true}).waitFor();assert.equal(await region.getByText('Verificato',{exact:true}).count(),0);
 await region.getByText('Le note prive di una prova attribuibile',{exact:false}).waitFor();
 const cards=region.locator('details');
 await cards.first().getByText('Composizione',{exact:true}).waitFor();assert.equal(await cards.count(),3);
 assert.equal(await cards.first().evaluate(e=>e.open),true);
 const dir=process.env.DESIGN_HARNESS_UI_EVIDENCE;
 if(dir){await mkdir(dir,{recursive:true});await page.screenshot({path:join(dir,'critique-and-checks-desktop.png')});}

 await cards.first().getByText('Prima direzione · Versione selezionata dalla revisione',{exact:true}).waitFor();
 await cards.first().getByText('/catalogo/ · Stato: Pronta · 390 × 844 CSS px',{exact:true}).waitFor();
 for(const label of ['Priorità alta','Cosa si vede','Conseguenza ipotizzata','Intervento proposto','Come ricontrollare','proposal0-shot-abab12']){
   await cards.first().getByText(label,{exact:true}).waitFor();
 }
 const missing=cards.filter({hasText:'Non osservabile'});const missingSummary=missing.locator('summary');
 await missingSummary.focus();await page.keyboard.press('Enter');
 await missing.getByText(unknown.observation,{exact:true}).waitFor();
 assert.equal(await missing.getByText('Intervento proposto',{exact:true}).count(),0);
 assert.equal(await missing.locator('.critique-proof').count(),0);
 assert.equal(await missing.getByText(/^Priorità/).count(),0);
 const other=cards.filter({hasText:'Altra candidata o revisione'});
 await other.locator('summary').focus();await page.keyboard.press('Enter');
 await other.getByText(alternative.observation,{exact:true}).waitFor();
 assert.equal(await other.locator('.finding-notes strong').count(),0,'untrusted markup must remain text');

 // Change a technical result while expanded critique content has keyboard focus.
 state.evidence=[...state.evidence,{id:'t2',label:'Copertura mobile ancora da verificare',status:'OPEN'}];
 await tech.getByText('Copertura mobile ancora da verificare',{exact:true}).waitFor();
 assert.equal(await other.locator('summary').evaluate(e=>e===document.activeElement&&e.parentElement.open),true);
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Tavolo di lavoro',exact:true}).click();
 await region.locator('summary').last().evaluate(e=>e.scrollIntoView({block:'end'}));
 for(const width of [320,390,768,1024,1440]){
   await page.setViewportSize({width,height:844});
   assert.ok(await region.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth),'overflow at '+width);
 }
 if(dir){await region.evaluate(e=>e.scrollIntoView({block:'start'}));await page.screenshot({path:join(dir,'critique-structured-desktop.png')});}
 state.design_findings=make('structured_findings_partial',[]);
 await region.getByText('Solo una parte della revisione',{exact:false}).waitFor();
 await region.getByText('Non ci sono rilievi strutturati utilizzabili',{exact:false}).waitFor();
 assert.equal(await cards.count(),0);
 state.design_findings=make('legacy_ballot_without_findings');
 await region.getByText('La revisione ha registrato una scelta, ma non ha restituito rilievi strutturati.',{exact:true}).waitFor();
 assert.equal(await region.locator('.critique-proof, .finding-notes').count(),0);
 if(dir){await page.setViewportSize({width:390,height:844});await region.evaluate(e=>e.scrollIntoView({block:'start'}));await page.screenshot({path:join(dir,'critique-legacy-phone.png')});}
 const side=id=>({candidate_id:id,snapshot:'a'.repeat(64),sha256:'b'.repeat(64),alias:'neutral'});
 const pair={pair:'pair-1',route:'/agenda',state:'ready',viewport:[390,844],left:side('proposal0'),right:side('proposal1'),readings:{
  visual_character:{leans:'right',observation:'Accento tipografico riconoscibile.'},
  task_affordance:{leans:'left',observation:'La prossima azione ha un nome visibile.'}
 }};
 state.design_findings={...make('structured_findings_returned'),visual_comparisons:[pair]};
 const readings=page.getByRole('region',{name:'Confronto delle immagini'});await readings.waitFor();
 await readings.getByText('Seconda direzione · Accento tipografico riconoscibile.').waitFor();
 await readings.getByText('Prima direzione · La prossima azione ha un nome visibile.').waitFor();
 state.design_findings.visual_comparisons=[{...pair,left:pair.right,right:pair.left,readings:{visual_character:pair.readings.visual_character,task_affordance:null}},
  {...pair,pair:'bad',right:{...side('proposal1'),sha256:'unknown'}}];
 await readings.getByText('Prima direzione · Accento tipografico riconoscibile.').waitFor();
 await readings.getByText('Non osservata',{exact:true}).waitFor();
 assert.equal(await readings.locator('article').count(),1);assert.equal(await readings.getByText(/vincitore|PASS/).count(),0);
 if(dir)await page.screenshot({path:join(dir,'separate-visual-readings-phone.png')});
 assert.deepEqual(jsErrors,[]);assert.deepEqual([...external],[]);
 console.log(JSON.stringify({browser:browser.version(),fixture:'read-only IPC; no model, human rating or real critique inference',
  visibleFindings:3,invalidReceiptNotDisplayed:true,technicalAndQualitativeSeparate:true,notObservableNoSeverityProofOrIntervention:true,
  legacyAndPartialWithoutInventedFindings:true,absentLedgerNoPanel:true,focusAndDisclosurePreserved:true,rendersMarkupAsLiteralText:true,separateAxesBoundToCorrectCandidate:true,missingReadingNotInvented:true,
  widths:[320,390,768,1024,1440],uncaughtJsErrors:0,externalRequests:0},null,2));
}finally{await browser?.close();await transport.close();}
