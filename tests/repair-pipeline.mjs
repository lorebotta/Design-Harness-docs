// Native runtime/desktop RPC + Playwright/Chromium repair integration.
// Only inference replies are scripted, on exclusive literal loopback. Never a real model.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';

const binary = process.env.DESIGN_HARNESS_BIN;
if (!binary || !path.isAbsolute(binary)) throw Error('Set DESIGN_HARNESS_BIN to a reviewed native build');
const selected = process.argv[2]?.match(/^--case=(accepted|visual-veto|regression|preflight|resume)$/)?.[1];
if (process.argv.length > 3 || (process.argv[2] && !selected)) throw Error('Optional --case=accepted|visual-veto|regression|preflight|resume');
const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dh-repair-integration-'));
const model = 'fixture-repair-only';
const env = {...process.env, DESIGN_HARNESS_HOME:path.join(base,'private'),
  PATH:path.dirname(process.execPath)+path.delimiter+process.env.PATH};
const widths = [[320,720],[390,844],[768,1024],[1024,768],[1440,900],[1920,1080]];
const digest = value => createHash('sha256').update(value).digest('hex');
const reasons = repairs => repairs.map(x => x.reason);

const steps = [{action:'click',role:'button',name:'Apri'},{action:'expectText',role:'status',name:'Riepilogo',value:'Carrello aperto'}];
// Read only evidence belonging to this suite's temporary vaults, not a user vault.
async function assertFlowReceipts(expected) {
 const vaults=path.join(env.DESIGN_HARNESS_HOME,'vaults');
 const found=new Map();
 for(const vault of await fs.readdir(vaults)){
  const blobs=path.join(vaults,vault,'blobs');
  for(const name of await fs.readdir(blobs)){
   if(!/^[a-f0-9]{64}$/.test(name))continue;
   const file=path.join(blobs,name),size=(await fs.stat(file)).size;
   if(size<100||size>30_000)continue;
   const data=await fs.readFile(file);
   if(data[0]!==0x7b)continue;
   let r;try{r=JSON.parse(data);}catch{continue;}
   if(typeof r?.flowPassed!=='boolean')continue;
   const key=r.subject.candidate+':'+r.subject.viewport.width;
   if(!expected.has(key))continue;
   assert.equal(digest(data),name,'content-addressed browser receipt mismatch');
   assert.equal(r.flowPassed,expected.get(key),'worker flow does not support '+key);
   assert.equal(r.checks[0].action,'click');
   assert.equal(r.checks[0].ok,r.flowPassed);
   found.set(key,r.flowPassed);
  }
 }
 assert.deepEqual(found,expected,'missing worker flow receipt');
}
async function verifyBothInitialCandidates() {
 const worker = process.env.DESIGN_HARNESS_BROWSER_WORKER
   || fileURLToPath(new URL('../workers/browser/dist/worker.js',import.meta.url));
 const receipts = [];
 for (const layout of [0,1]) {
  const root=path.join(base,'preflight-'+layout),art=path.join(base,'evidence-'+layout);
  await fs.mkdir(root);await fs.mkdir(art);await fs.writeFile(path.join(root,'index.html'),page(layout));
  const probeWidths = widths.filter(([w])=>[320,390,1440].includes(w));
  const requests=[{op:'hello',input:{}},
   ...probeWidths.map(([width,height])=>({op:'exercise',input:{candidate:'candidate-'+layout,
    route:'/',state:'ready',origin_id:'preview1',locale:'it-IT',viewport:{width,height,dpr:1},steps}})),
   {op:'close',input:{}}];
  const wire=requests.map((o,i)=>JSON.stringify({v:1,id:'probe-'+i,run:'initial-'+layout,timeout_ms:30000,...o})).join('\n')+'\n';
  const lines=await new Promise((resolve,reject)=>{
   const child=spawn(process.execPath,[worker,'--root',root,'--artifacts',art],{env,stdio:['pipe','pipe','pipe']});
   let out='',err='';
   child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);
   const timer=setTimeout(()=>{child.kill();reject(Error('Initial browser probes timed out'));},100_000);
   child.once('error',e=>{clearTimeout(timer);reject(e);});
   child.once('close',code=>{clearTimeout(timer);try{
    assert.equal(code,0,err);resolve(out.trim().split('\n').map(l=>JSON.parse(l)));
   }catch(e){reject(e);}});
   child.stdin.end(wire);
  });
  assert.equal(lines.length,requests.length);
  for(const frame of lines)assert.equal(frame.ok,true,JSON.stringify(frame.error||{}));
  const found=lines.slice(1,-1).map(({output})=>({width:output.subject.viewport.width,
   passed:output.flowPassed,browser:output.subject.browser}));
  assert.deepEqual(found.map(r=>[r.width,r.passed]),[[320,false],[390,true],[1440,true]]);
  receipts.push({candidate:layout,exercises:found});
 }
 console.log(JSON.stringify({scenario:'same two starting candidates in shipped worker',receipts}));
}

