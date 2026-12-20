/** Opt-in desktop test. One public HTTPS site. No account, asset approval or model. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {startBridge,rpcRequest} from '../server.mjs';
import {publicPage} from '../research.mjs';

const site=publicPage(process.env.DESIGN_HARNESS_PUBLIC_TEST_PAGE);
const extended=process.env.DESIGN_HARNESS_TEST_SCOPE==='same-origin';
const media=process.env.DESIGN_HARNESS_TEST_PHOTO;
const external=media&&media!=='same-origin'?publicPage(media):null;
let group=site.origin;
const binary=resolve(process.env.DESIGN_HARNESS_BIN);
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const root=await mkdtemp(join(tmpdir(),'harness-public-'));
const env={DESIGN_HARNESS_HOME:join(root,'home'),DESIGN_HARNESS_RESOURCES:resolve(process.env.DESIGN_HARNESS_RESOURCES||'.'),
 PATH:dirname(process.execPath),SystemRoot:process.env.SystemRoot,TEMP:root,TMP:root,HOME:root};
const requests=new Map();
const bridge=await startBridge({invoke:async envelope=>{
 const {op,input}=envelope;
 assert.ok(['workspace.get','project.create','session.create','settings.update','message.send','studio'].includes(op));
 if(op==='message.send'){
  assert.equal(new URL(input.public_page).href,site.href);
  assert.equal(!!input.explore_site,extended);
 }
 if(op==='studio'){
  const c=input.command;
  assert.equal(c.action,'inspect_material');
  assert.ok(c.confirm&&Array.from(requests.keys()).filter(url=>new URL(url).origin===group).length<6&&!requests.has(c.url));
  assert.equal(new URL(c.url).origin,group);
  assert.equal(new URL(c.page).origin,site.origin);
  requests.set(c.url,{});
 }
 const result=await rpcRequest(binary,envelope,{env});
 if(!result.ok)console.log('Operazione interrotta',op,result.error.code);
 if(op==='studio'&&result.ok){
  const {sha256,width,height}=result.output;
  requests.set(input.command.url,{sha256,width,height});
 }
 return result;
}});
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,chromiumSandbox:true,headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:950}});
 page.setDefaultTimeout(12000);
 const origins=new Set();
 page.on('request',req=>origins.add(new URL(req.url()).origin));
 const button=name=>page.getByRole('button',{name,exact:true});
 const dialog=page.locator('#dialog');
 await page.goto(bridge.url);
 await button('Crea il primo progetto').click();
 await page.getByLabel('Nome',{exact:true}).fill('Controllo pubblico');
 await button('Apri progetto').click();
 await button('Crea una sessione').click();
 await page.getByLabel('Titolo della conversazione').fill('Identità');
 await button('Crea sessione').click();
 await button('Impostazioni').click();
 await page.getByLabel('Consenti la ricerca online').check();
 await button('Salva impostazioni').click();
 await dialog.waitFor({state:'hidden'});
 await page.locator('#brief').fill('Studia il sito e cerca foto e marchio '+site.href);
 await button('Invia messaggio').click();
 assert.equal(await page.getByLabel('Pagina pubblica',{exact:true}).inputValue(),site.href);
 if(extended)await page.getByLabel('Estendi la ricerca').check();
 await page.getByLabel('Carica fino a 6 anteprime').check();
 await page.getByLabel('Autorizzo la lettura di questa pagina').check();
 await button('Invia e cerca').click();
 await page.locator('#dialog-error:not(:empty)').or(page.locator('.material-search')).first().waitFor({timeout:65000});
 assert.equal(await page.locator('#dialog-error').textContent(),'');
 await page.locator('.material-search [role=status]').filter({hasText:/caricate|disponibili|interrotto/}).first().waitFor({timeout:150000});
 const read=async()=> (await rpcRequest(binary,{v:1,id:'verify-read',op:'workspace.get',input:{}},{env})).output.studio;
 const doc=await read();
 assert.deepEqual(doc.required_materials,['logo','photo']);
 assert.deepEqual(doc.missing_materials,doc.required_materials);
 assert.ok(await button('Prova regia locale').isDisabled());
 assert.equal(doc.library_revision,0);
 assert.equal(doc.boards.length,0);
 const items=doc.surveys.flatMap(r=>r.items);
 if(external){
  assert.ok(Array.from(requests.keys()).every(url=>new URL(url).origin===site.origin));
  group=external.origin;
  // The group button is hidden as soon as all previews have arrived.
  const load=button('Mostra 6 anteprime da '+external.hostname);
  const status=page.locator('.material-heading').filter({hasText:external.hostname}).getByRole('status');
  await load.click();
  await status.filter({hasText:/caricate|disponibili|interrotto/}).waitFor({timeout:150000});
  assert.ok(Array.from(requests.keys()).some(url=>new URL(url).origin===group&&requests.get(url).sha256));
 }
 const previews=Array.from(requests,([url,info])=>{
  const item=items.find(i=>i.url===url);
  return {origin:new URL(url).origin,kind:item?.kind,via:item?.via,...info};
 });
 const visible=previews.filter(i=>i.sha256);
 console.log(JSON.stringify({site:site.origin,pages:doc.surveys.length,previews,imported:doc.library_revision}));
 assert.ok(visible.some(i=>i.kind==='logo'));
 assert.ok(visible.some(i=>['photo','unverified'].includes(i.kind)));
 assert.equal(await page.locator('.material-preview img').count(),visible.length);
 assert.equal(await page.locator('.material-sheet img').count(),visible.length);
 for(const width of [1440,390,320]){
  await page.setViewportSize({width,height:880});
  assert.ok(await page.locator('#directions').evaluate(el=>el.scrollWidth<=el.clientWidth));
 }
 await page.reload();
 await page.getByRole('heading',{name:'Ricerca visiva'}).waitFor();
 assert.equal(await page.locator('.material-preview img').count(),0);
 assert.equal(await page.locator('.material-sheet img').count(),0);
 assert.equal((await read()).revision,doc.revision);
 assert.deepEqual([...origins],[bridge.origin]);
}finally{
 await browser?.close();
 await bridge.close();
 await rm(root,{force:true,recursive:true});
}
