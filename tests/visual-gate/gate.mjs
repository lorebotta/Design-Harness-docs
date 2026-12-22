#!/usr/bin/env node
// Offline verifier/blinding tool. It never invokes a browser, a model or a network service.
import assert from 'node:assert/strict';
import {createHash,randomInt} from 'node:crypto';
import {readFile,lstat,realpath,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {SCHEMA,validPixelPlan,provision,pairEvidence} from './pixel-proof.mjs';

const repo=path.resolve(fileURLToPath(new URL('../..',import.meta.url)));
const folder=path.join(repo,'tests','visual-gate');
const hash=b=>createHash('sha256').update(b).digest('hex');
const digest=k=>typeof k==='string'&&/^[a-f0-9]{64}$/.test(k);
const nonempty=v=>typeof v==='string'&&v.trim().length>0;
const canonical=v=>v===null||typeof v!=='object'?JSON.stringify(v)
 :Array.isArray(v)?'['+v.map(canonical).join(',')+']'
 :'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
const objHash=v=>hash(canonical(v));
const bytes=async p=>{const s=await lstat(p);assert.ok(s.isFile()&&s.size<=12*1024*1024,'Not a regular bounded file: '+p);return readFile(p);};
const load=async p=>JSON.parse(await bytes(p));
const write=(p,v)=>writeFile(p,JSON.stringify(v,null,2)+'\n',{flag:'wx',mode:0o600});
const save=(p,v)=>writeFile(p,v,{flag:'wx',mode:0o600});
const key=(...v)=>v.join('/');
const sides=['A','B'];
const files=['tests/visual-gate/cases.json','tests/visual-gate/protocol.json','docs/visual-quality-gate.md'];
const fingerprints={};
const sums=(await bytes(path.join(folder,'SHA256SUMS'))).toString().trim().split('\n');
for(const [i,p] of files.entries()){
 const m=sums[i]?.match(/^([a-f0-9]{64})  (\S+)$/);
 assert.equal(m?.[2],p);assert.equal(hash(await bytes(path.join(repo,p))),m[1],'Preregistration changed: '+p);
 fingerprints[p]=m[1];
}
assert.equal(sums.length,files.length);
const lanePath=path.join(folder,'mediated-lane.md');
const laneHash=(await bytes(path.join(folder,'MEDIATED.SHA256'))).toString().trim().split(/\s+/)[0];
assert.ok(digest(laneHash));assert.equal(hash(await bytes(lanePath)),laneHash);
fingerprints['tests/visual-gate/mediated-lane.md']=laneHash;
const {cases}=await load(path.join(folder,'cases.json'));
const protocol=await load(path.join(folder,'protocol.json'));
const briefId=c=>objHash({brief:c.brief,data:c.data});
const vpId=v=>`${v.width}x${v.height}`;
const cells=c=>protocol.viewports.flatMap(v=>c.states.map(s=>({id:key(vpId(v),s.id),v,s})));
const rowId=(c,o,v)=>key(c.id,o.id,vpId(v));
const allShots=cases.flatMap(c=>protocol.arms.flatMap(arm=>cells(c).map(x=>key(c.id,arm,x.id))));
const allChecks=cases.flatMap(c=>protocol.arms.flatMap(arm=>c.oracle.flatMap(o=>protocol.viewports.map(v=>key(arm,rowId(c,o,v))))));
assert.equal(new Set(cases.map(c=>c.id)).size,3);
assert.ok(cases.every(c=>c.states.length===4&&c.oracle.length===3&&new Set(c.states.map(s=>s.id)).size===4));
assert.equal(allShots.length,protocol.image_count);assert.equal(allChecks.length,54);

function manifest(raw) {
 assert.ok(['native-parity','mediated-dot-exploratory'].includes(raw.lane),'Choose and freeze one lane before outputs');
 const {subject,environment,roles}=raw;
 assert.ok(subject&&['id','version','quantization','runtime','reasoning','authority_note'].every(k=>nonempty(subject[k])),'Identify actual model/runtime/settings');
 for (const k of ['context_tokens','max_output_tokens'])assert.ok(subject[k]===null||Number.isSafeInteger(subject[k])&&subject[k]>=1,k);
 assert.ok(digest(raw.harness_sha256),'Fingerprint the harness binary, not a branch name');
 assert.ok(digest(raw.harness_resources_sha256),'Fingerprint the accepted harness resources and test runner');
 assert.ok(nonempty(environment?.os)&&nonempty(environment.chromium)&&digest(environment.fonts_sha256)
  &&nonempty(environment.clock)&&environment.locale==='it-IT'&&nonempty(environment.timezone)
  &&['light','dark'].includes(environment.theme)&&environment.additional_inference_spend_authorized===false,
  'Freeze browser OS/font/clock/locale/theme and zero-extra-cost scope');
 assert.ok(Array.isArray(roles)&&roles.length>=2&&roles.every(r=>nonempty(r.id)&&/^[A-Za-z0-9_-]+$/.test(r.id)&&nonempty(r.role)
   &&['external_function','internal_same_model','unavailable'].includes(r.scope)),
  'Declare planned review positions and independence boundary (unavailable is allowed)');
 assert.equal(new Set(roles.map(v=>v.id)).size,roles.length);
 if(raw.lane==='native-parity'){
  assert.ok(digest(subject.weights_sha256)&&subject.seed===protocol.seed
   &&subject.temperature===protocol.temperature&&subject.top_p===protocol.top_p
   &&Number.isSafeInteger(subject.context_tokens)&&Number.isSafeInteger(subject.max_output_tokens),
   'Primary parità needs attested exact values, not assumed seeds or defaults');
  assert.equal(subject.inference,'genuine-local');
 }else{
  assert.equal(subject.inference,'mediated-operator-not-a-product-provider');
  assert.ok(subject.seed===null||subject.seed===protocol.seed);
  assert.ok(subject.temperature===null||subject.temperature===protocol.temperature);
  assert.ok(subject.top_p===null||subject.top_p===protocol.top_p);
  assert.ok(subject.weights_sha256===null||digest(subject.weights_sha256));
  assert.equal(subject.id,'GPT-6.2 Astra');assert.equal(subject.reasoning,'Ultra');
 }
 const extra={};
 if(Object.hasOwn(raw,'pixel_gate')){
  assert.ok(validPixelPlan(raw.pixel_gate),'Invalid frozen pixel-proof version or digest');extra.pixel_gate=raw.pixel_gate;
 }
 return {lane:raw.lane,subject,environment,roles,harness_sha256:raw.harness_sha256,harness_resources_sha256:raw.harness_resources_sha256,...extra};
}
async function local(root,name) {
 assert.ok(nonempty(name)&&!path.isAbsolute(name)&&name.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!p.includes('\\')),'Unsafe path in test receipt');
 const p=path.join(root,name);assert.equal(await realpath(p),p,'Only regular, canonical files in the chosen private run');
 return bytes(p);
}
function png(b,v) {
 assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 assert.ok(b.length>=33&&b.subarray(12,16).toString()==='IHDR');
 assert.deepEqual([b.readUInt32BE(16),b.readUInt32BE(20)],[v.width,v.height]);
 let off=8,end=false,comparable=b[24]===8,intent=null;
 while(off<b.length) {
  assert.ok(off+12<=b.length);
  const n=b.readUInt32BE(off),tag=b.subarray(off+4,off+8).toString();
  const data=off+8;
  off+=12+n;assert.ok(off<=b.length);
  // Only untagged samples in a frozen renderer or identical simple sRGB intent.
  // Never infer rendering equivalence across ICC/gamma/chromaticity or unknown chunks.
  if(!['IHDR','PLTE','tRNS','IDAT','IEND','sRGB'].includes(tag))comparable=false;
  if(tag==='sRGB'){if(intent!==null||n!==1||b[data]>3)comparable=false;else intent=b[data];}
  assert.ok(!['tEXt','zTXt','iTXt','eXIf','tIME'].includes(tag),'Refuse nonanonymous metadata in reviewer PNG');
  if(tag==='IEND') {assert.equal(n,0);end=true;break;}
 }
 assert.ok(end&&off===b.length,'PNG is incomplete or has a trailing payload');
 return !comparable?null:intent===null?'untagged':'srgb-intent-'+intent;
}
async function scan(root) {
 const result={status:'OPEN',expected:{outputs:6,screenshots:72,technical_checks:54,minimum_ballots:12},
  states:{nativeParity:'OPEN',technical:'OPEN',visual:'OPEN'},outputs:0,screenshots:0,technical_checks:0,
  eligible_cases:[],failures:[],gaps:[],images:new Map(),checks:new Map()};
 if(!root){result.gaps.push('NO_REAL_OUTPUTS: preregistration only');return result;}
 const frozen=await load(path.join(root,'frozen.json'));
 assert.deepEqual(frozen.fingerprints,fingerprints);
 const frozenPlan=manifest(frozen.plan);assert.equal(frozen.plan_hash,objHash(frozenPlan));
 result.pixel_gate=frozenPlan.pixel_gate??null;result.environment_hash=objHash(frozenPlan.environment);
 result.lane=frozenPlan.lane;result.roles=frozenPlan.roles;result.freeze_hash=hash(await bytes(path.join(root,'frozen.json')));
 let data;
 try{const raw=await bytes(path.join(root,'results.json'));data=JSON.parse(raw);result.results_sha256=hash(raw);}
 catch(e){if(e.code==='ENOENT'){result.gaps.push('NO_REAL_OUTPUTS: frozen run lacks results.json');return result;}throw e;}
 assert.equal(data.freeze_hash,result.freeze_hash);
 assert.ok(Array.isArray(data.outputs)&&data.outputs.length<=6);
 assert.ok(Array.isArray(data.captures)&&data.captures.length<=72);
 assert.ok(Array.isArray(data.checks)&&data.checks.length<=54);
 const runs=new Map(),outputs=new Set(),paths=new Set();
 const uniquePath=p=>{
  assert.ok(!paths.has(p),'A run file was improperly reused: '+p);paths.add(p);
 };
 for(const v of data.outputs){
  const c=cases.find(x=>x.id===v.case_id),id=key(v.case_id,v.arm);
  assert.ok(c&&protocol.arms.includes(v.arm)&&!outputs.has(id));outputs.add(id);
  assert.equal(v.brief_hash,briefId(c));assert.equal(v.config_hash,objHash(frozenPlan.subject));
  assert.ok(digest(v.snapshot_sha256)&&Array.isArray(v.invocations)&&v.invocations.length>0&&v.invocations.length<=protocol.per_arm_max_invocations[v.arm]);
  assert.ok(nonempty(v.duration_unit)&&v.duration_unit==='ms'&&Number.isSafeInteger(v.duration)&&v.duration>=0);
  assert.ok(v.input_tokens===null||Number.isSafeInteger(v.input_tokens)&&v.input_tokens>=0);
  assert.ok(v.output_tokens===null||Number.isSafeInteger(v.output_tokens)&&v.output_tokens>=0);
  assert.ok(v.cost===null||v.cost===0);
  uniquePath(v.path);
  assert.equal(hash(await local(root,v.path)),v.snapshot_sha256,'Output bytes do not match frozen snapshot');
  const opKeys=new Set();
  for(const op of v.invocations){
   assert.ok(nonempty(op.phase)&&digest(op.input_sha256)&&digest(op.output_sha256));
   const signature=key(op.phase,op.input_sha256);
   assert.ok(!opKeys.has(signature),'Receipt repeated as a new invocation');opKeys.add(signature);
   assert.ok(!('fixture'in op)&&op.kind===frozenPlan.subject.inference,'Mock is not visual-quality evidence');
   assert.ok(Array.isArray(op.images_sha256)&&op.images_sha256.every(digest));
  }
  runs.set(id,v);
 }
 result.outputs=runs.size;
 for(const e of data.captures){
  const c=cases.find(x=>x.id===e.case_id),cell=c&&cells(c).find(v=>v.id===key(e.viewport,e.state));
  const run=runs.get(key(e.case_id,e.arm)),id=key(e.case_id,e.arm,e.viewport,e.state);
  assert.ok(c&&cell&&run&&!result.images.has(id));
  assert.equal(e.snapshot_sha256,run.snapshot_sha256);
  assert.equal(e.environment_hash,objHash(frozenPlan.environment));assert.ok(digest(e.sha256));
  uniquePath(e.path);const pngBytes=await local(root,e.path);
  const pixel_profile=png(pngBytes,cell.v);assert.equal(hash(pngBytes),e.sha256);
  result.images.set(id,{...e,pixel_profile,bytes:pngBytes});
 }
 result.screenshots=result.images.size;
 for(const e of data.checks){
  const c=cases.find(x=>x.id===e.case_id),run=runs.get(key(e.case_id,e.arm)),id=key(e.arm,e.case_id,e.check,e.viewport);
  assert.ok(c&&run&&allChecks.includes(id)&&!result.checks.has(id));
  assert.ok(['PASS','FAIL','OPEN'].includes(e.verdict)&&nonempty(e.observation));assert.equal(e.snapshot_sha256,run.snapshot_sha256);
  if(e.verdict!=='OPEN'){
   assert.ok(digest(e.proof_sha256));
   const proof=await local(root,e.proof_path);assert.equal(hash(proof),e.proof_sha256);
   const fields=JSON.parse(proof);
   assert.deepEqual(fields.subject,{case_id:e.case_id,arm:e.arm,check:e.check,viewport:e.viewport,snapshot_sha256:e.snapshot_sha256});
   assert.equal(fields.verdict,e.verdict);
   assert.equal(fields.environment_hash,objHash(frozenPlan.environment));
   assert.ok(digest(fields.trace_sha256)&&nonempty(fields.trace_path)&&nonempty(fields.observation));
   assert.equal(hash(await local(root,fields.trace_path)),fields.trace_sha256);
  }
  if(e.verdict==='FAIL')result.failures.push(id);
  result.checks.set(id,e.verdict);
 }
 result.technical_checks=result.checks.size;
 for(const c of cases){
  if(protocol.arms.every(a=>cells(c).every(x=>result.images.has(key(c.id,a,x.id)))
   &&c.oracle.every(o=>protocol.viewports.every(v=>result.checks.get(key(a,rowId(c,o,v)))==='PASS'))))
   result.eligible_cases.push(c.id);
 }
 if(result.outputs<6)result.gaps.push(`MISSING_OUTPUTS:${6-result.outputs}`);
 if(result.screenshots<72)result.gaps.push(`MISSING_CAPTURES:${72-result.screenshots}`);
 if(result.technical_checks<54||[...result.checks.values()].includes('OPEN'))result.gaps.push('TECHNICAL_COVERAGE_INCOMPLETE');
 if(result.failures.length)result.states.technical='FAIL';
 else if(result.technical_checks===54&&[...result.checks.values()].every(s=>s==='PASS'))result.states.technical='PASS';
 if(frozenPlan.lane==='mediated-dot-exploratory')result.gaps.push('MEDIATED_LANE_DOES_NOT_CLOSE_NATIVE_PARITY');
 return result;
}
const publicView=({images,checks,...v})=>v;
const summarize=x=>console.log(JSON.stringify(x,null,2));
async function blind(run,dest){
 assert.ok(run&&dest,'Usage: blind <private-run> <new-private-bundle>');
 const x=await scan(run);
 assert.equal(x.screenshots,72,'Incomplete captures stay OPEN; never manufacture a pair');
 const parent=path.resolve(dest);await mkdir(parent,{mode:0o700});
 const packets=path.join(parent,'packets'),custodian=path.join(parent,'custodian');
 await mkdir(packets,{mode:0o700});await mkdir(custodian,{mode:0o700});
 const issue={...(x.pixel_gate?{pixel_gate:x.pixel_gate,results_sha256:x.results_sha256}:{}),freeze_hash:x.freeze_hash,eligible:x.eligible_cases,lane:x.lane,roles:x.roles,cases:{}};
 for(const r of x.roles.filter(x=>x.scope!=='unavailable')){
  const role=path.join(packets,r.id);await mkdir(role,{mode:0o700});issue.cases[r.id]={};
  for(const c of cases){
   // Distinct opaque order IDs; disclose only one order at a time to the same reviewer.
   const flip=randomInt(2),orders={},sequence=[];
   for(const j of [0,1]){
    const id=String(randomInt(100000000,1000000000));
    assert.ok(!orders[id],'Regenerate packet on an order ID collision');
    const order=path.join(role,id);await mkdir(order,{mode:0o700});
    const assign=(flip^j)?['harness','direct']:['direct','harness'];
    const receipts={};
    for(const [i,side] of sides.entries()){
     const identity=path.join(order,side);await mkdir(identity,{mode:0o700});
     receipts[side]={};
     for(const cell of cells(c)){
      const png=x.images.get(key(c.id,assign[i],cell.id));
      receipts[side][cell.id]=png.sha256;
      await save(path.join(identity,cell.id.replace('/','--')+'.png'),png.bytes);
     }
    }
    await write(path.join(order,'task.json'),{packet:id,task:c.brief,data:c.data,
     states:c.states,viewports:protocol.viewports,dimensions:protocol.quality_dimensions,choices:protocol.vote_options});
    orders[id]={assign,receipts};sequence.push(id);
   }
   issue.cases[r.id][c.id]={orders,sequence};
  }
 }
 await write(path.join(custodian,'reveal-key.json'),issue);
 summarize({state:'SEALED',packets:'packets/<role>/<opaqueID>',disclosure:'share one folder only; keep custodian and second order separate',planned_ballots:12});
}
async function score(reveal,votesPath,run){
 assert.ok(reveal&&votesPath,'Usage: score <custodian/reveal-key.json> <sealed-votes.json>');
 const k=await load(reveal),votes=await load(votesPath);assert.ok(Array.isArray(votes)&&votes.length<=200);
 // The key and sealed votes do not themselves prove the original pixel contents.
 const x=run?await scan(await realpath(path.resolve(run))):null;
 if(x){
  assert.equal(x.freeze_hash,k.freeze_hash,'Wrong original run for this packet');
  assert.deepEqual(k.pixel_gate??null,x.pixel_gate??null);
  if(x.pixel_gate)assert.ok(digest(x.results_sha256)&&x.results_sha256===k.results_sha256,'The capture results changed after blinding');
  assert.deepEqual(k.roles,x.roles);assert.equal(k.lane,x.lane);
  assert.deepEqual(k.eligible,x.eligible_cases);
 }
 const decoder=await provision(x?.pixel_gate);
 const all=new Map(),evidence=new Map(),unqualified=[];
 for(const v of votes){
  const ord=k.cases[v.reviewer]?.[v.case_id]?.orders?.[v.packet];
  assert.ok(ord&&protocol.vote_options.includes(v.vote)&&nonempty(v.why),'Invalid ballot');
  assert.ok(v.scores&&protocol.quality_dimensions.every(d=>['A','B'].every(s=>{
   const n=v.scores[d.id]?.[s];return n===null||Number.isInteger(n)&&n>=0&&n<=3;
  })),'Each dimension needs both scores or null');
  if(v.vote!=='insufficient'){
   // 'tie' and 'neither' are aesthetic judgments too. Absence of a usable
   // cited pair cannot be converted into a consensus conclusion.
   const id=key(v.viewport,v.state),a=ord.receipts.A[id],b=ord.receipts.B[id];
   if(!digest(a)||!digest(b)||!nonempty(v.detail)||!Array.isArray(v.evidence)||
      v.evidence.length!==2||v.evidence[0]!==a||v.evidence[1]!==b){
    unqualified.push({reviewer:v.reviewer,packet:v.packet,case_id:v.case_id,reason:'MISSING_OR_MISMATCHED_BALLOT_PAIR'});
    const i=key(v.reviewer,v.case_id,v.packet);assert.ok(!all.has(i));
    all.set(i,{...v,vote:'insufficient'});continue;
   }
   assert.deepEqual([...ord.assign].sort(),['direct','harness']);
   const entry=key(v.case_id,id);
   if(x){
    // Bind side order and both sealed byte hashes even when the pair was cached.
    assert.deepEqual(ord.assign.map(arm=>x.images.get(key(v.case_id,arm,id))?.sha256),[a,b]);
   }
   if(!evidence.has(entry)){
    const pair=['direct','harness'].map(arm=>x?.images.get(key(v.case_id,arm,id)));
    evidence.set(entry,pairEvidence(...pair,{case_id:v.case_id,viewport:v.viewport,state:v.state,
      freeze_hash:x?.freeze_hash,environment_hash:x?.environment_hash,results_sha256:x?.results_sha256,
      decoder_sha256:x?.pixel_gate?.binary_sha256},decoder));
   }
   if(evidence.get(entry).status!=='DISTINCT_PIXELS'){
    unqualified.push({reviewer:v.reviewer,packet:v.packet,case_id:v.case_id,viewport:v.viewport,state:v.state,
      reason:evidence.get(entry).reason??evidence.get(entry).status});
    // Preserve the submitted ballot on disk. Only its eligibility changes.
    const i=key(v.reviewer,v.case_id,v.packet);assert.ok(!all.has(i));
    all.set(i,{...v,vote:'insufficient'});continue;
   }
  }
  const i=key(v.reviewer,v.case_id,v.packet);assert.ok(!all.has(i));
  all.set(i,v);
 }
 const independent=k.roles.filter(r=>r.scope==='external_function');
 const casesOut=[];
 for(const c of cases){
  const reviewers=independent.map(r=>{
   const items=Object.entries(k.cases[r.id]?.[c.id]?.orders||{});
   const taken=items.map(([id,o])=>{
    const v=all.get(key(r.id,c.id,id));return v?.vote==='A'?o.assign[0]:v?.vote==='B'?o.assign[1]:v?.vote;
   });
   const result=taken.length!==2||taken.some(x=>!x||x==='insufficient')?'OPEN':
     taken[0]!==taken[1]?'ambiguous':taken[0];
   return {id:r.id,result};
  });
  const comparable=!!decoder&&k.eligible.includes(c.id)&&reviewers.length>=2&&reviewers.every(v=>v.result!=='OPEN');
  const outcome=!comparable?'OPEN':reviewers.every(v=>v.result===reviewers[0].result)?reviewers[0].result:'ambiguous';
  casesOut.push({case_id:c.id,outcome,reviewers});
 }
 const pilot=casesOut.some(c=>c.outcome==='OPEN')?'OPEN':
   casesOut.filter(c=>c.outcome==='harness').length>=2&&!casesOut.some(c=>c.outcome==='direct')?'pilot_signal_for_harness':'mixed_or_insufficient';
 summarize({primary_gate:k.lane==='native-parity'?pilot:'OPEN',exploratory:k.lane==='mediated-dot-exploratory'?pilot:null,
  pixel_gate:{schema:SCHEMA,verified_run:x?.freeze_hash??null,decoder_bound:!!decoder,
   status:decoder?'AVAILABLE':'OPEN',unqualified_ballots:unqualified,private_pair_evidence:[...evidence.values()]},
  submitted_ballots:all.size,cases:casesOut,claim:'not human population inference; no universal quality ranking'});
}
const [cmd,rawA,b]=process.argv.slice(2);
const a=rawA&&path.resolve(rawA);
if(cmd==='check')summarize({fingerprints,cases:cases.map(c=>({id:c.id,title:c.title,brief_hash:briefId(c)})),
  matrix:[3,2,3,4],...(publicView(await scan()))});