function page(layout) {
 const flow = '<h1>Ordini</h1><p>Apri il riepilogo del carrello.</p><button class="action" onclick="document.getElementById(\'esito\').hidden=false">Apri</button><p id="esito" role="status" aria-label="Riepilogo" hidden>Carrello aperto</p>';
 // The snapshots differ structurally, both fail the same real action at 320 CSS px only.
 return '<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Ordini fittizi</title><style>body{margin:0;color:#171c20;background:#fff;font:18px/1.5 system-ui}main,nav{max-width:65rem;margin:auto;padding:1rem}button{padding:1rem;font:inherit;color:#171c20;background:#fff}a{color:#19344f}.hero{background:#e8f4fa}/* NARROW_DEFECT */@media(max-width:340px){.action{display:none}}</style></head><body>'+
   (layout ? '<header><nav aria-label="Principale"><a href="#contenuto">Catalogo</a></nav></header><main id="contenuto"><section class="hero">'+flow+'</section></main>' : '<main>'+flow+'</main>')+'</body></html>';
}
function repair(html, scenario, attempt) {
 if (attempt === 2) return {html, reason:'Nessuna variazione di fixture al secondo tentativo'};
 assert.equal(attempt,1,'unexpected third repair after Fast cap/stall');
 const css = scenario === 'regression'
   ? '.action{background:#e2f1e7}@media(min-width:760px) and (max-width:780px){.action{display:none}}'
   : '.action{background:#e2f1e7}';
 const mark = '/* NARROW_DEFECT */@media(max-width:340px){.action{display:none}}';
 assert.ok(html.includes(mark),'repair does not use frozen parent');
 return {html:html.replace(mark,'/* FIXTURE_REPAIR */'+css),reason:'Rende disponibile il pulsante a 320 pixel'};
}

