/** Browser → desktop bridge → real Rust/SQLite and captured sandboxed Chromium evidence. No model. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {execFile} from 'node:child_process';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {promisify} from 'node:util';
import {startBridge,rpcRequest} from '../server.mjs';

const exe=process.env.DESIGN_HARNESS_BIN, chromiumPath=process.env.CHROMIUM_BIN;
if(!exe||!chromiumPath)throw Error('Set DESIGN_HARNESS_BIN, CHROMIUM_BIN and PLAYWRIGHT_MODULE for this isolated test.');
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const root=await mkdtemp(join(tmpdir(),'Design Harness·bundle è-'));
const project=join(root,'Studio a due file');
await mkdir(project);
const css='main{color:rgb(21,31,43)}';
const png='iVBORw0KGgoAAAANSUhEUgAAAAgAAAAFCAIAAAD38zoCAAAAFElEQVR4nGMUlddmwAaYsIpSVwIAMH0AadZ7kTsAAAAASUVORK5CYII=';
await writeFile(join(project,'index.html'),'<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prova locale</title><link rel="stylesheet" href="style.css"></head><body><main><h1>Contatti</h1><img src="swatch.png" alt="Campione locale" width="8" height="5"></main></body></html>');
await writeFile(join(project,'style.css'),css);
await writeFile(join(project,'swatch.png'),Buffer.from(png,'base64'));
const flow=join(root,'flow.json');
await writeFile(flow,JSON.stringify({steps:[{action:'expectText',role:'heading',name:'Contatti',value:'Contatti'}]}));
const env={HOME:root,DESIGN_HARNESS_HOME:join(root,'data'),DESIGN_HARNESS_RESOURCES:resolve(process.env.DESIGN_HARNESS_RESOURCES||'.'),
 DESIGN_HARNESS_CHROMIUM:resolve(chromiumPath),PATH:dirname(process.execPath),LANG:'C.UTF-8'};
const via=req=>rpcRequest(resolve(exe),req,{env,timeout:14000});
const bridge=await startBridge({invoke:via});let browser;
try {
 const verified=await promisify(execFile)(resolve(exe),['verify','--project',project,'--flow',flow,'--json'],{env,timeout:120_000});
 const proof=JSON.parse(verified.stdout);assert.equal(proof.verdict,'PASS',JSON.stringify(proof));
 const before=await via({v:1,id:'verify-read',op:'workspace.get',input:{}});assert.equal(before.ok,true);
 const state=before.output;assert.equal(state.run.id,proof.run_id);assert.ok(state.candidates.length);
 const {project_id,session_id}=state;
 const reply=await via({v:1,id:'prove-bundle',op:'preview.get',input:{project_id,session_id,candidate_id:state.candidates[0].id}});
 assert.equal(reply.ok,true);assert.equal(Buffer.from(reply.output.assets['style.css'].b64,'base64').toString('utf8'),css);
 assert.equal(reply.output.assets['swatch.png'].b64,png);
 assert.deepEqual(Object.keys(reply.output.captures).sort(),['desktop','phone','tablet']);

 browser=await chromium.launch({executablePath:resolve(chromiumPath),headless:true,chromiumSandbox:true});
 const page=await browser.newPage({viewport:{width:1280,height:840}});page.setDefaultTimeout(11000);
 const reachable=new Set();page.on('response',p=>reachable.add(new URL(p.url()).origin));
 await page.goto(bridge.url);await page.getByText('Studio connesso',{exact:true}).waitFor();
 const frame=page.frameLocator('#workspace-view iframe');await frame.getByRole('heading',{name:'Contatti',exact:true}).waitFor();
 assert.equal(await frame.locator('main').evaluate(el=>getComputedStyle(el).color),'rgb(21, 31, 43)');
 assert.equal(await frame.getByRole('img',{name:'Campione locale'}).evaluate(el=>el.naturalWidth),8);
 await page.getByRole('button',{name:'Cattura del browser',exact:true}).click();
 const image=page.locator('#workspace-view img[alt^="Cattura verificabile"]');
 await image.waitFor({state:'visible'});assert.equal(await image.evaluate(el=>el.naturalWidth),1440);
 await page.getByRole('button',{name:'Telefono',exact:true}).click();
 await image.waitFor({state:'visible'});assert.equal(await image.evaluate(el=>el.naturalWidth),390);
 assert.deepEqual([...reachable],[bridge.origin]);
 console.log(JSON.stringify({cliVerdict:proof.verdict,realRustBundle:true,cssAndRasterMatchSnapshotBytes:true,renderColor:'rgb(21,31,43)',verifiedChromiumCapturesFromRust:['phone','tablet','desktop'],renderedWidths:[1440,390],realProviderCalls:0,externalResponses:0},null,2));
}finally{await browser?.close();await bridge.close();await rm(root,{recursive:true,force:true});}
