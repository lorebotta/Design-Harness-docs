// Only our generated first-party protocol fixture process is executed. No real CLI,
// model, account, network listener, Work/Codex or Ollama port use.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const binary=process.env.DESIGN_HARNESS_BIN;
if(process.platform!=='linux'||!binary||!path.isAbsolute(binary)||!process.env.DESIGN_HARNESS_CHROMIUM)throw Error('Use the native Linux CLI and the exact installed Chromium.');
assert.match(process.execPath,/^\S+$/,'Fixture interpreter path cannot contain whitespace');
const root=await fs.mkdtemp(path.join(os.tmpdir(),'dh-cooperative-'));
const sha=data=>createHash('sha256').update(data).digest('hex');
const original=Buffer.from('Original local data; not a visual source.\n');
const steps=[{action:'click',role:'button',name:'Apri'},{action:'expectText',role:'status',name:'Riepilogo',value:'Carrello aperto'}];
const page=i=>{
 const main='<h1>Ordini</h1><p>Apri il riepilogo del carrello.</p><button onclick="document.getElementById(\'esito\').hidden=false">Apri</button><p id="esito" role="status" aria-label="Riepilogo" hidden>Carrello aperto</p>';
 return '<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Ordini</title><style>body{margin:0;color:#171c20;background:#fff;font:18px/1.5 system-ui}main,nav{max-width:65rem;margin:auto;padding:1rem}button{padding:1rem;font:inherit}a{color:#19344f}.hero{background:#e8f4fa}</style></head><body>'+
 (i?'<header><nav aria-label="Principale"><a href="#contenuto">Catalogo</a></nav></header><main id="contenuto"><section class="hero">'+main+'</section></main>':'<main>'+main+'</main>')+'</body></html>';
};
const pages=[page(0),page(1)];
const args=['create','--pr1','--profile','fast','--provider','claude','--allow-remote','--offline','--max-calls','7','--max-minutes','4','--text','Apri il carrello e controlla il suo riepilogo','--json'];
const children=new Set();
function cmd(env,project,a){
 const child=spawn(binary,a,{cwd:project,env,stdio:['ignore','pipe','pipe']});
 children.add(child);let stdout='',stderr='';
 child.stdout.on('data',d=>stdout+=d);
 child.stderr.on('data',d=>stderr+=d);
 return new Promise((ok,no)=>{
   child.once('error',no);
   child.once('close',(code,signal)=>{children.delete(child);try{ok({code,signal,v:JSON.parse(stdout),stderr})}catch(e){no(new Error(`CLI output missing (${a[0]}): ${stdout.slice(0,800)} | ${stderr.slice(0,800)} | ${e.message}`))}});
 });
}
async function bench(name,stopOn){
 const base=path.join(root,name),project=path.join(base,'source'),home=path.join(base,'state'),profile=path.join(base,'no-account'),exec=path.join(base,'bin');
 await Promise.all([project,home,profile,exec].map(p=>fs.mkdir(p,{recursive:true})));
 await fs.writeFile(path.join(project,'notes.txt'),original);
 const log=path.join(base,'calls.jsonl'),gate=path.join(base,'fixture-release');
 const f=path.join(exec,'claude');
 const source='#!'+process.execPath+'\n'+`
 const assert=require('node:assert/strict'), fs=require('node:fs'), wait=ms=>new Promise(r=>setTimeout(r,ms));
 const args=process.argv.slice(2);
 if(args[0]==='auth'){assert.deepEqual(args,['auth','status']);console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai'}));process.exit(0);}
 const log=${JSON.stringify(log)},gate=${JSON.stringify(gate)},stop=${JSON.stringify(stopOn)},steps=${JSON.stringify(steps)},pages=${JSON.stringify(pages)};
 // fs.readFileSync(0) reads only the coordinator's pipe, no network/credential/config operation.
 async function main(){
 assert.equal(args[0],'-p');
 assert(args.includes('--no-session-persistence'));
 const schema=JSON.parse(args[args.indexOf('--json-schema')+1]);
 let prompt=fs.readFileSync(0,'utf8'),val,kind;
 const props=schema.properties;
 if(props.steps){kind='brief';val={goal:'Aprire il carrello',task:'Aprire il riepilogo',facts:['Il pulsante si chiama Apri'],unknowns:[],steps};}
 else if(props.directions){kind='concepts';val={directions:[0,1].map(i=>({id:'i'+i,thesis:'Ordini '+i,hierarchy:'Azione '+i,navigation:'Percorso '+i,space:'Area '+i,interaction:'Compito '+i,tradeoff:'Rischio '+i})),shortlist:['i0','i1']};}
 else if(props.candidates){kind='generate';val={candidates:pages.map((html,i)=>({title:'Opzione '+i,thesis:'Ordini '+i,hierarchy:i?'azioni prima':'compiti prima',navigation:i?'menu visibile':'azione diretta',space:i?'contenuto a regioni':'sequenza lineare',interaction:i?'vai al contenuto':'apri dal compito',html}))};}
 else if(props.choice){
   kind='review';const blocks=JSON.parse(prompt).message.content;
   assert.equal(blocks.filter(x=>x.type==='image').length,4);
   prompt=blocks.find(x=>x.type==='text').text;
   const sentinel='Exact public pair and frozen goal: ';
   const {pair}=JSON.parse(prompt.slice(prompt.indexOf(sentinel)+sentinel.length));
   const previous=fs.readFileSync(log,'utf8').trim().split('\\n').map(s=>JSON.parse(s)).filter(m=>m.kind==='review');
   if(previous.length)assert.notEqual(previous[0].pair,pair.pair);
   val={pair:pair.pair,choice:previous.length?'right':'left',criterion:'Azione del carrello visibile a 390 px.',proof:[pair.left.find(x=>x.viewport[0]===390).alias,pair.right.find(x=>x.viewport[0]===390).alias],risk:'Prova di processo, non di gusto.',confidence:'medium'};
   if(previous.length)kind='second_review';
 }
 else throw Error('Unexpected schema');
 fs.appendFileSync(log,JSON.stringify({kind,pid:process.pid,pair:val.pair})+'\\n');
 if(kind===stop) for(let n=0;!fs.existsSync(gate);n++){if(n>800)throw Error('fixture gate timeout');await wait(25);}
 console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,structured_output:val,usage:{input_tokens:17,output_tokens:9}}));
 }
 main().catch(e=>{console.error(e.message);process.exitCode=2;});
 `;
 await fs.writeFile(f,source,{mode:0o700});
 const env={...process.env,PATH:[exec,path.dirname(process.execPath),process.env.PATH].join(path.delimiter),
   DESIGN_HARNESS_HOME:home,HOME:profile};
 const db=path.join(home,'vaults',sha(await fs.realpath(project)),'project.sqlite');
 const run=cmd(env,project,args);
 const call=(cmdName,id)=>cmd(env,project,[cmdName,'--run',id,'--json']);
 const parseLog=async()=>{try{return (await fs.readFile(log,'utf8')).trim().split('\n').filter(Boolean).map(s=>JSON.parse(s));}catch(e){if(e.code==='ENOENT')return [];throw e;}};
 const ledger=()=>{
  const con=new DatabaseSync(db,{readOnly:true});try{
   const r=con.prepare('SELECT id,state,phase,spent,cap,deadline,parent_run FROM runs ORDER BY rowid DESC LIMIT 1').get();
   const ops=con.prepare('SELECT op_key,input_hash,output_hash,output FROM operation WHERE run_id=? ORDER BY op_key').all(r.id);
   const evidence=con.prepare('SELECT id,digest FROM artifacts WHERE run_id=? ORDER BY id').all(r.id);
   const journals=con.prepare('SELECT id,state FROM apply_journals WHERE run_id=?').all(r.id);
   return {r,ops,evidence,journals};
  }finally{con.close()}
 };
 async function awaited(){
  for(let i=0;i<1800;i++){const calls=await parseLog();if(calls.some(x=>x.kind===stopOn))return calls;await delay(25);}
  throw Error('fixture did not reach '+stopOn);
 }
 return {project,home,gate,db,run,call,parseLog,ledger,awaited};
}
try{
 const paused=await bench('pause','second_review');
 await paused.awaited();
 const first=paused.ledger(),id=first.r.id;
 const request=await paused.call('pause',id);
 assert.equal(request.code,0,JSON.stringify(request));
 assert.equal(request.v.pending,true); assert.equal(request.v.state,'running');
 await fs.writeFile(paused.gate,'let the completed vote return');
 const stopped=await paused.run;
 assert.equal(stopped.code,3,JSON.stringify(stopped));
 assert.equal(stopped.v.state,'paused',JSON.stringify(stopped));
 assert.equal(stopped.v.report.checkpoint,'after_critique');
 const at=paused.ledger();
 assert.equal(at.r.phase,'critique');assert.equal(at.r.id,id);assert.equal(at.r.spent,5);
 assert.equal(at.ops.filter(x=>x.op_key.startsWith('review-')).length,2);
 assert(at.ops.every(x=>x.output_hash===sha(x.output)));
 const checkpoint=at.evidence.find(x=>x.id==='critique-checkpoint');
 assert.equal(checkpoint.digest,stopped.v.report.checkpoint_sha256);
 const checkpointPath=path.join(path.dirname(paused.db),'blobs',checkpoint.digest);
 const cpBytes=await fs.readFile(checkpointPath);assert.equal(sha(cpBytes),checkpoint.digest);
 assert.deepEqual(at.journals,[]);
 const external=path.join(paused.project,'index.html');
 await fs.writeFile(external,'user edit outside Design Harness');
 const refused=await paused.call('resume',id);
 assert.equal(refused.code,3,JSON.stringify(refused));assert.equal(refused.v.reason,'INPUT_CHANGED');
 assert.equal(paused.ledger().r.state,'paused');assert.deepEqual(paused.ledger().ops,at.ops);
 assert.equal(await fs.readFile(external,'utf8'),'user edit outside Design Harness');
 await fs.rm(external);
 const resume=await paused.call('resume',id);
 assert.equal(resume.code,0,JSON.stringify(resume));
 assert.equal(resume.v.resumed,'same_run_checkpoint');assert.equal(resume.v.run_id,id);
 const after=paused.ledger();
 assert.equal(after.r.state,'completed');assert.equal(after.r.id,id);assert.equal(after.r.parent_run,null);
 assert.equal(after.r.spent,at.r.spent);assert.equal(after.r.cap,at.r.cap);assert.equal(after.r.deadline,at.r.deadline);
 assert.deepEqual(after.ops,at.ops);assert.deepEqual(after.journals,[]);
 assert.deepEqual((await paused.parseLog()).map(x=>x.kind),['brief','concepts','generate','review','second_review']);
 assert.equal(after.evidence.filter(x=>x.id.includes('-shot-')).length,at.evidence.filter(x=>x.id.includes('-shot-')).length);
 const report=await paused.call('report',id);
 assert.equal(report.v.snapshot,stopped.v.report.snapshot);assert.equal(report.v.verdict,'PASS');assert.equal(report.v.covered_views.length,6);
 assert.deepEqual(await fs.readFile(path.join(paused.project,'notes.txt')),original);
 await assert.rejects(fs.access(external),{code:'ENOENT'});
 console.log(JSON.stringify({case:'pause after real Chromium critique',sameRun:true,providerCalls:after.r.spent,additionalProviderCalls:0,preservedOutputHashes:after.ops.length,deadlineUnchanged:true,views:report.v.covered_views.length,state:'completed',checkpoint:checkpoint.digest,externalEditPreserved:true,journals:0}));
 const cancellable=await bench('cancel','brief');
 const calls=await cancellable.awaited();
 const b=cancellable.ledger(),rid=b.r.id;
 assert.equal(b.r.spent,1);assert.equal(b.ops[0].output_hash,null);
 const cancel=await cancellable.call('cancel',rid);
 assert.equal(cancel.code,130,JSON.stringify(cancel));assert.equal(cancel.v.state,'cancelled');assert.equal(cancel.v.journal_modified,false);
 const ended=await cancellable.run;
 assert.equal(ended.code,130,JSON.stringify(ended));assert.equal(ended.v.state,'cancelled');
 assert.throws(()=>process.kill(calls[0].pid,0),{code:'ESRCH'},'owned provider child should have exited');
 const cancelled=cancellable.ledger();
 assert.equal(cancelled.r.state,'cancelled');assert.deepEqual(cancelled.ops,b.ops);assert.deepEqual(cancelled.journals,[]);
 assert.equal((await cancellable.call('resume',rid)).code,130);assert.equal((await cancellable.call('cancel',rid)).code,130);
 const report2=await cancellable.call('report',rid);assert.equal(report2.v.exit_code,130);
 assert.deepEqual(await fs.readFile(path.join(cancellable.project,'notes.txt')),original);
 await assert.rejects(fs.access(path.join(cancellable.project,'index.html')),{code:'ENOENT'});
 assert.equal((await cancellable.parseLog()).length,1);
 console.log(JSON.stringify({case:'cooperative CLI cancellation during reserved provider call',exit:130,processExited:true,unknownCallRetainedWithoutRetry:true,projectIntact:true,journals:0}));
}finally{
 for(const child of children){child.kill('SIGTERM');}
 if(!process.env.DESIGN_HARNESS_KEEP_TESTS)await fs.rm(root,{recursive:true,force:true});
 else console.log('Private test evidence: '+root);
}