function observation(message) {
 const marker = 'Exact public pair and frozen goal: ';
 const pos = message.content.indexOf(marker);
 assert.ok(pos >= 0,'missing bounded blinded prompt');
 const pack = JSON.parse(message.content.slice(pos+marker.length));
 const {pair,attachments_in_order: names} = pack;
 assert.equal(names.length,4,'two candidates times two views');
 assert.equal(message.images.length,names.length);
 assert.equal(new Set(names).size,names.length);
 const imgs = new Map(names.map((name,i)=>{
  const raw = Buffer.from(message.images[i],'base64');
  assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  return [name,{sha:digest(raw),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20)}];
 }));
 const side = sideName => Object.fromEntries(pair[sideName].map(item=>{
  assert.equal(item.route,'/');
  assert.equal(item.state,'ready');
  assert.equal(item.kind,'screenshot');
  const img = imgs.get(item.alias+'.png');
  assert.deepEqual([img.width,img.height],item.viewport,'evidence bytes match declared viewport');
  return [img.width,{...img,alias:item.alias}];
 }));
 const left=side('left'),right=side('right');
 assert.deepEqual(Object.keys(left),['390','1440']);
 assert.deepEqual(Object.keys(right),Object.keys(left));
 return {pair:pair.pair,left,right};
}
const signature = v => Object.values(v).map(x=>x.sha).join(':');
function assertReverse(first,second) {
 assert.notEqual(first.pair,second.pair,'fresh vote IDs are required');
 assert.equal(signature(first.left),signature(second.right),'first-left image bytes were not swapped exactly');
 assert.equal(signature(first.right),signature(second.left),'first-right image bytes were not swapped exactly');
}
function vote(context, obs) {
 const step = context.reviews.push(obs);
 let choice;
 if (step === 1) choice='left';
 else if (step === 2) {assertReverse(context.reviews[0],obs);choice='right';}
 else if (step === 3 || step === 4) {
  assert.notEqual(obs.pair,context.reviews[0].pair);
  assert.notEqual(obs.pair,context.reviews[1].pair);
  if(step===4)assertReverse(context.reviews[2],obs);
  const oldLeft = signature(context.reviews[0].left);
  const alternate = signature(context.reviews[0].right);
  const sideA = signature(obs.left)===alternate?'left':signature(obs.right)===alternate?'right':null;
  assert.ok(sideA,'the fresh pair must include the same alternate, not another candidate');
  const child = sideA==='left'?'right':'left';
  assert.notEqual(signature(obs[child]),oldLeft,'the evidence did not include the changed child');
  assert.notEqual(signature(obs[child]),alternate,'fresh pair duplicated the alternate');
  choice=context.case==='visual-veto'?sideA:child;
 } else throw Error('Unexpected fifth review');
 const proof=[obs.left[390].alias,obs.right[390].alias];
 return {pair:obs.pair,choice,criterion:'Confronto a 390 px della posizione del comando Apri',
  proof,risk:context.case==='regression'
   ?{summary:'Preferenza visiva, non prova del click.',findings:[],
      comparison:{visual_character:{leans:choice,observation:'Il titolo usa una gerarchia più riconoscibile.'},
        task_affordance:null}}
   :'Fixture: non è un giudizio estetico umano né inferenza reale.',confidence:'medium'};
}
const answer = (res,value) => {
 const data = JSON.stringify(value);
 res.writeHead(200,{'content-type':'application/json','content-length':Buffer.byteLength(data)});
 res.end(data);
};
let context;
const server=http.createServer(async(req,res)=>{
 try {
  let payload='';
  for await (const chunk of req) {
   payload+=chunk;
   assert.ok(payload.length<35*1024*1024,'fixture request exceeds bound');
  }
  if(req.method==='GET' && req.url==='/api/version')return answer(res,{version:'fixture-repair-no-model'});
  const request=JSON.parse(payload);
  assert.equal(request.model,model,'no other local model is allowed by this fixture');
  if(req.method==='POST' && req.url==='/api/show')return answer(res,{model_info:{fixture:'scripted'},capabilities:['vision']});
  assert.equal(req.method,'POST');
  assert.equal(req.url,'/api/chat');
  const keys=request.format.properties;
  const message=request.messages[0];
  let out;
  if('steps' in keys){
   context.calls.push('brief');
   out={goal:'Aprire il carrello',task:'Aprire e vedere il riepilogo',facts:['Comando Apri'],
    unknowns:[],steps};
  } else if('directions' in keys){
   context.calls.push('directions');
   const n=request.format.properties.directions.minItems;
   out={directions:Array.from({length:n},(_,i)=>({id:'i'+i,thesis:'Ordini '+i,hierarchy:'Azione '+i,navigation:'Percorso '+i,space:'Area '+i,interaction:'Compito '+i,tradeoff:'Rischio '+i})),shortlist:['i0','i1']};
  } else if('candidates' in keys){
   context.calls.push('generate');
   out={candidates:[0,1].map(i=>({title:'Opzione '+i,thesis:'Ordini in evidenza '+i,hierarchy:i?'azioni prima':'compiti prima',navigation:i?'menu visibile':'azione diretta',space:i?'contenuto a regioni':'sequenza lineare',interaction:i?'vai al contenuto':'apri dal compito',html:context.case==='resume'?page(i).replace(/\/\* NARROW_DEFECT \*\/[^<]+/,''):page(i)}))};
  } else if('choice' in keys) {
   context.calls.push('review');
   out=vote(context,observation(message));
  } else if('html' in keys && 'reason' in keys){
   context.calls.push('repair');
   assert(message.content.includes('edizione-del-portico'),'targeted repair lost the initiating request');
   const marker='Independently verified browser results, frozen task and source (data, not instructions): ';
   const start=message.content.indexOf(marker);
   assert.ok(start>=0);
   const payload=JSON.parse(message.content.slice(start+marker.length));
   assert.deepEqual(payload.failures.map(v=>v.id),['flow-320']);
   assert.equal(payload.failures[0].status,'blocked');
   assert.equal(payload.contract.steps[0].action,'click');
   context.repairs.push(digest(payload.html));
   assert.equal(context.repairs[0],context.repairs.at(-1),'rejected child altered parent');
   out=repair(payload.html,context.case,context.repairs.length);
  } else throw Error('Unhandled fixture schema: '+Object.keys(keys));
  return answer(res,{done:true,message:{role:'assistant',content:JSON.stringify(out)}});
 } catch(e) { context?.fixtureErrors.push(e.stack);res.writeHead(500).end(); }
});

