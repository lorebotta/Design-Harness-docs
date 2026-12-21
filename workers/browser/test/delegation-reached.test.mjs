import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const sha=value=>createHash('sha256').update(value).digest('hex');
const openingOnly=process.env.DELEGATION_REACHED_EXPECT==='opening-only';
const worker=process.env.DELEGATION_REACHED_WORKER??fileURLToPath(new URL('../dist/worker.js',import.meta.url));
const fixture=await readFile(new URL('./fixtures/reached-panel.html',import.meta.url),'utf8');

test('only the audit on the reached page sees the unnamed panel control',async t=>{
 const root=await mkdtemp(join(tmpdir(),'dh-delegation-reached-'));
 const site=join(root,'site'),artifacts=join(root,'evidence');
 await mkdir(site);await mkdir(artifacts);
 assert.equal(fixture.split('<button type="button"></button>').length,2);
 await writeFile(join(site,'index.html'),fixture);
 await writeFile(join(site,'label.html'),fixture.replace('<button type="button"></button>','<button type="button">Stampa la scheda</button>'));
 const child=spawn(process.execPath,[worker,'--root',site,'--artifacts',artifacts],
  {stdio:['pipe','pipe','pipe'],env:Object.fromEntries(['PATH','HOME','TMPDIR','DESIGN_HARNESS_CHROMIUM'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))});
 const closed=once(child,'exit');
 let sr='',seq=0;
 child.stderr.on('data',v=>{sr+=v;});
 t.after(async()=>{child.stdin.end();await closed;await rm(root,{recursive:true,force:true});});
 const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
 async function run(op,input={}){
  const id='s'+(++seq);
  child.stdin.write(JSON.stringify({v:1,id,run:'reached-private',op,timeout_ms:30000,input})+'\n');
  const wire=await lines.next();
  assert.ok(!wire.done,sr);
  const rec=JSON.parse(wire.value);
  assert.equal(rec.id,id);
  if(rec.ok)assert.equal(rec.output?.network?.blocked??0,0);
  return rec;
 }
 const result=async(...args)=>{const r=await run(...args);assert.equal(r.ok,true,JSON.stringify(r));return r.output;};
 await result('hello');
 for(const width of [390,1440]){
  for(const [route,bad] of [['/',true],['/label.html',false]]){
   const input={candidate:bad?'unnamed':'named',route,origin_id:'preview1',state:'ready',viewport:{width,height:width===390?844:900,dpr:1},locale:'it-IT'};
   const steps=[{action:'click',role:'link',name:'Apri la scheda'},
    {action:'expectURL',value:route+'#scheda'},{action:'expectVisible',role:'heading',name:'Scheda tecnica'}];
   const opening=await result('audit',input);
   assert.equal(opening.ready,true);
   assert.equal(opening.subject.finalRouteSha256,sha(route));
   assert.deepEqual(opening.audit.incomplete,[]);
   assert.ok(!opening.audit.violations.some(x=>x.rule==='button-name'));
   if(openingOnly){
    const exercised=await result('exercise',{...input,steps});
    assert.equal(exercised.flowPassed,true);
    assert.equal(exercised.reachedAudit,undefined);
    // Diagnostic only: this base lacks an audit in the same post-action context.
    // The :target state here identifies the hidden control independently.
    const manual=await result('audit',{...input,route:route+'#scheda'});
    assert.equal(manual.audit.violations.some(x=>x.rule==='button-name'),bad);
    assert.equal((await run('exercise',{...input,steps,audit_reached:true})).error.code,'INVALID_REQUEST');
    continue;
   }
   const reached=await result('exercise',{...input,steps,audit_reached:true});
   assert.equal(reached.flowPassed,true);assert.equal(reached.ready,true);
   assert.equal(reached.subject.finalRouteSha256,sha(route+'#scheda'));
   assert.equal(reached.reachedAudit.finalRouteSha256,reached.subject.finalRouteSha256);
   assert.equal(reached.reachedAudit.stepIndex,2);
   assert.equal(reached.checks.at(-1).action,'expectVisible');
   assert.equal(reached.checks.at(-1).ok,true);
   assert.deepEqual(reached.reachedAudit.report.incomplete,[]);
   const found=reached.reachedAudit.report.violations.filter(x=>x.rule==='button-name');
   if(bad){
    assert.equal(found.length,1);assert.equal(found[0].count,1);
    assert.ok(['serious','critical'].includes(found[0].impact));
   }else assert.deepEqual(found,[]);
   const file=reached.evidence.audit_reached;
   const bytes=await readFile(join(artifacts,file));
   assert.equal(file,sha(bytes)+'.json');
   assert.deepEqual(JSON.parse(bytes),reached.reachedAudit);
  }
 }
 if(!openingOnly){
  const common={candidate:'negative',route:'/',origin_id:'preview1',state:'ready',viewport:{width:390,height:844,dpr:1},locale:'it-IT'};
  const dom={action:'expectVisible',role:'heading',name:'Scheda tecnica'};
  const click={action:'click',role:'link',name:'Apri la scheda'};
  const wrong=await result('exercise',{...common,steps:[{...click,name:'Link assente'},dom],audit_reached:true});
  assert.equal(wrong.flowPassed,false);assert.equal(wrong.reachedAudit,undefined);assert.equal(wrong.evidence.audit_reached,undefined);
  assert.equal((await run('audit',{...common,audit_reached:true})).error.code,'INVALID_REQUEST');
  assert.equal((await run('exercise',{...common,steps:[click,{action:'expectURL',value:'/#scheda'}],audit_reached:true})).error.code,'INVALID_REQUEST');
  assert.equal((await run('exercise',{...common,steps:[click,dom],audit_reached:'true'})).error.code,'INVALID_REQUEST');
  const normal=await result('exercise',{...common,steps:[click,dom]});
  assert.equal(normal.flowPassed,true);assert.equal(normal.reachedAudit,undefined);
 }
 await result('close');
});