else if(cmd==='brief'){
 const c=cases.find(x=>x.id===rawA);assert.ok(c,'Unknown frozen brief');
 summarize({case_id:c.id,brief:c.brief,data:c.data,brief_hash:briefId(c),direct_prompt:protocol.direct_prompt});
}
else if(cmd==='freeze'){
 assert.ok(a&&b,'Usage: freeze <plan.json> <new-private-run>');
 const plan=manifest(await load(a)), root=path.resolve(b);
 if(plan.pixel_gate)assert.ok(await provision(plan.pixel_gate),'Requested pixel verifier is not the fixed audited binary');
 await mkdir(root,{mode:0o700});
 await write(path.join(root,'frozen.json'),{fingerprints,plan,plan_hash:objHash(plan),registered_at:new Date().toISOString()});
 summarize({lane:plan.lane,freeze_hash:hash(await bytes(path.join(root,'frozen.json'))),config_hash:objHash(plan.subject),environment_hash:objHash(plan.environment),results:'OPEN'});
}
else if(cmd==='audit')summarize(publicView(await scan(a?await realpath(a):null)));
else if(cmd==='blind')await blind(a?await realpath(a):null,b);
else if(cmd==='score')await score(a,b,process.argv[5]);
else throw Error('Usage: check | brief <case> | freeze <plan.json> <new-private-run> | audit [run] | blind <run> <dest> | score <reveal-key> <sealed-votes> <original-private-run>');
