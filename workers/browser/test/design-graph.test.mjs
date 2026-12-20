// Actual isolated Chromium; no remote requests, inference or production resources.
import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {inspectPage} from '../dist/inspect.js';

const require=createRequire(import.meta.url);
const browserManifest=JSON.parse(await fs.readFile(path.join(path.dirname(require.resolve('playwright-core/package.json')),'browsers.json'),'utf8'));
const expected=browserManifest.browsers.find(p=>p.name==='chromium-headless-shell').browserVersion;
const viewports=[{width:390,height:844},{width:1440,height:900}];
const privateTerms=['Private-synthetic-371','Second-author-alpha','invented-label-77','custom-secret-family','value-not-for-exports'];
const heading='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">';
const photos=heading+`<title>Photo schedule</title><style>
 body{margin:0;color:#171c20;background:#fff;font:18px system-ui}
 main{padding:10px}
 .cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;max-width:680px;margin:0 auto}
 .cards article{padding:12px;border:1px solid #29535c;min-height:110px}
 .cards article button{padding:5px 16px}
 .chronology .cards{grid-template-columns:1fr}
 .reordered .cards article:nth-child(1){grid-column:2;grid-row:1}
 .reordered .cards article:nth-child(2){grid-column:1;grid-row:1}
 .decorative .action-wrapper{overflow:hidden}
 .ink main{color:#103938;background:#fff4e3}
 .ink .cards article{color:#191b16;background:#d8e6e2;border-color:#873d26}
 .ink .cards button{color:#110f27;background:#e0d1ee}
 .secret{font-family:"custom-secret-family",system-ui}
 .clipped{overflow:hidden;height:26px;margin-top:8px;position:relative}
 .clipped button{position:absolute;top:8px;height:40px}
 .cover{position:relative;width:140px;padding-top:10px}
 .cover button{height:36px;width:128px}
 .cover div{position:absolute;top:8px;left:1px;height:42px;width:131px;background:#ddd;z-index:2}
 .off{margin-top:1100px}
 </style><body><main class="secret"><h1>Photo schedule</h1>
 <div class="cards">
  <article><h2>Private-synthetic-371</h2><button aria-label="Open brief">Open</button></article>
  <article><h2>Second-author-alpha</h2><button aria-label="Open brief">Open</button></article>
 </div>
 <form><label for="first">Slot time</label><input id="first" value="value-not-for-exports">
 <span id="written">invented-label-77</span><input aria-labelledby="written"></form>
 <div class="clipped"><button>Only partly visible</button></div>
 <div class="action-wrapper"><button>Outside the cards</button></div>
 <div class="cover"><button>Behind cover</button><div role="presentation"></div></div>
 <section class="off"><button>Far below</button></section>
 </main></body></html>`;
const library=heading+`<title>Collections</title><style>
 body{margin:0;background:#f8f6ed;font:18px Arial, sans-serif;color:#181d25}
 main{padding:14px}
 .shelf{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;max-width:800px}
 .shelf li{list-style:none;padding:7px;border:1px solid #3c5165}
 .mask{position:relative;overflow:hidden;height:24px}
 .mask button{position:absolute;top:48px;height:30px}
 .round-mask{overflow:hidden;border-radius:20px;height:20px}
 .relative{position:relative;}
 .escape{height:4px;overflow:hidden;}
 .escape button{position:absolute;top:8px;right:4px}
 </style><body><main><h1>Collections</h1>
 <ul class="shelf">${Array.from({length:10},(_,i)=>`<li><a href="#item-${i}">View collection</a></li>`).join('')}</ul>
 <div class="mask"><button>Fully clipped</button></div>
 <div class="round-mask"><button>Rounded clip</button></div>
 <div class="relative"><div class="escape"><button>Escaping clip</button></div></div>
 <form><label>Published <input type="checkbox"></label></form>
 <p style="height:1200px">More collections</p>
 </main></body></html>`;