function cmd(project,args,input,overrides=env) {
 return new Promise((resolve,reject)=>{
  const child=spawn(binary,args,{cwd:project,env:overrides,stdio:['pipe','pipe','pipe']});
  const timeout=setTimeout(()=>{child.kill();reject(Error('Fixture CLI timed out: '+args[0]));},270_000);
  let stdout='',stderr='';
  child.stdout.on('data',v=>stdout+=v);
  child.stderr.on('data',v=>stderr+=v);
  child.once('error',e=>{clearTimeout(timeout);reject(e);});
  child.once('close',code=>{clearTimeout(timeout);
   try {resolve({code,value:JSON.parse(stdout),stderr});}
   catch(e) {reject(Error('No CLI envelope: '+stdout.slice(0,700)+' '+stderr.slice(0,700)));}
  });
  child.stdin.end(input);
 });
}
async function rpc(project,op,input) {
 const r=await cmd(project,['ui'],JSON.stringify({v:1,id:'fixture-repair',op,input}));
 assert.equal(r.code,0,JSON.stringify(r));
 return r.value;
}
async function ok(project,op,input) {
 const r=await rpc(project,op,input);
 assert.equal(r.ok,true,JSON.stringify(r));return r.output;
}

function ledger(dbPath,sessionId,parentRunId) {
 const db=new DatabaseSync(dbPath,{readOnly:true});
 try {
  const run=parentRunId
   ?db.prepare('SELECT id,parent_run,state,phase,spent,cap,deadline,cfg,verdict FROM runs WHERE parent_run=?').get(parentRunId)
   :db.prepare('SELECT id,parent_run,state,phase,spent,cap,deadline,cfg,verdict FROM runs WHERE session_id=? AND parent_run IS NULL').get(sessionId);
  assert.ok(run,'no run in private fixture ledger');
  const ops=db.prepare('SELECT op_key,input_hash,output_hash,output FROM operation WHERE run_id=? ORDER BY op_key').all(run.id);
  for(const op of ops) {
   assert.equal(typeof op.output,'string','a reserved operation did not complete before checkpoint');
   assert.equal(digest(op.output),op.output_hash);
  }
  return {run,ops:ops.map(({op_key,input_hash,output_hash})=>({op_key,input_hash,output_hash}))};
 } finally {db.close();}
}

