/** Real Rust + SQLite + desktop transport + sandboxed Chromium; no model calls. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {startBridge,rpcRequest} from '../server.mjs';
const binary=process.env.DESIGN_HARNESS_BIN;if(!binary)throw Error('DESIGN_HARNESS_BIN must point to a built binary');
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const root=await mkdtemp(join(tmpdir(),'Design Harness·prove è-'));const exe=resolve(binary);
const emptyPath=join(root,'exe');await mkdir(emptyPath);
const environment={HOME:root,XDG_DATA_HOME:join(root,'xdg'),DESIGN_HARNESS_HOME:join(root,'app data'),DESIGN_HARNESS_RESOURCES:resolve(process.env.DESIGN_HARNESS_RESOURCES||'.'),PATH:emptyPath,LANG:'C.UTF-8'};
const via=r=>{
 const render=['compose','extend','derive'].includes(r.input.command?.action);
 const env=render?{...environment,PATH:dirname(process.execPath),SystemRoot:process.env.SystemRoot,TEMP:root,TMP:root}:environment;
 return rpcRequest(exe,r,{env,timeout:render?25000:12000});
};
const b=await startBridge({invoke:via});let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,chromiumSandbox:true,headless:true});
 const page=await browser.newPage({viewport:{width:1280,height:840}});page.setDefaultTimeout(11000);const origins=new Set();page.on('request',req=>origins.add(new URL(req.url()).origin));
 await page.goto(b.url);await page.getByText('Studio connesso',{exact:true}).waitFor();await page.getByRole('button',{name:'Crea il primo progetto'}).click();await page.getByLabel('Nome',{exact:true}).fill('Attività dello studio');await page.getByRole('button',{name:'Apri progetto',exact:true}).click();
 await page.getByRole('button',{name:'Crea una sessione',exact:true}).click();await page.getByLabel('Titolo della conversazione').fill('La prossima data');await page.getByRole('button',{name:'Crea sessione',exact:true}).click();
 await page.getByLabel('Messaggio all’agente',{exact:true}).fill('Come trovo il prossimo appuntamento?');await page.getByRole('button',{name:'Invia messaggio'}).click();
 await page.getByText('Come trovo il prossimo appuntamento?',{exact:true}).waitFor();
 const button=name=>page.getByRole('button',{name,exact:true});
 const screen=async name=>{
  const dir=process.env.DESIGN_HARNESS_UI_EVIDENCE;
  if(dir){
   await mkdir(dir,{recursive:true});await page.locator('#toast').waitFor({state:'hidden'});
   await page.screenshot({path:join(dir,'studio-'+name+'.png')});
  }
 };
 await page.getByRole('heading',{name:'Ricerca visiva'}).waitFor();
 assert.equal(await page.locator('#brief').isVisible(),false);
 const p=await via({v:1,id:'verify-read',op:'workspace.get',input:{}});assert.equal(p.ok,true);const data=p.output;
 assert.equal(data.projects.length,1);assert.equal(data.sessions.length,1);assert.equal(data.projects[0].name,'Attività dello studio');assert.equal(data.settings.allow_remote,false);
 assert.equal(data.messages.filter(x=>x.role==='user').length,1);assert.deepEqual(data.candidates,[]);
 assert.equal(data.studio.state,'research');assert.equal(data.studio.chosen,null);
 await screen('research');
 await button('Esplora la biblioteca').click();
 await page.locator('.library-image img').nth(5).waitFor();
 const columns=()=>page.locator('.library-list article').evaluateAll(nodes=>nodes.filter(n=>n.offsetTop===nodes[0].offsetTop).length);
 const open=page.locator('.library-image').first();
 await page.setViewportSize({width:1440,height:1040});assert.equal(await columns(),4);await screen('library-grid');
 await open.click();
 await page.locator('.library-notes').getByText('Licenza',{exact:true}).waitFor();
 assert.equal(await page.locator('.library-notes a').count(),0);
 await screen('library-detail');
 await page.keyboard.press('Escape');
 await page.setViewportSize({width:390,height:844});assert.equal(await columns(),2);await screen('library-grid-mobile');
 await open.click();await screen('library-detail-mobile');await page.keyboard.press('Escape');
 await page.setViewportSize({width:1280,height:840});
 assert.equal(await columns(),3);
 await button('Torna al lavoro').click();
 for(const [question,query] of [['Cosa viene prima?','data'],['Come cambia la vista?','calendario']]){
  await page.getByLabel('Domanda',{exact:true}).fill(question);
  await page.getByLabel('Parole chiave').fill(query);
  await button('Cerca nella raccolta').click();
  await page.getByRole('heading',{name:question}).waitFor();
 }
 // Stand in for the local author at the CLI boundary. No composition operations on the HTTP bridge.
 const studio=async command=>{
  const r=await via({v:1,id:'fixture',op:'studio',input:{project_id:data.project_id,session_id:data.session_id,command}});
  assert.equal(r.ok,true,JSON.stringify(r.error));return r.output;
 };
 const layout=(fill,columns=1,width=1200,height=800)=>({width,height,layers:[
  {type:'rect',x:0,y:0,width,height,fill},
  ...Array.from({length:columns},(_,i)=>({type:'rect',x:32+i*width/columns,y:64,width:width/columns-64,height:height-128,fill:'#fff8ed'}))
 ]});
 // Import is CLI-only. The shell can read the sample but must never receive the source path.
 const bytes=Buffer.from(await page.evaluate(()=>{
  const c=document.createElement('canvas');c.width=640;c.height=460;const ctx=c.getContext('2d');
  ctx.fillStyle='#ded9cc';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#743e36';ctx.fillRect(112,60,416,340);
  return c.toDataURL().split(',')[1];
 }),'base64');
 const file=join(root,'studio-reference.png');await writeFile(file,bytes);
 const reference={id:'quadro',image_id:'quadro.png',role:'inspiration',origin:'Archivio di prova',
  sha256:createHash('sha256').update(bytes).digest('hex'),permissions:{local:true,vision:true,index:true,external:false},
  task:'Misurare la cornice',criterion:'Proporzioni del margine',limits:'Solo per confronto'};
 const imported=await via({v:1,id:'source',op:'library',input:{project_id:data.project_id,command:{action:'import',file,source:reference}}});
 assert.equal(imported.ok,true,JSON.stringify(imported.error));
 const changed=page.waitForResponse(async r=>r.url()===b.origin+'/rpc'&&(await r.json()).output?.studio?.library_revision>0);
 await button('Aggiorna').click();await changed;
 await button('Esplora la biblioteca').click();
 await page.getByLabel('Cerca nelle note').fill('cornice');
 const search=page.waitForResponse(r=>r.url()===b.origin+'/rpc'&&r.request().postDataJSON().input?.command?.action==='search');
 await button('Cerca').click();await search;
 await page.getByAltText(reference.criterion).waitFor();
 await screen('library');
 await page.setViewportSize({width:390,height:844});await screen('library-mobile');
 await page.setViewportSize({width:1280,height:840});
 await button('Dettagli · '+reference.criterion).click();
 await button('Ingrandisci '+reference.criterion).click();await page.keyboard.press('Escape');await page.keyboard.press('Escape');
 await button('Seleziona '+reference.criterion).click();
 await button('Studia selezione').click();
 await page.getByLabel('Domanda',{exact:true}).fill('Quanto spazio lasciare attorno alla data?');
 await page.getByText('Criteri facoltativi',{exact:true}).click();
 const methods=page.locator('.method-picker input');
 await methods.nth(4).waitFor();
 assert.equal(await methods.count(),5);
 await methods.first().check();
 await button('Avvia studio').click();
 await page.getByRole('heading',{name:'Quanto spazio lasciare attorno alla data?'}).waitFor();
 let state=await studio({action:'get'});
 assert.deepEqual(state.studies.at(-1).methods,['uiux-task']);
 assert.deepEqual(state.studies.at(-1).sources.map(s=>s.id),['quadro']);
 for(const [i,title] of ['Giorno','Settimana'].entries()){
  const observations=state.studies[i].sources.map(source=>({id:source.id,detail:source.criterion,decision:'Non riutilizzare i materiali nella prova geometrica.'}));
  state=await studio({action:'compose',revision:state.revision,study_id:state.studies[i].id,title,concept:'Lettura per '+title.toLowerCase(),preserve:'La data',behavior:'Scegliere una data',observations,layout:layout(i?'#275054':'#8c4840',i?3:1)});
 }
 const id=state.boards[0].id;
 for(const [frame,design] of [['mobile',layout('#584868',1,390,844)],['interior',layout('#344853',2)],['interaction',layout('#664932',4)]]){
  state=await studio({action:'extend',revision:state.revision,id,frame,layout:design});
 }
 await button('Aggiorna').click();
 await button('Scegli Giorno').waitFor();
 await page.getByAltText('Giorno · Desktop').waitFor();
 await page.getByAltText('Settimana · Desktop').waitFor();
 await screen('gallery');
 // Compare two synthetic layouts in the disposable project before choosing.
 await button('Confronta').click();
 await button('Valuta la coppia').click();
 const verdict=page.getByLabel('Come vedi le due tavole?');
 await verdict.selectOption('variant');
 await page.getByLabel('Che cosa osservi?').fill('Entrambe hanno un margine esterno.');
 await page.getByLabel('Quale effetto ha?').fill('Lo sguardo parte dal centro.');
 await page.getByLabel('Quale domanda vuoi esplorare?').fill('Cosa succede se la data resta sul bordo?');
 await screen('contrast-form');
 await button('Salva confronto').click();
 await page.getByText('Il tuo confronto · Varianti della stessa direzione').waitFor();
 await page.reload();
 await page.getByText('Direzione 01 · 2 varianti').waitFor();
 await page.getByAltText('Settimana · Desktop').waitFor();
 assert.equal(await button('Scegli Giorno').count(),0);
 await screen('variants');
 await button('Confronta').click();
 await page.getByText('Il tuo confronto · Varianti della stessa direzione').click();
 await page.getByText('Cosa succede se la data resta sul bordo?').waitFor();
 await page.setViewportSize({width:390,height:844});
 await button('Modifica confronto').scrollIntoViewIfNeeded();
 await screen('contrast-mobile');
 await page.setViewportSize({width:1280,height:840});
 await button('Modifica confronto').click();
 await verdict.selectOption('distinct');
 await page.getByLabel('Che cosa osservi?').fill('Un campo unico e tre colonne.');
 await page.getByLabel('Quale effetto ha?').fill('Le colonne permettono di accostare le date.');
 await button('Salva confronto').click();
 await page.getByText('Il tuo confronto · Direzioni diverse').waitFor();
 await button('Galleria').click();
 await button('Scegli Giorno').waitFor();
 assert.equal((await studio({action:'get'})).contrasts[0].author,'user');
 await button('Preferita · Giorno').click();
 await page.locator('.folio-heart[aria-pressed=true]').waitFor();
 await button('Mobile').click();
 await page.getByAltText('Giorno · Mobile').waitFor();
 await button('Aggiungi nota · Giorno').click();
 await page.getByLabel('Nota per questa vista').fill('Mantieni la data in alto');
 await button('Salva nota').click();
 await page.getByText('Mantieni la data in alto').waitFor();
 await page.reload();await page.getByAltText('Giorno · Desktop').waitFor();
 assert.equal(await button('Preferita · Giorno').getAttribute('aria-pressed'),'true');
 assert.match(await page.locator('.folio-note').innerText(),/Mobile · Mantieni la data in alto/);
 await button('Scegli Giorno').click();await button('Annulla').click();
 assert.equal((await studio({action:'get'})).chosen,null);
 await button('Scegli Giorno').click();await button('Conferma scelta').click();
 await page.getByText('Direzione scelta · Giorno').waitFor();
 assert.equal((await studio({action:'get'})).chosen,id);
 assert.equal(await button('Scegli Giorno').count(),0);
 assert.equal(await button('Applica al progetto').count(),0);
 await button('Nuovo progetto').click();await page.getByLabel('Nome',{exact:true}).fill('Secondo progetto');await button('Apri progetto').click();
 await button('Crea una sessione').waitFor();
 await button('Biblioteca').click();
 await page.locator('.library-tools').getByText(/riferiment/).first().waitFor();
 assert.equal(await page.getByAltText(reference.criterion).count(),0);
 await button('Torna al lavoro').click();await button('Attività dello studio').click();
 await page.getByText('Direzione scelta · Giorno').waitFor();
 await page.setViewportSize({width:390,height:844});await page.getByAltText('Giorno · Desktop').waitFor();await screen('narrow');
 await button('Rifiuta tutte').click();
 await page.getByLabel('Cosa deve cambiare?').fill('Aumenta la distanza tra le date');
 await button('Rifiuta la serie').click();await page.getByText(/Serie 01 · Aumenta la distanza/).waitFor();
 assert.equal((await studio({action:'get'})).state,'research');
 // Exercise an actual photo variant in a disposable project. Browser receives no file path.
 const material=async command=>via({v:1,id:'photo',op:'library',input:{project_id:data.project_id,command}});
 const photo=Buffer.from(await page.evaluate(()=>{
  const c=document.createElement('canvas');c.width=600;c.height=400;
  const ctx=c.getContext('2d');ctx.fillStyle='#938979';ctx.fillRect(0,0,600,400);
  return c.toDataURL().split(',')[1];
 }),'base64');
 const path=join(root,'room.png');await writeFile(path,photo);
 const original={...reference,id:'room',image_id:'room.png',role:'asset',criterion:'Interno',sha256:createHash('sha256').update(photo).digest('hex'),
  material:{kind:'photo',identification:'Stanza di prova',metadata_url:'https://example.invalid/room',website:true,modify:true,distribute:false,license:'Autorizzazione privata'}};
 const saved=await material({action:'import',file:path,source:original});
 assert.equal(saved.ok,true,JSON.stringify(saved.error));
 await page.reload();await button('Esplora la biblioteca').click();
 await button('Dettagli · Interno').click();await button('Crea variante').click();
 await page.setViewportSize({width:320,height:700});
 await page.getByLabel('Nome della variante').fill('ritaglio');
 await page.getByLabel('Larghezza in pixel').fill('800');
 await page.getByLabel('Altezza in pixel').fill('800');
 await page.getByLabel('Luce in percentuale').fill('120');
 await page.getByLabel('Fuoco orizzontale').fill('0');
 assert.ok(await page.locator('#dialog').evaluate(e=>e.scrollWidth<=e.clientWidth));
 await screen('variant');
 await button('Salva copia').click();
 await button('Dettagli · Interno · ritaglio').click();
 assert.equal(await button('Crea variante').count(),0);
 const all=(await material({action:'list'})).output.sources;
 assert.equal(all.find(s=>s.id==='room').sha256,original.sha256);
 const variant=all.find(s=>s.id==='ritaglio');
 assert.equal(variant.derivation.parent_sha256,original.sha256);
 assert.equal(variant.derivation.brightness,120);
 assert.equal(variant.derivation.focus_x,0);
 assert.equal(variant.derivation.height,800);
 assert.equal(variant.derivation.width,800);
 assert.deepEqual([...origins],[b.origin]);
 console.log('Rust/SQLite, library, three studies, gallery, notes, favorite, selection, reload, cross-project isolation and rejection passed.');
}finally{await browser?.close();await b.close();await rm(root,{force:true,recursive:true});}
