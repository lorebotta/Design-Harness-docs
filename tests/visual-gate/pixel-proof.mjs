// Offline verifier. No executable selector is accepted from a run, packet or voter.
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

export const SCHEMA='dh-visual-pixels/1';
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const hash=b=>createHash('sha256').update(b).digest('hex');
const bin=fileURLToPath(new URL('../../target/release/dh-visual-pixels'+(process.platform==='win32'?'.exe':''),import.meta.url));
export function validPixelPlan(plan){
 return plan?.schema===SCHEMA && digest(plan.binary_sha256) && Object.keys(plan).sort().join(',')==='binary_sha256,schema';
}
// Physical, operator-owned build, not a pathname under a private run or a PATH search.
function buildIdentity(plan) {
 try{
  // Reject substituted directory chains and POSIX group/world writable nodes.
  // On Windows ACLs and exclusive custody remain an operator prerequisite.
  const release=path.dirname(bin),target=path.dirname(release),repo=path.dirname(target);
  const posix=typeof process.getuid==='function';
  for(const name of [repo,target,release,bin]){
   if(path.normalize(realpathSync(name))!==path.normalize(name))return null;
   const st=lstatSync(name);
   if(name===bin?!st.isFile():!st.isDirectory())return null;
   if(posix&&(st.uid!==process.getuid()||(st.mode&0o022)!==0))return null;
  }
  const st=lstatSync(bin,{bigint:true});
  if(st.size<=0n||st.size>64n*1024n*1024n||(posix&&(st.mode&0o111n)===0n)||
     hash(readFileSync(bin))!==plan.binary_sha256)return null;
  return [st.dev,st.ino,st.size,st.mode,st.mtimeNs,st.ctimeNs].join(':');
 }catch{return null;}
}
export async function provision(plan) {
 if(!validPixelPlan(plan))return null;
 const issued=buildIdentity(plan);if(!issued)return null;
 return (bytes,w,h)=>{
  if(buildIdentity(plan)!==issued)return null;
  const frame=Buffer.alloc(12);frame.write('DHP1');frame.writeUInt32BE(w,4);frame.writeUInt32BE(h,8);
  const p=spawnSync(bin,[],{input:Buffer.concat([frame,bytes]),timeout:10_000,maxBuffer:2048,
   cwd:path.dirname(bin),windowsHide:true,shell:false,env:process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{}});
  if(buildIdentity(plan)!==issued||p.error||p.status!==0||p.signal||p.stderr?.length)return null;
  try{return JSON.parse(p.stdout.toString('utf8'));}catch{return null;}
 };
}
// 'decode' is supplied by the verifier, never an input in a receipt/command line.
// The caller obtained each original using scan(), which checks canonical path, PNG,
// snapshot, frozen environment, bound, SHA and expected viewport for that exact run.
export function pairEvidence(a,b,subject,decode) {
 const open=reason=>({status:'OPEN',reason});
 if(typeof decode!=='function')return open('DECODER_UNAVAILABLE');
 if(!a||!b||a.arm===b.arm||!['direct','harness'].includes(a.arm)||!['direct','harness'].includes(b.arm)
   ||a.case_id!==subject.case_id||b.case_id!==subject.case_id||a.state!==subject.state||b.state!==subject.state||
   a.viewport!==subject.viewport||b.viewport!==subject.viewport||a.environment_hash!==subject.environment_hash||
   b.environment_hash!==subject.environment_hash||!digest(subject.freeze_hash)||!digest(subject.environment_hash)||!digest(subject.results_sha256)||!digest(subject.decoder_sha256)||
   !digest(a.snapshot_sha256)||!digest(b.snapshot_sha256))return open('CAPTURE_BINDING_MISMATCH');
 if(!a.pixel_profile||a.pixel_profile!==b.pixel_profile)return open('CAPTURE_COLOR_PROFILE_UNSUPPORTED_OR_DIFFERENT');
 const v=({'320x720':[320,720],'390x844':[390,844],'1440x900':[1440,900]})[subject.viewport];
 if(!Array.isArray(v)||v.join('x')!==subject.viewport)return open('UNKNOWN_VIEWPORT');
 const refs=[];
 for(const im of [a,b]){
  if(!Buffer.isBuffer(im.bytes)||im.bytes.length<33||im.bytes.length>12*1024*1024||hash(im.bytes)!==im.sha256)return open('ENCODED_BYTES_CHANGED');
  let res;try{res=decode(im.bytes,...v);}catch{return open('DECODE_FAILED');}
  if(res?.schema!==SCHEMA||res.alpha!=='opaque'||res.width!==v[0]||res.height!==v[1]||res.encoded_sha256!==im.sha256||!digest(res.rgba_sha256))return open('DECODE_RECEIPT_INVALID');
  refs.push({arm:im.arm,snapshot_sha256:im.snapshot_sha256,encoded_sha256:im.sha256,rgba_sha256:res.rgba_sha256});
 }
 return {status:refs[0].rgba_sha256===refs[1].rgba_sha256?'SAME_PIXELS':'DISTINCT_PIXELS',
  schema:SCHEMA,...subject,pixel_profile:a.pixel_profile,alpha:'opaque',images:refs};
}