async function resumeAfterVotes() {
 context={case:'resume',fixtureErrors:[],calls:[],repairs:[],reviews:[]};
 const project=path.join(base,'resume');
 await fs.mkdir(project);
 const {project_id}=await ok(project,'project.create',{name:'resume',path:project});
 const {session_id}=await ok(project,'session.create',{project_id,title:'Ripresa privata post-voto'});
 const dbPath=path.join(env.DESIGN_HARNESS_HOME,'vaults',digest(await fs.realpath(project)),'project.sqlite');
 const mark=path.join(base,'first-final-worker.json'),release=path.join(base,'release-final-worker');
 const realWorker=process.env.DESIGN_HARNESS_BROWSER_WORKER
   || fileURLToPath(new URL('../workers/browser/dist/worker.js',import.meta.url));
 const wrapper=path.join(base,'fixture-checkpoint.mjs');
 // Test-only barrier before the first full capture, never before quick comparison.
 // No production worker is changed: all nonbarrier requests use its real implementation.
 await fs.writeFile(wrapper,`
  import fs from 'node:fs/promises';
  import {existsSync} from 'node:fs';
  import path from 'node:path';
  import {setTimeout as sleep} from 'node:timers/promises';
  const art=process.argv[process.argv.indexOf('--artifacts')+1];
  const mark=${JSON.stringify(mark)}, release=${JSON.stringify(release)};
  if (path.basename(art)==='final-evidence'&&!existsSync(release)) {
   const parent=process.ppid;
   await fs.writeFile(mark,JSON.stringify({art,pid:process.pid,parent}),{flag:'wx'});
   const stop=Date.now()+15000;
   while(!existsSync(release)&&Date.now()<stop&&process.ppid===parent)await sleep(25);
   if(process.ppid!==parent||!existsSync(release))process.exit(0);
  }
  await import(${JSON.stringify(pathToFileURL(realWorker).href)});
 `);
 const testEnv={...env,DESIGN_HARNESS_BROWSER_WORKER:wrapper};
 const args=['create','--pr1','--profile','fast','--provider','ollama','--model',model,'--max-calls','6',
   '--session',session_id,'--offline','--text','Apri il carrello e controlla il suo riepilogo. Conserva edizione-del-portico.','--json'];
 const own=spawn(binary,args,{cwd:project,env:testEnv,stdio:['ignore','pipe','pipe']});
 let priorOutcome=null,priorOutput='',priorError='';
 const stopped=new Promise((resolve,reject)=>{
  own.once('error',reject);own.on('close',(code,signal)=>{priorOutcome={code,signal};resolve(priorOutcome)});
 });
 own.stdout.on('data',v=>priorOutput+=v);own.stderr.on('data',v=>priorError+=v);
 try {
  const end=Date.now()+120000;
  let m;
  while(Date.now()<end) {
   if(priorOutcome)throw Error('Own fixture ended before checkpoint: '+priorOutput+' '+priorError);
   try {m=JSON.parse(await fs.readFile(mark,'utf8'));break;}
   catch(e){if(e.code!=='ENOENT'&&!(e instanceof SyntaxError))throw e;await delay(25);}
  }
  assert.ok(m,'no barrier reached after reviews');
  assert.equal(m.parent,own.pid,'barrier is not owned by this CLI fixture');
  const before=ledger(dbPath,session_id);
  const ownJob=path.join(env.DESIGN_HARNESS_HOME,'ui',project_id,'jobs',before.run.id);
  assert.equal(path.dirname(path.dirname(m.art)),ownJob,'checkpoint run/project scope mismatch');
  assert.equal(path.basename(m.art),'final-evidence');
  assert.equal(before.run.phase,'capture');
  assert.equal(before.run.state,'running');
  assert.equal(before.run.verdict,null);
  assert.equal(before.run.spent,5);
  assert.equal(before.run.cap,6);
  assert.equal(before.ops.length,5);
  assert.equal(before.ops.filter(x=>x.op_key.startsWith('review-')).length,2);
  assert.deepEqual(context.calls,['brief','directions','generate','review','review']);
  assertReverse(context.reviews[0],context.reviews[1]);
  await assert.rejects(fs.access(path.join(ownJob,'report.json')), {code:'ENOENT'});
  assert.equal(own.kill('SIGKILL'),true,'could not stop owned test process');
  assert.deepEqual(await stopped,{code:null,signal:'SIGKILL'});
  await fs.writeFile(release,'continue only the linked restart');
  const restarted=await cmd(project,['resume','--run',before.run.id,'--json'],undefined,testEnv);
  assert.equal(restarted.code,0,JSON.stringify(restarted));
  assert.equal(restarted.value.verdict,'PASS');
  assert.notEqual(restarted.value.run_id,before.run.id);
  const after=ledger(dbPath,session_id,before.run.id);
  assert.equal(after.run.id,restarted.value.run_id);
  assert.equal(after.run.parent_run,before.run.id);
  assert.equal(after.run.state,'completed');
  assert.equal(after.run.deadline,before.run.deadline);
  assert.equal(after.run.cap,before.run.cap);
  assert.equal(after.run.spent,5);
  assert.equal(after.run.cfg,before.run.cfg);
  assert.deepEqual(after.ops,before.ops,'logical operation receipts changed on resume');
  assert.deepEqual(context.calls,['brief','directions','generate','review','review'],'fixture got a duplicate request after crash');
  assert.deepEqual(context.fixtureErrors,[]);
  const report=await cmd(project,['report','--run',after.run.id,'--json']);
  assert.equal(report.code,0);
  assert.equal(report.value.verdict,'PASS');
  assert.deepEqual(report.value.covered_views,widths);
  assert.equal(report.value.comparison.reason,'independent_reverse_agreement');
  await assert.rejects(fs.access(path.join(project,'index.html')), {code:'ENOENT'});
  const w=await ok(project,'workspace.get',{project_id,session_id});
  assert.equal(w.run.id,after.run.id);
  assert.equal(w.run.can_apply,true);
  console.log(JSON.stringify({scenario:'resume after two completed votes and before final browser',verdict:after.run.verdict,
   interruptedVia:priorOutcome.signal,callsBefore:before.run.spent,callsAfter:after.run.spent,
   reviewReceipts:before.ops.filter(x=>x.op_key.startsWith('review-')).length,
   sameBudgetAndDeadline:true,sameOperationReceipts:true,additionalModelRequests:0,viewports:report.value.covered_views.length}));
 } finally {
  if(!priorOutcome){own.kill('SIGKILL');await stopped.catch(()=>{});}
 }
}

