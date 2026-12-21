/** Real Chromium against the loopback bridge; synthetic read models, never a provider. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {startBridge} from '../server.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
let browser,bridge;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,chromiumSandbox:true,headless:true});
 const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});page.setDefaultTimeout(30000);
 page.setDefaultNavigationTimeout(45000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=2;c.height=2;return c.toDataURL().split(',')[1]});
 const sha256=createHash('sha256').update(Buffer.from(png,'base64')).digest('hex');
 const frame={sha256,width:2,height:2},a='original',b='variant',c='contrast',name='Due colonne';
 const board=id=>({id,title:name,study_id:'s0',concept:'Descrizione '+id,preserve:'Leggibilità',behavior:'Scelta',observations:[],notes:[],frames:{desktop:frame},favorite:false});
 const grant={kind:'logo',report_sha256:'a'.repeat(64),codex_vision:true,website:true};
 const base={id:a,title:'Marchio',criterion:'Margine',role:'asset',limits:'Logo immutato',sha256,origin:'Archivio locale A',permissions:{local:true,vision:true,index:true},material:grant};
 const sources=[base,{...base,id:b,title:'Variante',derivation:{parent_id:a},material:{...grant}},{...base,id:c,title:'Altro',material:{...grant,kind:'photo',modify:true,codex_vision:false}}];
 const study={id:'s0',question:'Disegnare il margine',sources:[
  {id:a,role:'asset',sha256,criterion:'Margine',limits:'Logo immutato'},
  {id:b,role:'asset',sha256:'f'.repeat(64),criterion:'Copia precedente'}]};
 const archived={round:1,reason:'Non si distinguevano le categorie.',chosen:a,boards:[{...board(a),favorite:true,notes:[{frame:'mobile',text:'Solo la colonna scelta.'}]}]};
 const studio={revision:1,round:2,state:'gallery',boards:[a,b,c].map(board),chosen:null,direction_groups:[[a,b],[c]],studies:[study],history:[archived],brief:'Archivio privato sintetico'};
 const state={projects:[{id:'p',name:'Progetto'},{id:'other',name:'Altro progetto'}],sessions:[{id:'s',title:'Sessione'}],project_id:'p',session_id:'s',studio};
 const writes=[];let calls=0;
 const rejected=Promise.withResolvers(),withdrawal=Promise.withResolvers(),done=Promise.withResolvers();
 const rejectArrived=Promise.withResolvers(),withdrawalArrived=Promise.withResolvers();
 const hiddenArrival=Promise.withResolvers(),allowHidden=Promise.withResolvers();
 bridge=await startBridge({invoke:async({v,id,op,input})=>{
  const ok=output=>({v,id,ok:true,output}),cmd=input.command;
  if(op==='workspace.get')return ok(input.project_id==='other'?{...state,project_id:'other',session_id:null,sessions:[],studio:null}:state);
  if(op==='studio'&&cmd.action==='picture')return ok({...frame,png});
  if(op==='library'&&cmd.action==='list')return ok({sources});
  if(op==='library'&&cmd.action==='picture')return ok({...frame,png});
  if(op==='library'&&cmd.action==='revoke_codex_vision'){
   writes.push(cmd);
   assert.equal(input.project_id,'p');
   if(++calls===1)return {v,id,ok:false,error:{code:'PROJECT_BUSY'}};
   if(calls===2){
    rejectArrived.resolve();
    await rejected.promise;
    return {v,id,ok:false,error:{code:'PROJECT_BUSY',detail:'Dettaglio riservato della vecchia finestra'}};
   }
   if(calls===4){
    hiddenArrival.resolve();
    await allowHidden.promise;
    sources.find(row=>row.id===c).material.codex_vision=false;
    return ok({id:c,sha256,revoked:true,changed:1});
   }
   if(calls===5){
    sources.find(row=>row.id===c).material.codex_vision=false;
    return ok({id:c,sha256,revoked:true,changed:1});
   }
   withdrawalArrived.resolve();
   await withdrawal.promise;
   for(const s of sources)s.material.codex_vision=false;
   done.resolve();
   return ok({id:a,sha256,revoked:true,changed:2});
  }
  throw Error('Unexpected operation '+op+' '+cmd?.action);
 }});
 const button=name=>page.getByRole('button',{name,exact:true});
 await page.goto(bridge.url);
 const tile=id=>page.locator('article[data-board-id="'+id+'"]'),details=tile(c).locator('summary');
 await details.focus();await page.keyboard.press('Enter');
 assert.ok(await tile(c).locator('details').evaluate(d=>d.open));
 // A real polling redraw is not a user action; no candidate should be changed.
 await details.evaluate(e=>{window.oldSummary=e});
 studio.revision++;studio.brief+='.';
 await page.waitForFunction(()=>document.querySelector('[data-board-id="contrast"] summary')!==window.oldSummary && document.activeElement===document.querySelector('[data-board-id="contrast"] summary'));
 assert.ok(await details.evaluate(d=>d===document.activeElement&&d.parentElement.open));
 await tile(b).getByRole('button',{name:'Preferita · '+name}).focus();
 await tile(b).evaluate(t=>{window.oldBoard=t});studio.revision++;
 await page.waitForFunction(()=>!window.oldBoard.isConnected);
 assert.ok(await tile(b).evaluate(t=>t.contains(document.activeElement)));
 await button('Confronta').click();
 assert.deepEqual(await page.locator('.folio-grid article').evaluateAll(nodes=>nodes.map(n=>n.dataset.boardId)),[a,c]);
 assert.equal(await page.locator('#directions').evaluate(e=>e.scrollWidth<=e.clientWidth),true);
 await button('Brief e ricerca').click();
 await page.getByText('Serie 01 · '+archived.reason).click();
 const archive=page.locator('.folio-archive');
 assert.match(await archive.innerText(),/Scelta prima del rifiuto/);assert.match(await archive.innerText(),/Mobile · Solo la colonna scelta/);
 assert.equal(await archive.getByRole('button').count(),0);
 const refs=page.locator('.folio-source'),valid=refs.nth(0),invalid=refs.nth(1);
 assert.match(await valid.innerText(),/Materiale di progetto/);
 await valid.locator('summary').click();await valid.getByText('Origine · Archivio locale A').waitFor();
 await invalid.locator('summary').click();await invalid.getByText(/non corrisponde/).waitFor();
 assert.equal(await invalid.getByText(/Archivio locale A/).count(),0);
 await button('Esplora la biblioteca').click();
 const revoke=button('Revoca visione Codex · Marchio');
 assert.equal(await page.getByRole('button',{name:/Revoca visione Codex · /}).count(),1);
 await revoke.click();await button('Annulla').click();assert.equal(writes.length,0);
 await revoke.click();await button('Conferma revoca').click();
 await page.getByText('Il progetto è occupato. Riprova tra poco.').waitFor();
 assert.equal(writes.length,1,'never retry a mutation automatically');
 await button('Conferma revoca').click();await rejectArrived.promise;
 await page.getByText('Richiesta in corso. Chiudere la finestra non annulla la richiesta.').waitFor();
 assert.ok(await button('Conferma revoca').isDisabled());
 await page.keyboard.press('Escape');
 await page.getByRole('dialog',{name:'Revoca visione Codex'}).waitFor({state:'hidden'});
 await page.setViewportSize({width:980,height:820});
 await button('Nuovo progetto').click();
 const brief=page.getByRole('dialog',{name:'Apri un progetto'});
 const errorArrived=page.waitForResponse(async response=>
  response.request().postDataJSON()?.input?.command?.action==='revoke_codex_vision'&&!(await response.json()).ok);
 rejected.resolve();await errorArrived;
 await assert.doesNotReject(()=>brief.waitFor());
 await page.getByText('Revoca non confermata. Verifica lo stato nella biblioteca.',{exact:true}).waitFor();
 assert.equal(await brief.locator('#dialog-error').textContent(),'');
 assert.equal(await brief.getByText('Dettaglio riservato della vecchia finestra').count(),0);
 await button('Annulla').click();
 await revoke.click();await button('Conferma revoca').click();await withdrawalArrived.promise;
 await button('Chiudi finestra').click();
 // Replace the library DOM during the pending submission, then open a different dialog.
 await revoke.evaluate(e=>{window.previousRevoke=e});
 studio.revision++;
 await page.waitForFunction(()=>!window.previousRevoke.isConnected);
 await revoke.waitFor();
 await button('Nuovo progetto').click();
 withdrawal.resolve();await done.promise;
 await page.getByText('Visione Codex revocata per gli invii futuri.').waitFor();
 assert.ok(await brief.isVisible(),'the older completion must not close a newer modal');
 assert.equal(await brief.getByLabel('Nome',{exact:true}).inputValue(),'');
 await button('Annulla').click();
 await revoke.waitFor({state:'hidden'});
 await page.getByText('Visione Codex non consentita').first().waitFor();
 await page.reload();await button('Biblioteca').click();
 await page.getByText('Visione Codex non consentita').first().waitFor();
 assert.equal(await page.getByRole('button',{name:/Revoca visione Codex · /}).count(),0);
 sources.find(row=>row.id===c).material.codex_vision=true;
 await page.reload();await button('Biblioteca').click();
 await button('Revoca visione Codex · Altro').click();await button('Conferma revoca').click();await hiddenArrival.promise;
 await page.keyboard.press('Escape');
 await button('Altro progetto').click();
 await page.locator('#project-name').getByText('Altro progetto',{exact:true}).waitFor();
 const afterSwitch=page.waitForResponse(r=>r.request().postDataJSON()?.input?.command?.action==='revoke_codex_vision');
 allowHidden.resolve();await afterSwitch;
 assert.equal(await page.locator('#toast').isVisible(),false);
 await button('Progetto').click();
 await button('Brief e ricerca').waitFor();
 studio.explorations=[{status:'completed',request:{engine:'qwen3_vl',max_calls:1,max_seconds:100},elapsed_seconds:7,
  receipts:[{status:'accepted',role:'inspector',model:'Fixture',verdict:'keep'}]},
  {status:'open',reason:'EXPLORATION_WORKER_UNCONFIRMED',request:{engine:'qwen3_vl',max_calls:2,max_seconds:100},elapsed_seconds:0,reserved_seconds:100,
   receipts:[{status:'accepted',role:'inspector',model:'Fixture',verdict:'insufficient',assessment_version:2,missing:'Didascalia invisibile'},
    {status:'interrupted',role:'inspector',model:'Fixture'}]}];
 // Notice can change without incrementing the revision.
 studio.recovery_notice='EXPLORATION_WORKER_UNCONFIRMED';
 await button('Aggiorna').click();
 await page.getByText(/Non è possibile confermare che il motore/).waitFor();
 await page.getByText('100 s accantonati nel budget · non sono tempo trascorso',{exact:true}).waitFor();
 await page.getByText(/7 s misurati · 107 s conteggiati nel budget/).waitFor();
 await page.getByText(/Prove insufficienti · Didascalia invisibile/).waitFor();
 assert.ok(await page.locator('.folio-image').first().isVisible());
 assert.equal(await button('Rifiuta tutte').count(),0);
 studio.explorations.at(-1).status='running';
 delete studio.recovery_notice;
 await button('Aggiorna').click();await button('Ferma prova').waitFor();
 await button('Biblioteca').click();
 await page.getByText('Regia in corso. Attendi la fine o ferma la prova.',{exact:true}).waitFor();
 assert.equal(await page.getByRole('heading',{name:'Biblioteca',exact:true}).count(),0);
 sources.find(row=>row.id===c).material.codex_vision=true;
 // Lease notice retains a conservative running status until the engine can attest completion.
 studio.recovery_notice='EXPLORATION_LEASE_UNAVAILABLE';
 await button('Aggiorna').click();
 await page.getByText('Regia locale · Stato non confermato',{exact:true}).waitFor();
 await button('Biblioteca').click();
 await page.getByText(/Puoi consultare i riferimenti o revocare/).waitFor();
 const detailsAltro=button('Dettagli · Altro');
 await detailsAltro.click();
 assert.equal(await button('Crea variante').count(),0);
 assert.equal(await button('Studia selezione').count(),0);
 assert.equal(await page.getByLabel('Cerca nelle note').count(),0);
 await page.keyboard.press('Escape');
 // A live refresh under uncertainty must not send this user back to work.
 await detailsAltro.evaluate(e=>{window.previousLibraryDetail=e});
 studio.revision++;
 await page.waitForFunction(()=>!window.previousLibraryDetail.isConnected);
 await detailsAltro.waitFor();
 await button('Revoca visione Codex · Altro').click();
 await button('Conferma revoca').click();
 await page.getByText('Visione Codex revocata per gli invii futuri.',{exact:true}).waitFor();
 await button('Revoca visione Codex · Altro').waitFor({state:'hidden'});
 assert.deepEqual(writes,[a,a,a,c,c].map(id=>({action:'revoke_codex_vision',id,sha256,confirm:true})));
 assert.deepEqual(errors,[]);
 console.log('PASS: identical-title focus, archive, digest-bound provenance, real modal replacement and reload, no retry, consultation and revocation without research during uncertain recovery, reserved-time ledger and insufficient critic. Chromium '+browser.version()+'; synthetic RPC fixtures.');
}finally{await browser?.close();await bridge?.close()}
