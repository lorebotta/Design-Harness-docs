// Synthetic contract test only: no renderer, inference, real evidence or native result.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {deflateSync,crc32} from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {mkdir,mkdtemp,writeFile,readFile,copyFile,chmod,rm} from 'node:fs/promises';
import {SCHEMA,pairEvidence,validPixelPlan,provision} from './pixel-proof.mjs';

const H=b=>createHash('sha256').update(b).digest('hex');
const be=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
const root=fileURLToPath(new URL('../..',import.meta.url));
const json=async(p,x)=>writeFile(p,JSON.stringify(x));
const F={case_id:'VQ-01',viewport:'320x720',state:'ready',freeze_hash:H('run'),environment_hash:H('env'),results_sha256:H('cases'),decoder_sha256:H('fixture')};
const metadata={case_id:F.case_id,state:F.state,viewport:F.viewport,environment_hash:F.environment_hash};
function shot(arm,b,profile='untagged'){
 return {...metadata,arm,snapshot_sha256:H('snap-'+arm),bytes:b,sha256:H(b),pixel_profile:profile};
}
// Emit minimal ordinary non-interlaced synthetic images from known 8-bit values;
// this is a fixture writer, never used to decode/certify a production PNG.
function png(w,h,value,level){
 const header=Buffer.concat([be(w),be(h),Buffer.from([8,0,0,0,0])]);
 const chunk=(k,b)=>{const x=Buffer.concat([Buffer.from(k),b]);return Buffer.concat([be(b.length),x,be(crc32(x))]);};
 const raw=Buffer.alloc((w+1)*h,value);for(let y=0;y<h;y++)raw[y*(w+1)]=0;
 const pixels=Buffer.alloc(w*h*4,value);for(let a=3;a<pixels.length;a+=4)pixels[a]=255;
 return {b:Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(raw,{level})),chunk('IEND',Buffer.alloc(0))]),
  rgba:H(Buffer.concat([be(w),be(h),pixels]))};
}
const p=png(320,720,125,1),q=png(320,720,125,9),z=png(320,720,128,9);
const a=shot('direct',p.b),b=shot('harness',q.b),c=shot('harness',z.b);
const lookup=new Map([p,q,z].map(item=>[H(item.b),item.rgba]));
const syntheticDecode=(buf,width,height)=>({schema:SCHEMA,width,height,alpha:'opaque',encoded_sha256:H(buf),rgba_sha256:lookup.get(H(buf))});
test('two different valid encodings of the identical fixture have no preferential evidence',()=>{
 assert.notEqual(a.sha256,b.sha256);assert.equal(pairEvidence(a,b,F,syntheticDecode).status,'SAME_PIXELS');
});
test('different pixels keep the ordered file and snapshot receipts, not an aesthetic score',()=>{
 const proof=pairEvidence(a,c,F,syntheticDecode);assert.equal(proof.status,'DISTINCT_PIXELS');
 assert.deepEqual(proof.images.map(i=>[i.arm,i.snapshot_sha256,i.encoded_sha256]),[a,c].map(i=>[i.arm,i.snapshot_sha256,i.sha256]));
 assert.equal(proof.freeze_hash,F.freeze_hash);assert.equal('preference' in proof,false);
});
for(const [label,xx,method] of [
 ['undecoded',b,null],['self-reported hash', {...b,rgba_sha256:H('fraud')},null],
 ['wrong bytes',{...b,bytes:c.bytes},syntheticDecode],['wrong state',{...b,state:'other'},syntheticDecode],
 ['wrong environment',{...b,environment_hash:H('other')},syntheticDecode],['same arm',{...b,arm:'direct'},syntheticDecode],
 ['different profile',{...b,pixel_profile:'srgb-intent-0'},syntheticDecode],['unknown profile',{...b,pixel_profile:null},syntheticDecode],
 ['unqualified transparency',b,()=>({...syntheticDecode(b.bytes,320,720),alpha:'unknown'})],
 ['unexpected decoder schema',b,()=>({...syntheticDecode(b.bytes,320,720),schema:'legacy'})],
 ['wrong echoed encoded hash',b,()=>({...syntheticDecode(b.bytes,320,720),encoded_sha256:H('changed')})],
 ['wrong dimensions',b,()=>syntheticDecode(b.bytes,390,844)],['bad response',b,()=>{throw Error('fixture error');}]
])test('no preference: '+label,()=>assert.equal(pairEvidence(a,xx,F,method).status,'OPEN'));
test('no path selectors and no legacy proof treated as version 1',async()=>{
 assert.ok(validPixelPlan({schema:SCHEMA,binary_sha256:H('r')}));
 for(const plan of [null,{schema:'future',binary_sha256:H('r')},{schema:SCHEMA,binary_sha256:H('r'),path:'custom'}]){
  assert.equal(!!validPixelPlan(plan),false);assert.equal(await provision(plan),null);
 }
});

