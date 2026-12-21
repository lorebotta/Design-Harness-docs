/** Optional, destructive ONLY in the rights test's explicitly marked disposable profile.
 * The fixture seeds owned, synthetic web materials. All UI actions use real Rust and SQLite;
 * no remote client, public website, or real person is involved. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,resolve,relative,isAbsolute,sep} from 'node:path';
import {rpcRequest,startBridge} from '../server.mjs';
const binary=process.env.DESIGN_HARNESS_BIN, supplied=process.env.DESIGN_HARNESS_SYNTHETIC_HOME;
if(!binary||!supplied)throw Error('Indica il binario integrato e il profilo temporaneo sintetico creato dalla prova sui diritti.');
const home=await realpath(supplied),tmp=await realpath(tmpdir()),rel=relative(tmp,home);
if(!rel||rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))throw Error('Il profilo deve essere in una sottocartella temporanea dedicata.');
const {kind,project_id,original_id,derivative_id}=JSON.parse(await readFile(join(home,'design-harness-synthetic-ui-fixture.json'),'utf8'));
assert.equal(kind,'synthetic-web-vision-fixture');
for(const id of [project_id,original_id,derivative_id])assert.match(id,/^[a-zA-Z0-9._-]{1,128}$/);
assert.notEqual(original_id,derivative_id);
const env={HOME:home,DESIGN_HARNESS_HOME:home,DESIGN_HARNESS_RESOURCES:resolve(process.env.DESIGN_HARNESS_RESOURCES||'.'),
 PATH:dirname(process.execPath),SystemRoot:process.env.SystemRoot,TEMP:home,TMP:home};
const rpc=envelope=>rpcRequest(resolve(binary),envelope,{env,timeout:60000});
async function library(command){
 const result=await rpc({v:1,id:randomUUID(),op:'library',input:{project_id,command}});
 assert.equal(result.ok,true,result.error?.code);return result.output;
}
const sources=async()=>{const {sources}=await library({action:'list'});return [original_id,derivative_id].map(id=>{
 const s=sources.find(s=>s.id===id);assert.ok(s);return s;
})};
const [original,crop]=await sources();
assert.equal(original.material.codex_vision,true);assert.equal(crop.material.codex_vision,true);
assert.equal(crop.derivation.parent_id,original_id);
const bytes=async row=>{const picture=await library({action:'picture',id:row.id});
 assert.equal(picture.sha256,row.sha256);return createHash('sha256').update(Buffer.from(picture.png,'base64')).digest('hex')};
assert.equal(await bytes(original),original.sha256);assert.equal(await bytes(crop),crop.sha256);
const seen=[],origins=new Set();
const bridge=await startBridge({invoke:async envelope=>{
 const {op,input}=envelope;
 assert.ok(['workspace.get','library'].includes(op));
 if(op==='library'){
  assert.equal(input.project_id,project_id);let cmd=input.command;
  assert.ok(['list','picture','revoke_codex_vision'].includes(cmd.action));
  if(cmd.action==='revoke_codex_vision'){
   assert.deepEqual(cmd,{action:'revoke_codex_vision',id:original_id,sha256:original.sha256,confirm:true});seen.push(cmd);
  }
 }
 return rpc(envelope);
}});
let browser;
try{
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,chromiumSandbox:true,headless:true});
 const page=await browser.newPage({viewport:{width:980,height:820}});
 page.setDefaultTimeout(45000);page.on('request',req=>{if(/^https?:/.test(req.url()))origins.add(new URL(req.url()).origin)});
 const btn=name=>page.getByRole('button',{name,exact:true});
 await page.goto(bridge.url);
 await btn('Biblioteca').click();
 const revoke=btn('Revoca visione Codex · '+(original.title||original.criterion));await revoke.waitFor();
 await revoke.focus();await page.keyboard.press('Enter');await btn('Annulla').click();assert.equal(seen.length,0);
 await revoke.click();await btn('Conferma revoca').click();await page.getByText('Visione Codex revocata per gli invii futuri.',{exact:true}).waitFor();
 await revoke.waitFor({state:'detached'});
 assert.equal(seen.length,1);
 const [after,parented]=await sources();
 assert.equal(!!after.material.codex_vision,false);assert.equal(!!parented.material.codex_vision,false);
 assert.equal(after.material.license,original.material.license);assert.equal(after.material.website,original.material.website);
 assert.equal(await bytes(after),original.sha256);assert.equal(await bytes(parented),crop.sha256);
 assert.deepEqual([...origins],[bridge.origin]);
 console.log('PASS: real Chromium → loopback → Rust → SQLite; cancel writes nothing, one confirmed withdrawal covers original+derivative, re-opened storage preserves both image hashes. No external origin or provider.');
}finally{await browser?.close();await bridge.close()}
