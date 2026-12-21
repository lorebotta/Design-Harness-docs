/** Real desktop gallery + Chromium; only synthetic read-model and capture IPC. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {startBridge} from '../server.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const sha=value=>createHash('sha256').update(value).digest('hex');
const html='<!doctype html><html lang="it"><title>Stampe</title><link rel="stylesheet" href="styles.css"><main><h1>Stampe</h1></main></html>';
const packets=['#205846','#ffe4ec'].map(color=>({html,css:'body { background: '+color+'; }',color}));
assert.equal(packets[0].html,packets[1].html);
assert.notEqual(sha(packets[0].css),sha(packets[1].css));
let browser,bridge;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,chromiumSandbox:true,headless:true});
 const page=await browser.newPage({viewport:{width:980,height:820},reducedMotion:'reduce'});page.setDefaultTimeout(7500);
 const pngs=await page.evaluate(colors=>colors.map(tone=>{
  const c=document.createElement('canvas');c.width=390;c.height=844;
  const g=c.getContext('2d');g.fillStyle=tone;g.fillRect(0,0,c.width,c.height);return c.toDataURL().split(',')[1];
 }),packets.map(v=>v.color));
 const versions=packets.map((v,i)=>({
  run_id:i?'css-child':'original',parent:i?'original':null,board_id:'board',sha256:sha(v.html),
  technical:'PASS',personal:null,professional:null,
  captures:[{sha256:sha(Buffer.from(pngs[i],'base64')),viewport:'390x844',route:'/',state:'ready'}]
 }));
 const shot=i=>({...versions[i].captures[0],run_id:versions[i].run_id,png:pngs[i]});
 const frame={sha256:shot(0).sha256,width:390,height:844};
 const board={id:'board',title:'Stampe',study_id:'s0',concept:'Indice',preserve:'Misure',behavior:'Scegli formato',
  notes:[],observations:[],frames:{mobile:frame},favorite:false};
 const receipt={status:'accepted',role:'developer',board_id:board.id,entry_sha256:versions[0].sha256,model:'Modello originale di prova',effort:'high'};
 const exploration=(...receipts)=>({status:'completed',request:{engine:'fixture',max_calls:1,max_seconds:10},elapsed_seconds:2,receipts});
 const studio={revision:1,brief:'Catalogo di stampe sintetico',round:1,state:'review',chosen:board.id,boards:[board],
  studies:[{id:'s0',question:'Mostrare le misure',sources:[]}],direction_groups:[[board.id]],history:[],
  active_version:'original',versions:versions.slice(0,1),explorations:[exploration(receipt)]};
 const workspace={projects:[{id:'p',name:'Atelier'}],sessions:[{id:'s',title:'Stampe'}],project_id:'p',session_id:'s',studio,
  messages:[],candidates:[],evidence:[]};
 const requests=[],external=[],errors=[];let captureMissing=false;
 bridge=await startBridge({invoke:async({v,id,op,input})=>{
  const cmd=input.command;
  requests.push(op+(cmd?'.'+cmd.action:''));
  const ok=output=>({v,id,ok:true,output});
  if(op==='workspace.get')return ok(workspace);
  if(op==='studio'&&cmd.action==='get')return ok(studio);
  if(op==='studio'&&cmd.action==='picture')return ok({...frame,png:pngs[0]});
  if(op==='studio'&&cmd.action==='capture'){
   if(captureMissing)return {v,id,ok:false,error:{code:'MISSING_CAPTURE'}};
   return ok(shot(cmd.run_id==='css-child'?1:0));
  }
  if(op==='studio'&&cmd.action==='compare'&&cmd.run_id==='css-child')return ok({before:shot(0),after:shot(1)});
  throw Error('Read-only fixture does not handle '+op+' '+cmd?.action);
 }});
 await page.route('**/*',async r=>{
  const url=r.request().url();
  if(new URL(url).origin===bridge.origin||url.startsWith('data:'))return r.continue();
  external.push(url);return r.abort();
 });
 page.on('pageerror',e=>errors.push(e.message));
 const button=name=>page.getByRole('button',{name,exact:true});
 const badge=page.locator('.review-results').getByText(/(?:Sviluppo|Revisione) dell’harness · /);
 const picker=page.getByLabel('Versione da esaminare',{exact:true});
 const refresh=async change=>{
  const prev=await picker.elementHandle();change();studio.revision++;
  await page.waitForFunction(node=>!node.isConnected,prev);
  await prev.dispose();
 };
 await page.goto(bridge.url);
 await picker.waitFor(); // A saved, captured review opens its current version directly.
 await page.getByText('Sviluppo dell’harness · Modello originale di prova · high',{exact:true}).waitFor();
 assert.equal(await badge.count(),1,'one unique legacy version and accepted receipt');
 // The base falsely shows this legacy receipt on the CSS child as well.
 await refresh(()=>{studio.versions=versions;studio.active_version='css-child';});
 await page.getByAltText('Versione 02',{exact:true}).waitFor();
 assert.equal(await badge.count(),0,'a CSS-only child must not inherit the original HTML receipt');
 await picker.focus();
 await picker.selectOption('original');
 assert.equal(await picker.evaluate(e=>document.activeElement===e),true,'focus survives version redraw');
 assert.equal(await badge.count(),0,'the parent is ambiguous too in the legacy lookup');
 await picker.selectOption('css-child');
 await button('Confronta con la precedente').click();
 await page.getByAltText('Prima · Versione 01',{exact:true}).waitFor();
 await page.getByAltText('Dopo · Versione 02',{exact:true}).waitFor();
 assert.equal(await badge.count(),0);
 await picker.focus();
 await refresh(()=>{});
 assert.equal(await picker.evaluate(e=>document.activeElement===e&&e.value==='css-child'),true,'comparison retains selected control and focus across refresh');
 await page.getByAltText('Prima · Versione 01',{exact:true}).waitFor();
 await page.getByAltText('Dopo · Versione 02',{exact:true}).waitFor();
 // Even if the version is unique, multiple accepted matching receipts are inconclusive.
 const competing={...receipt,role:'reviser',model:'Altro modello di prova'};
 await refresh(()=>{studio.versions=versions.slice(0,1);studio.active_version='original';studio.explorations=[exploration(receipt),exploration(competing)];});
 await page.getByAltText('Versione 01',{exact:true}).waitFor();
 assert.equal(await badge.count(),0,'do not pick the first of multiple accepted receipts');
 await refresh(()=>{studio.explorations=[exploration({...receipt,model:'   '})];});
 assert.equal(await badge.count(),0,'a missing model is not positive attribution');
 await refresh(()=>{studio.explorations=[exploration({...competing,status:'rejected'},
  {...receipt,entry_sha256:'f'.repeat(64)},{...receipt,board_id:'unrelated-board'},receipt)];});
 await page.getByText('Sviluppo dell’harness · Modello originale di prova · high',{exact:true}).waitFor();
 assert.equal(await badge.count(),1,'non-matching or rejected receipts do not make a valid legacy receipt ambiguous');
 // Missing saved bytes do not promise an available document. The manual
 // retry path is separate from the automatic opening, and can recover.
 const reads=()=>requests.filter(op=>op==='studio.capture').length;
 const count=reads();captureMissing=true;await page.reload();
 await page.getByText('La cattura della versione attiva non è verificabile. Le tavole restano consultabili.',{exact:true}).waitFor();
 assert.equal(reads(),count+1);
 assert.equal(await page.locator('#gallery-title').innerText(),'Direzioni visive');
 await button('Versioni').click();await page.getByText('Cattura non verificabile.',{exact:true}).waitFor();
 assert.equal(await page.locator('#gallery-title').innerText(),'Versioni');
 captureMissing=false;await button('Riprova').click();await page.getByAltText('Versione 01',{exact:true}).waitFor();
 const noEvidence=reads();
 studio.versions=[{...versions[0],captures:[]}];await page.reload();
 await page.getByText('La cattura della versione attiva non è verificabile. Le tavole restano consultabili.',{exact:true}).waitFor();
 assert.equal(reads(),noEvidence);
 assert.deepEqual(errors,[]);
 assert.deepEqual(external,[]);
 assert.ok(requests.includes('studio.compare'));
 assert.ok(requests.every(op=>['workspace.get','studio.get','studio.picture','studio.capture','studio.compare'].includes(op)));
 console.log(JSON.stringify({browser:browser.version(),fixture:'same HTML, two distinct CSS fixtures, synthetic read-only IPC; no model',
  verifiedCaptureBeforeOpening:true,missingCaptureFallsBack:true,manualRetryRecovers:true,noReadWithoutCaptureMetadata:true,legacyAttributionPreserved:true,sharedEntryUnattributedForBoth:true,competingReceiptsUnattributed:true,invalidModelUnattributed:true,
  unrelatedAndRejectedReceiptsIgnored:true,keyboardFocusPreserved:true,comparisonSurvivesRefresh:true,jsErrors:errors.length,externalRequests:external.length},null,2));
}finally{await browser?.close();await bridge?.close();}