test('actual gate CLI: scores only distinct, current run-bound pairs; old and equal packets stay OPEN', {skip:process.platform==='win32'?'Unix fixture helper is not a Windows native executable':false},async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'dh-pixel-fixture-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const copy=path.join(dir,'private-repo'),suite=path.join(copy,'tests/visual-gate'),bin=path.join(copy,'target/release/dh-visual-pixels');
 await mkdir(suite,{recursive:true});await mkdir(path.dirname(bin),{recursive:true});await mkdir(path.join(copy,'docs'));
 for(const f of ['gate.mjs','pixel-proof.mjs','protocol.json','cases.json','SHA256SUMS','MEDIATED.SHA256','mediated-lane.md']){
  await copyFile(path.join(root,'tests/visual-gate',f),path.join(suite,f));
 }
 await copyFile(path.join(root,'docs/visual-quality-gate.md'),path.join(copy,'docs/visual-quality-gate.md'));
 const reports=Object.fromEntries([p,q,z].map(el=>[H(el.b),el.rgba]));
 const helper='#!'+process.execPath+'\n'+
  "const b=require('node:fs').readFileSync(0), sha=require('node:crypto').createHash('sha256').update(b.subarray(12)).digest('hex');"+
  "if(b.subarray(0,4).toString()!=='DHP1')process.exit(2);"+
  'const map='+JSON.stringify(reports)+';console.log(JSON.stringify({schema:'+JSON.stringify(SCHEMA)+',alpha:"opaque",width:b.readUInt32BE(4),height:b.readUInt32BE(8),encoded_sha256:sha,rgba_sha256:map[sha]}));';
 await writeFile(bin,helper,{mode:0o700});
 const cmd=(...args)=>{const out=spawnSync(process.execPath,[path.join(suite,'gate.mjs'),...args],{encoding:'utf8'});assert.equal(out.status,0,out.stderr);return JSON.parse(out.stdout);};
 const roles=['one','two'].map(id=>({id,role:'synthetic-review-position',scope:'external_function'}));
 const plan={lane:'mediated-dot-exploratory',subject:{id:'GPT-6.2 Astra',version:'synthetic-test',quantization:'n/a',runtime:'fixture only',reasoning:'Ultra',authority_note:'synthetic gate fixture only',weights_sha256:null,seed:null,temperature:null,top_p:null,context_tokens:null,max_output_tokens:null,inference:'mediated-operator-not-a-product-provider'},
  environment:{os:'fixture',chromium:'fixture',fonts_sha256:H('fonts'),clock:'fixed',locale:'it-IT',timezone:'UTC',theme:'light',additional_inference_spend_authorized:false},roles,
  harness_sha256:H('stub'),harness_resources_sha256:H('fixture-res'),pixel_gate:{schema:SCHEMA,binary_sha256:H(helper)}};
 const planPath=path.join(dir,'plan.json'),run=path.join(dir,'run'),key=path.join(dir,'key.json'),votesFile=path.join(dir,'votes.json');
 await json(planPath,plan);const frozen=cmd('freeze',planPath,run);
 const brief=cmd('brief','VQ-01'),protocol=JSON.parse(await readFile(path.join(suite,'protocol.json'))),spec=JSON.parse(await readFile(path.join(suite,'cases.json'))).cases[0];
 const outputs=[],captures=[],checks=[],scores=Object.fromEntries(protocol.quality_dimensions.map(d=>[d.id,{A:1,B:1}]));
 for(const arm of ['direct','harness']){
  const html='<p>synthetic '+arm+'</p>',out=arm+'.html',snapshot_sha256=H(html);
  await writeFile(path.join(run,out),html);
  outputs.push({case_id:spec.id,arm,path:out,snapshot_sha256,brief_hash:brief.brief_hash,config_hash:frozen.config_hash,
   invocations:[{phase:'synthetic',input_sha256:H('in'),output_sha256:H(html),kind:plan.subject.inference,images_sha256:[]}],
   duration_unit:'ms',duration:0,input_tokens:null,output_tokens:null,cost:null});
  for(const v of protocol.viewports){
   const vp=v.width+'x'+v.height;
   const pix=v.width===320?(arm==='direct'?p:q):png(v.width,v.height,125,arm==='direct'?1:9);
   for(const state of spec.states){
    const name=arm+'-'+vp+'-'+state.id+'.png';await writeFile(path.join(run,name),pix.b);
    captures.push({case_id:spec.id,arm,viewport:vp,state:state.id,environment_hash:frozen.environment_hash,snapshot_sha256,path:name,sha256:H(pix.b)});
   }
   for(const oracle of spec.oracle){
    const prefix=arm+'-'+vp+'-'+oracle.id,proof_path=prefix+'.json',trace_path=prefix+'.txt';
    const sub={case_id:spec.id,arm,check:oracle.id,viewport:vp,snapshot_sha256};
    const trace='synthetic only';await writeFile(path.join(run,trace_path),trace);
    const proof=JSON.stringify({subject:sub,verdict:'PASS',environment_hash:frozen.environment_hash,trace_path,trace_sha256:H(trace),observation:trace});
    await writeFile(path.join(run,proof_path),proof);checks.push({...sub,verdict:'PASS',observation:trace,proof_path,proof_sha256:H(proof)});
   }
  }
 }
 const results=path.join(run,'results.json'),freeze_hash=frozen.freeze_hash;
 await json(results,{freeze_hash,outputs,captures,checks});
 const entry=spec.id,vt='320x720',state=spec.states[0].id,id=vt+'/'+state;
 const k={freeze_hash,results_sha256:H(await readFile(results)),eligible:[entry],roles,lane:plan.lane,pixel_gate:plan.pixel_gate,cases:{}};
 async function ballots(h,choice,removeEvidence=false){
  const vs=[];
  for(const {id:who} of roles){
   const orders={};k.cases[who]={[entry]:{orders}};
   for(const [packet,ass,ev] of [['1',['direct','harness'],[H(p.b),h]],['2',['harness','direct'],[h,H(p.b)]]]){
    orders[packet]={assign:ass,receipts:{A:{[id]:ev[0]},B:{[id]:ev[1]}}};
    vs.push({reviewer:who,case_id:entry,packet,vote:choice??(packet==='1'?'B':'A'),why:'fixture only',scores,viewport:vt,state,detail:'fixture only',evidence:removeEvidence?undefined:ev});
   }
  }
  await json(key,k);await json(votesFile,vs);
 }
 await ballots(H(q.b));const eq=cmd('score',key,votesFile,run);
 assert.equal(eq.cases[0].outcome,'OPEN');assert.equal(eq.pixel_gate.unqualified_ballots.length,4);assert.equal(eq.pixel_gate.private_pair_evidence[0].status,'SAME_PIXELS');
 for(const choice of ['tie','neither']){
  await ballots(H(q.b),choice);
  const equalVote=cmd('score',key,votesFile,run);
  assert.equal(equalVote.cases[0].outcome,'OPEN');assert.equal(equalVote.pixel_gate.unqualified_ballots[0].reason,'SAME_PIXELS');
 }
 const target=captures.find(im=>im.arm==='harness'&&im.viewport===vt&&im.state===state);
 await writeFile(path.join(run,target.path),z.b);target.sha256=H(z.b);await json(results,{freeze_hash,outputs,captures,checks});
 const drift=spawnSync(process.execPath,[path.join(suite,'gate.mjs'),'score',key,votesFile,run],{encoding:'utf8'});assert.notEqual(drift.status,0);assert.match(drift.stderr,/results changed after blinding/);
 k.results_sha256=H(await readFile(results));await ballots(H(z.b));
 const diff=cmd('score',key,votesFile,run);assert.equal(diff.cases[0].outcome,'harness');assert.equal(diff.primary_gate,'OPEN');assert.equal(diff.pixel_gate.private_pair_evidence[0].status,'DISTINCT_PIXELS');
 for(const choice of ['tie','neither']){
  await ballots(H(z.b),choice);
  assert.equal(cmd('score',key,votesFile,run).cases[0].outcome,choice);
  await ballots(H(z.b),choice,true);
  const missing=cmd('score',key,votesFile,run);assert.equal(missing.cases[0].outcome,'OPEN');
  assert.equal(missing.pixel_gate.unqualified_ballots[0].reason,'MISSING_OR_MISMATCHED_BALLOT_PAIR');
 }
 await ballots(H(z.b));const legacy=cmd('score',key,votesFile);assert.equal(legacy.cases[0].outcome,'OPEN');assert.equal(legacy.pixel_gate.decoder_bound,false);
 await chmod(bin,0o600);const absent=cmd('score',key,votesFile,run);assert.equal(absent.cases[0].outcome,'OPEN');
 await chmod(bin,0o700);await writeFile(bin,helper+'// changed');assert.equal(cmd('score',key,votesFile,run).cases[0].outcome,'OPEN');
 await writeFile(bin,helper,{mode:0o700});k.freeze_hash=H('different freeze');await json(key,k);
 const wrong=spawnSync(process.execPath,[path.join(suite,'gate.mjs'),'score',key,votesFile,run],{encoding:'utf8'});assert.notEqual(wrong.status,0);assert.match(wrong.stderr,/Wrong original run/);
});