async function sandboxed(browser,viewport,dpr,url,source,change){
 const ctx=await browser.newContext({viewport,deviceScaleFactor:dpr,serviceWorkers:'block',acceptDownloads:false});
 let blocked=0;
 try{
  await ctx.route('**/*',r=>r.request().url()===url?r.fulfill({status:200,contentType:'text/html',body:source}):(++blocked,r.abort()));
  const p=await ctx.newPage();await p.goto(url);
  if(change)await change(p);
  const graph=await inspectPage(p);
  assert(blocked<=1,'only local fixture is served; an automatic favicon may be blocked');
  assert.equal(graph.metrics.dpr,dpr);assert.deepEqual(graph.metrics.viewport,[viewport.width,viewport.height]);
  assertGraph(graph);
  return graph;
 }finally{await ctx.close();}
}
function assertGraph(g) {
 assert.equal(g.layout.version,2);assert.equal(g.layout.alignmentToleranceCssPx,2);
 assert.equal(g.truncated,false);
 const idx=new Map(g.nodes.map(n=>[n.id,n]));
 assert.equal(idx.size,g.nodes.length);
 const edges=new Set(),parent=new Map();
 for(const e of g.edges){
  assert(idx.has(e.from)&&idx.has(e.to),'edge endpoint missing');
  assert(!edges.has(`${e.from}/${e.to}/${e.type}`),'duplicate edge');edges.add(`${e.from}/${e.to}/${e.type}`);
  if(e.type==='contains'){
    assert(!parent.has(e.to),'containment is tree-shaped');
    parent.set(e.to,e.from);
    assert(idx.get(e.from).domIndex<idx.get(e.to).domIndex,'parent must precede descendant');
  }
 }
 for(const n of g.nodes){
   assert.equal(parent.get(n.id)??null,n.container);
   const p=n.container?idx.get(n.container):null;
   if(p)assert.deepEqual(n.referenceBox,p.box);
   if(n.normalized)assert(n.normalized.every(Number.isFinite));
   assert.match(n.contextKey,/^[a-f0-9]{20}$/u);
   assert.equal(n.ambiguous,n.logicalId===null);
 }
 for(const {from,to,container} of g.layout.relations){
   assert(idx.has(from)&&idx.has(to));
   assert.notEqual(from,to);
   assert.equal(idx.get(from).container,container);assert.equal(idx.get(to).container,container);
 }
 for(const {from,to} of g.layout.labels){assert(idx.has(from)&&idx.has(to));assert.notEqual(from,to);}
 for(const {container,order} of g.layout.spatialOrders){
   assert.equal(new Set(order).size,order.length);
   for(const id of order)assert.equal(idx.get(id)?.container,container);
 }
 const blob=JSON.stringify(g);
 for(const word of privateTerms)assert(!blob.includes(word),`raw name/value/font present: ${word}`);
 assert(!g.nodes.some(n=>'name'in n||'legacy'in n||'context'in n));
}
function v1Structure(g){
 // This tests the legacy-compatible inputs of graph_signature(): semantic roles,
 // edge kinds, and placement of successive contained siblings at the 2px threshold.
 const kept=g.nodes.filter(n=>n.visible!==false&&!['none','presentation','generic','div','span'].includes(n.role));
 const role=new Map(kept.map(n=>[n.id,n]));const sig=[];const children=new Map();
 const declared=new Map(g.edges.filter(e=>e.type==='contains').map(e=>[e.to,e.from]));
 const projected=[];
 let prior=null;
 for(const n of kept){
   sig.push('node:'+n.role);
   let parent=declared.get(n.id);
   while(parent&&!role.has(parent)) parent=declared.get(parent);
   if(parent)projected.push({from:parent,to:n.id,type:'contains'});
   if(prior)projected.push({from:prior,to:n.id,type:'dom-order'});
   prior=n.id;
 }
 for(const e of projected){
  sig.push(`edge:${role.get(e.from).role}:${e.type}:${role.get(e.to).role}`);
  if(e.type==='contains'){const arr=children.get(e.from)??[];arr.push(role.get(e.to));children.set(e.from,arr);}
 }
 for(const set of children.values())for(let i=1;i<set.length;i++){
   const a=set[i-1],b=set[i];const dx=Math.abs(b.box[0]-a.box[0]),dy=Math.abs(b.box[1]-a.box[1]);
   sig.push(`next:${a.role}:${dy<=2&&dx>2?'across':dx<=2&&dy>2?'down':'offset'}:${b.role}`);
 }
 return sig.sort();
}
const expectedKey=(role,text)=>import('node:crypto').then(({createHash})=>createHash('sha256').update(role+'\0'+text).digest('hex').slice(0,20));
async function byLabel(graph,role,text){const key=await expectedKey(role,text);const row=graph.nodes.find(n=>n.semanticKey===key);assert(row,`missing synthetic ${role}`);return row;}
const anchors=(label,found)=>found.filter(n=>n.role===label&&n.logicalId!==null).map(n=>n.logicalId);
test('semantic graph in two independent Chromium fixtures at two viewports', {timeout:80_000},async t=>{
 const browser=await chromium.launch({executablePath:process.env.DESIGN_HARNESS_CHROMIUM||undefined,
  headless:true,chromiumSandbox:true,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
 t.after(async()=>browser.close());
 assert.equal(browser.version(),expected);
 const outlook=[];const folders=[];
 for(const viewport of viewports){
   const dpr=viewport.width<500?2:1;
   const photo=await sandboxed(browser,viewport,dpr,'http://fixture.invalid/schedule',photos);
   const tint=await sandboxed(browser,viewport,dpr,'http://fixture.invalid/schedule',photos,p=>p.evaluate(()=>document.body.classList.add('ink')));
   assert.deepEqual(v1Structure(photo),v1Structure(tint));
   assert.deepEqual(photo.layout.relations,tint.layout.relations);
   assert.notDeepEqual(photo.nodes.map(n=>n.style.color),tint.nodes.map(n=>n.style.color));
   const styledHeading=await byLabel(photo,'heading','Photo schedule');
   assert.equal(styledHeading.style.font,null);
   assert.equal(styledHeading.fontProvenance,'unrecognized_stack_omitted');
   const chronology=await sandboxed(browser,viewport,dpr,'http://fixture.invalid/schedule',photos,p=>p.evaluate(()=>document.body.classList.add('chronology')));
   assert.notDeepEqual(v1Structure(photo),v1Structure(chronology));
   const decorative=await sandboxed(browser,viewport,dpr,'http://fixture.invalid/schedule',photos,p=>p.evaluate(()=>document.body.classList.add('decorative')));
   assert(decorative.nodes.some(n=>n.layoutGroup==='overflow'&&n.role==='generic'));
   assert.deepEqual(v1Structure(photo),v1Structure(decorative),'a CSS-only wrapper is not semantic diversity');
   const rearranged=await sandboxed(browser,viewport,dpr,'http://fixture.invalid/schedule',photos,p=>p.evaluate(()=>document.body.classList.add('reordered')));
   const [first,second]=rearranged.nodes.filter(n=>n.role==='article');
   assert(first.domIndex<second.domIndex);
   const visualOrder=rearranged.layout.spatialOrders.find(o=>o.container===first.container);
   assert(visualOrder.order.indexOf(first.id)>visualOrder.order.indexOf(second.id));

   const key=await expectedKey('button','Open brief');
   const opens=photo.nodes.filter(n=>n.semanticKey===key);
   assert.equal(opens.length,2);
   assert.equal(new Set(opens.map(n=>n.contextKey)).size,2,'named card context should disambiguate both identical control labels');
   assert(opens.every(n=>n.logicalId!==null&&n.normalized.every(Number.isFinite)));
   outlook.push(opens.map(n=>n.logicalId));
   assert.equal(photo.layout.labels.length,2,'both native label and a previously unselected aria-labelledby span');
   const clipped=await byLabel(photo,'button','Only partly visible');
   assert.equal(clipped.clip.status,'partially_clipped');assert.equal(clipped.offscreen,false);
   const below=await byLabel(photo,'button','Far below');assert.equal(below.offscreen,true);assert.equal(below.clip.status,'not_clipped');
   const covered=await byLabel(photo,'button','Behind cover');assert.equal(covered.occlusion.status,'all_hits_covered');
   const articles=photo.nodes.filter(n=>n.role==='article');
   const aligned=photo.layout.relations.find(q=>q.from===articles[0].id&&q.to===articles[1].id);
   assert(aligned?.yAligned.includes('start'));assert.equal(aligned.gap,16);
   assert.equal(aligned.source,'css_rectangles_not_optical_alignment');
   const pair=photo.layout.relations.find(q=>q.from===opens[0].id&&q.to===opens[1].id);
   assert.equal(pair,undefined,'different cards make their action buttons nonsiblings');
   const shelves=await sandboxed(browser,viewport,dpr,'http://fixture.invalid/catalog',library,p=>p.evaluate(()=>scrollBy(0,105)));
   folders.push(shelves);
   assert(shelves.layout.documentScrollCssPx[1]>0);
   const fully=await byLabel(shelves,'button','Fully clipped');assert.equal(fully.clip.status,'fully_clipped');
   const rounded=await byLabel(shelves,'button','Rounded clip');assert.equal(rounded.clip.status,'unknown_complex');
   assert.equal(rounded.occlusion.status,'unknown','complex clipping is not proof of occlusion');
   const escaping=await byLabel(shelves,'button','Escaping clip');assert.equal(escaping.clip.status,'unknown_complex');
   assert.equal(escaping.occlusion.status,'unknown','out-of-ancestor containing block cannot establish clipping');
   const links=shelves.nodes.filter(n=>n.role==='link');
   assert.equal(links.length,10);assert(links.every(n=>n.logicalId===null&&n.ambiguous));
   assert.equal(new Set(links.map(n=>n.contextKey)).size,1,'ordinal alone cannot create a stable identity');
   const repetitions=shelves.layout.repetitions.find(v=>v.role==='listitem');
   assert(repetitions);assert.equal(repetitions.countInScan,10);assert(repetitions.countComplete);
   assert.equal(repetitions.sample.length,8);assert.equal(repetitions.sample[7].ordinal,8);
   assert(shelves.nodes.some(n=>n.viewportBox[1]!==n.box[1]),'document vs scroll-relative coordinates not distinguished');
 }
 assert.deepEqual(outlook[0],outlook[1]);
 assert.deepEqual(anchors('heading',folders[0].nodes),anchors('heading',folders[1].nodes));
 const dense=await browser.newContext({viewport:viewports[0],serviceWorkers:'block'});
 try{
  const page=await dense.newPage();
  await page.setContent('<main><ul>'+Array.from({length:501},()=>'<li><button>Repeated</button></li>').join('')+'</ul></main>');
  const graph=await inspectPage(page);
  assert(graph.truncated&&graph.nodes.length===480&&graph.total>graph.nodes.length);
  assert(!graph.layout.coverage.scanCapped);
  assert(graph.layout.relations.length<=graph.layout.limits.relations);
  const items=graph.layout.repetitions.find(v=>v.role==='listitem');
  assert.equal(items.countInScan,501);assert.equal(items.sample.length,8);
 }finally{await dense.close();}

});
