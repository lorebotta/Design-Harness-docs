/** Real Rust/SQLite and desktop bridge: UTF-8 boundary, actionable error, unchanged draft. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {startBridge,rpcRequest} from '../server.mjs';

const exe=process.env.DESIGN_HARNESS_BIN,chrome=process.env.CHROMIUM_BIN;
if(!exe||!chrome)throw Error('Set DESIGN_HARNESS_BIN, CHROMIUM_BIN and PLAYWRIGHT_MODULE for this isolated test.');
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const root=await mkdtemp(join(tmpdir(),'dh-brief-length-')),project=join(root,'Studio fittizio'),elsewhere=join(root,'Studio spostato');
let bridge,browser,moved=false;
try{
 await mkdir(project);await writeFile(join(project,'kept.txt'),'Originale');
 const env={HOME:root,DESIGN_HARNESS_HOME:join(root,'private'),PATH:join(root,'empty-path'),
  DESIGN_HARNESS_RESOURCES:resolve(process.env.DESIGN_HARNESS_RESOURCES||'.'),LANG:'C.UTF-8'};
 await mkdir(env.PATH);
 const invoke=r=>rpcRequest(resolve(exe),r,{env,timeout:14000});
 const call=async(op,input={})=>{
  const reply=await invoke({v:1,id:randomUUID(),op,input});
  assert.equal(reply.ok,true,op+': '+reply.error?.code);
  return reply.output;
 };
 const p=await call('project.create',{name:'Prova del brief',path:project});
 const session=await call('session.create',{...p,title:'Brief al limite'});
 const sends=[];let unavailable=false;
 bridge=await startBridge({invoke:async r=>{
  assert.ok(['workspace.get','message.send'].includes(r.op),r.op);
  if(r.op!=='message.send')return invoke(r);
  // One authentic, different error on exactly the same oversized text: the
  // fictional source is temporarily unavailable, then restored before replying.
  if(unavailable){await rename(project,elsewhere);moved=true;}
  try{const reply=await invoke(r);sends.push(reply.ok?'OK':reply.error?.code);return reply;}
  finally{if(moved){await rename(elsewhere,project);moved=false;}unavailable=false;}
 }});
 browser=await chromium.launch({executablePath:resolve(chrome),headless:true,chromiumSandbox:true});
 const page=await browser.newPage({viewport:{width:1280,height:840}});page.setDefaultTimeout(11000);
 const errors=[],egress=[];
 page.on('pageerror',e=>errors.push(e.name));
 await page.route('**/*',r=>{
  const origin=new URL(r.request().url()).origin;
  if(origin===bridge.origin)return r.continue();
  egress.push(origin);return r.abort();
 });
 await page.goto(bridge.url);
 const editor=page.getByRole('textbox',{name:'Messaggio all’agente'}),status=page.locator('#toast[role=status]');
 const limit='è'.repeat(8190)+'😀',large=limit+'x',hint='Il brief è troppo lungo. Accorcialo e riprova.';
 assert.equal(Buffer.byteLength(limit),16384);assert.equal(Buffer.byteLength(large),16385);
 await editor.fill(large);assert.ok(large.length<await editor.evaluate(e=>e.maxLength));
 await editor.evaluate(e=>e.setSelectionRange(11,14));
 const submit=async()=>{
  const next=page.waitForResponse(r=>r.url()===bridge.origin+'/rpc'&&r.request().postDataJSON().op==='message.send');
  await page.keyboard.press('Enter');return (await next).json();
 };
 const retained=async()=>{
  assert.equal(await editor.inputValue(),large);
  assert.deepEqual(await editor.evaluate(e=>[e.selectionStart,e.selectionEnd,e===document.activeElement]),[11,14,true]);
  const stored=await call('workspace.get',session);
  assert.deepEqual(stored.messages,[]);assert.equal(stored.studio,null);assert.equal(stored.run,null);
 };
 const rejected=await submit();assert.equal(rejected.error?.code,'INVALID_text');
 await status.getByText(hint,{exact:true}).waitFor();await retained();
 assert.ok((await status.ariaSnapshot()).includes(hint));
 unavailable=true;
 const different=await submit();assert.equal(different.ok,false);assert.notEqual(different.error?.code,'INVALID_text');
 await status.getByText(different.error.detail,{exact:true}).waitFor();await retained();
 assert.notEqual(await status.textContent(),hint);
 await editor.fill(limit);const accepted=await submit();assert.equal(accepted.ok,true,accepted.error?.code);
 await page.getByRole('heading',{name:'Ricerca visiva',exact:true}).waitFor();
 const readback=await call('workspace.get',session);
 assert.deepEqual(readback.messages.map(m=>[m.role,m.text]),[['user',limit]]);
 assert.equal(readback.studio.brief,limit);assert.equal(readback.studio.revision,1);
 assert.deepEqual(sends,['INVALID_text',different.error.code,'OK']);
 assert.equal(await readFile(join(project,'kept.txt'),'utf8'),'Originale');
 assert.deepEqual(errors,[]);assert.deepEqual(egress,[]);
 console.log(JSON.stringify({browser:browser.version(),bytesAccepted:16384,bytesRejected:16385,boundaryNonASCII:true,
  rejectedHint:hint,liveRegion:true,unrelatedRealErrorNotMisclassified:true,rejectedSQLiteWrites:0,draftCaretFocusIntact:true,
  acceptedExactlyOnce:true,projectRetained:true,externalRequests:0,scope:'Linux headless sandbox; no native desktop or provider'}));
}finally{
 await browser?.close();await bridge?.close();
 if(moved)await rename(elsewhere,project);
 await rm(root,{recursive:true,force:true});
}