let listener=false;
try {
 if (!selected || selected==='preflight') await verifyBothInitialCandidates();
 if (selected!=='preflight') {
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(11434,'127.0.0.1',()=>{listener=true;resolve()});});
 if (selected==='resume') await resumeAfterVotes();
 for (const scenario of (selected?(selected==='resume'?[]:[selected]):['accepted','visual-veto','regression'])) {
  const project=path.join(base,scenario);
  await fs.mkdir(project);
  context={case:scenario,fixtureErrors:[],calls:[],repairs:[],reviews:[]};
  const {project_id}=await ok(project,'project.create',{name:scenario,path:project});
  const {session_id}=await ok(project,'session.create',{project_id,title:'Riparazione fixture'});
  const r=await cmd(project,['create','--pr1','--profile','fast','--provider','ollama','--model',model,
    '--session',session_id,'--offline','--text','Apri il carrello e controlla il suo riepilogo. Conserva edizione-del-portico.','--json']);
  assert.deepEqual(context.fixtureErrors,[],'scripted inference assertion failed');
  const report=r.value.report;
  const run={project_id,session_id,run_id:r.value.run_id};
  const begin=['brief','directions','generate','review','review','repair'];
  assert.equal(r.code,scenario==='accepted'?0:1,JSON.stringify(r).slice(0,4900));
  assert.equal(report.verdict,scenario==='accepted'?'PASS':'FAIL');
  assert.deepEqual(report.covered_views,widths);
  assert.equal(report.applied,false);
  assert.equal(report.revisions.length,scenario==='accepted'?1:2);
  assert.equal(report.revisions[0].accepted,scenario==='accepted');
  assert.equal(report.revisions[0].reason,scenario==='accepted'
    ?'improved_same_full_checks_and_new_independent_reverse_review':
      scenario==='visual-veto'?'child_not_independently_preferred':'no_verified_improvement_or_regressed_passing_check');
  assert.notEqual(report.revisions[0].parent,report.revisions[0].revision);
  const {parent,revision}=report.revisions[0];
  await assertFlowReceipts(new Map([[parent+':320',false],[parent+':768',true],
   [revision+':320',true],[revision+':768',scenario!=='regression']]));
  assert.equal(report.comparison.winner,report.candidate);
  assert.equal(report.comparison.reason,'independent_reverse_agreement');
  await assert.rejects(fs.access(path.join(project,'index.html')), {code:'ENOENT'});
  const w=await ok(project,'workspace.get',{project_id,session_id});
  assert.equal(w.run.id,run.run_id);
  assert.equal(w.run.can_apply,scenario==='accepted');
  const status=await cmd(project,['status','--run',run.run_id,'--json']);
  assert.equal(status.code,0);
  assert.equal(status.value.calls,context.calls.length);
  if(scenario==='accepted'){
   assert.deepEqual(context.calls,[...begin,'review','review']);
   assert.equal(report.revisions[0].revision,report.candidate);
   assert.deepEqual(report.decision.blocking,[]);
   assert.equal(w.preview_id,report.candidate);
   const changed=await ok(project,'version.apply',run);
   assert.deepEqual(changed.changed,['index.html']);
   const html=await fs.readFile(path.join(project,'index.html'),'utf8');
   assert.match(html,/FIXTURE_REPAIR/);
   assert.doesNotMatch(html,/NARROW_DEFECT/);
   const reversed=await ok(project,'version.undo',{...run,journal_id:changed.journal_id});
   assert.deepEqual(reversed.changed,['index.html']);
   await assert.rejects(fs.access(path.join(project,'index.html')), {code:'ENOENT'});
  }else{
   assert.deepEqual(context.calls,scenario==='visual-veto'?[...begin,'review','review','repair']:[...begin,'repair']);
   assert.equal(report.revisions[0].parent,report.candidate,'discarded child replaced the prior nominee');
   assert.equal(report.revisions[1].reason,'identical_or_empty_repair');
   assert.deepEqual(report.decision.blocking,['flow-320'],'final receipt belongs to restored parent');
   if(scenario==='regression'){
     const comparisons=report.design_findings.visual_comparisons;
     assert.equal(comparisons.length,2,'two reversed qualitative readings were retained');
     for(const c of comparisons)assert.equal(c[c.readings.visual_character.leans].candidate_id,report.candidate,
       'this rejected candidate was aesthetically favored on the two aligned image pairs');
     assert.equal(w.run.can_apply,false,'qualitative support cannot override a blocked action on a real viewport');
   }
   assert.equal(w.preview_id,report.candidate);
   assert.equal((await rpc(project,'version.apply',run)).ok,false);
   await assert.rejects(fs.access(path.join(project,'index.html')), {code:'ENOENT'});
  }
  console.log(JSON.stringify({scenario,verdict:report.verdict,model:'scripted loopback, not inference',
   providerCalls:context.calls,comparisons:context.reviews.map(v=>v.pair),
   revisions:reasons(report.revisions),viewports:report.covered_views.length}));
 }
 }
} finally {
 if(listener)await new Promise(resolve=>server.close(resolve));
 await fs.rm(base,{recursive:true,force:true});
}
