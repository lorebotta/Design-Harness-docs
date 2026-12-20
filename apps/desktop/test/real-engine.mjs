/** Real Rust + SQLite + desktop transport + sandboxed Chromium; no model calls. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {startBridge,rpcRequest} from '../server.mjs';
const binary=process.env.DESIGN_HARNESS_BIN;if(!binary)throw Error('DESIGN_HARNESS_BIN must point to a built binary');
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const root=await mkdtemp(join(tmpdir(),'Design Harness·prove è-'));const exe=resolve(binary);
const emptyPath=join(root,'exe');await mkdir(emptyPath);
const environment={HOME:root,XDG_DATA_HOME:join(root,'xdg'),DESIGN_HARNESS_HOME:join(root,'app data'),DESIGN_HARNESS_RESOURCES:resolve(process.env.DESIGN_HARNESS_RESOURCES||'.'),PATH:emptyPath,LANG:'C.UTF-8'};
const via=r=>rpcRequest(exe,r,{env:environment,timeout:12000});
const b=await startBridge({invoke:via});let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,chromiumSandbox:true,headless:true});
 const page=await browser.newPage({viewport:{width:1280,height:840}});page.setDefaultTimeout(11000);const origins=new Set();page.on('request',req=>origins.add(new URL(req.url()).origin));
 await page.goto(b.url);await page.getByText('Studio connesso',{exact:true}).waitFor();await page.getByRole('button',{name:'Crea il primo progetto'}).click();await page.getByLabel('Nome',{exact:true}).fill('Progetto reale È');await page.getByRole('button',{name:'Apri progetto',exact:true}).click();
 await page.getByRole('button',{name:'Crea una sessione',exact:true}).click();await page.getByLabel('Titolo della conversazione').fill('Prima sessione reale');await page.getByRole('button',{name:'Crea sessione',exact:true}).click();
 await page.getByLabel('Messaggio all’agente',{exact:true}).fill('Come trovo il prossimo appuntamento?');await page.getByRole('button',{name:'Invia messaggio'}).click();
 await page.getByText('Come trovo il prossimo appuntamento?',{exact:true}).waitFor();
 await page.waitForFunction(()=>/Verifiche aperte|Da verificare|Errore tecnico|Problema rilevato/.test(document.querySelector('#run-state')?.textContent||''));
 const p=await via({v:1,id:'verify-read',op:'workspace.get',input:{}});assert.equal(p.ok,true);const data=p.output;
 assert.equal(data.projects.length,1);assert.equal(data.sessions.length,1);assert.equal(data.projects[0].name,'Progetto reale È');assert.equal(data.settings.allow_remote,false);
 assert.equal(data.messages.filter(x=>x.role==='user').length,1);assert.deepEqual(data.candidates,[]);assert.ok(data.run.verdict==='OPEN','provider not configured must be OPEN not PASS: '+data.run.verdict);
 assert.ok(data.events.length>0);await page.reload();await page.getByRole('heading',{name:'Prima sessione reale'}).waitFor();await page.getByText('Come trovo il prossimo appuntamento?',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Tavolo di lavoro',exact:true}).click();await page.getByRole('button',{name:'Cronologia',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'Applica al progetto',exact:true}).count(),0);
 await page.getByRole('button',{name:'Nuovo progetto',exact:true}).click();await page.getByLabel('Nome',{exact:true}).fill('Secondo progetto');await page.getByRole('button',{name:'Apri progetto',exact:true}).click();
 await page.getByRole('button',{name:'Crea una sessione',exact:true}).waitFor();await page.getByRole('button',{name:'Progetto reale È',exact:true}).click();await page.getByRole('heading',{name:'Cronologia',exact:true}).waitFor();await page.getByRole('button',{name:'Conversazione',exact:true}).click();await page.getByRole('heading',{name:'Prima sessione reale'}).waitFor();
 assert.deepEqual([...origins],[b.origin]);console.log(JSON.stringify({version:browser.version(),engine:'actual Rust binary',store:'actual SQLite',project:data.projects.length,sessions:data.sessions.length,messages:data.messages.length,events:data.events.length,verdict:data.run.verdict,multiProjectRoundTrip:true,reloadPersisted:true,remoteProviderAllowed:false,providerExecuted:false},null,2));
}finally{await browser?.close();await b.close();await rm(root,{force:true,recursive:true});}
