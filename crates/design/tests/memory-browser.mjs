// Real browser computed DOM -> Rust memory. No remote navigation, download or filesystem writes.
// Requires the built browser worker, sandbox-capable Chromium, and example export_memory.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {inspectPage} from '../../../workers/browser/dist/inspect.js';
const require=createRequire(new URL('../../../workers/browser/package.json',import.meta.url));
const {chromium}=require('playwright');
const renderer=process.argv[2];if(!renderer)throw Error('Provide the compiled export_memory example');
const hash=b=>createHash('sha256').update(b).digest('hex');
const html='<!doctype html><html lang="it"><title>Agenda</title><style>body{margin:0}main{padding:10px 24px;color:rgb(24,56,120);font:500 18px/30px system-ui}h1{font-size:28px}@media (min-width:800px){h1{font-size:46px}}strong{display:none;color:rgb(1,2,3)}</style><main><h1>Oggi</h1><p>Appuntamento alle 09:00.</p><strong>NON ESPORTARE</strong></main>';
const snap=hash(html);
const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.DESIGN_HARNESS_CHROMIUM||undefined,timeout:15000});
const captures=[];
try{
 for(const [w,h] of [[390,844],[1440,900]]){
  const ctx=await browser.newContext({viewport:{width:w,height:h},reducedMotion:'reduce',locale:'it-IT',serviceWorkers:'block',acceptDownloads:false});
  try{
   await ctx.route('**/*',r=>r.request().url()==='https://design-memory.invalid/'?r.fulfill({contentType:'text/html; charset=UTF-8',body:html}):r.abort());
   const page=await ctx.newPage();await page.goto('https://design-memory.invalid/');
   assert.equal(await page.getByRole('heading',{name:'Oggi'}).isVisible(),true);
   const graph=await inspectPage(page);
   assert.deepEqual(graph.metrics.viewport,[w,h]);
   const png=await page.screenshot({fullPage:true});
   captures.push({route:'/',state:'ready',graph,screenshot_sha256:hash(png),snapshot:snap});
  }finally{await ctx.close();}
 }
}finally{await browser.close();}
const input={run_id:'memory-smoke-1',candidate_id:'design-a',snapshot:snap,selected_by:'system',selection_reason:'Fixture-specific measured check',contract:{goal:'Trovare la prossima voce'},direction:{title:'Agenda',thesis:'Prossima azione subito visibile'},captures};
const r=spawnSync(resolve(renderer),[],{input:JSON.stringify(input),encoding:'utf8',timeout:10000});
assert.equal(r.status,0,r.stderr);
const bundle=JSON.parse(r.stdout);
const observed=bundle.tokens.harnessObserved;
assert.equal(bundle.provenance.approved_by_user,false);
assert.equal(bundle.provenance.evaluation.status,'not_supplied');
assert.equal(bundle.provenance.captures.length,2);
assert.notEqual(bundle.provenance.captures[0].screenshot_sha256,bundle.provenance.captures[1].screenshot_sha256);
assert.equal(bundle.provenance.captures[0].visible_styled_nodes_considered,2);
const sizes=Object.values(observed['font-size']).map(t=>t.$value.value).sort((a,b)=>a-b);
assert.deepEqual(sizes,[18,28,46]);
const padding=Object.values(observed['padding-left']).map(t=>t.$value.value).sort((a,b)=>a-b);
assert.deepEqual(padding,[0,24]);
assert.equal(Object.keys(observed.color).length,1);
assert.ok(!r.stdout.includes('NON ESPORTARE'));
console.log(JSON.stringify({ok:true,input:'worker computed DOM + real screenshot digests',viewports:bundle.provenance.captures.map(x=>x.viewport),sizes_px:sizes,left_padding_px:padding,observed_families:Object.keys(observed).filter(k=>!k.startsWith('$')).length,source_approval:false,comparison:'not supplied'},null,2));
