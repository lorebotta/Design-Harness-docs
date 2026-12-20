#!/usr/bin/env node
import {once} from 'node:events';
import {envelope,Fault,MAX_FRAME,record,validId} from './protocol.js';
import {roots} from './origin.js';
import {Driver} from './driver.js';
async function main(){
 const {root,artifacts}=await roots(process.argv.slice(2)),driver=new Driver(root,artifacts);
 let hello=false,run='',closed=false;const seen=new Set<string>();
 const send=async(data:unknown)=>{if(!process.stdout.write(JSON.stringify(data)+'\n'))await once(process.stdout,'drain');};
 const fail=async(id:string|null,r:string|null,e:unknown)=>{
  const err=e instanceof Fault?e:new Fault('BROWSER_ERROR','Browser operation could not complete');
  await send({v:1,id,run:r,ok:false,error:{code:err.code,retryable:err.retryable,detail:err.message,flow:err.flow}});
 };
 async function frame(buf:Buffer){
  let raw:unknown;let id:string|null=null,r:string|null=null;
  try{
   try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf));}catch{throw new Fault('INVALID_JSON','Malformed UTF-8 JSON frame');}
   if(record(raw)){id=validId(raw.id)?raw.id:null;r=validId(raw.run)?raw.run:null;}
   const req=envelope(raw);
   if(!hello&&req.op!=='hello')throw new Fault('HELLO_REQUIRED','Start with hello');
   if(hello&&req.op==='hello')throw new Fault('ALREADY_STARTED','Handshake already accepted');
   if(hello&&req.run!==run)throw new Fault('RUN_MISMATCH','Use one worker per run');
   if(seen.has(req.id))throw new Fault('DUPLICATE_ID','Request ID already used');
   if(seen.size>=4096)throw new Fault('REQUEST_LIMIT','Start a new worker');
   seen.add(req.id);const result=await driver.request(req);
   if(req.op==='hello'){run=req.run;hello=true;}
   await send({v:1,id:req.id,run:req.run,ok:true,output:result});
   if(req.op==='close')closed=true;
  }catch(e){await fail(id,r,e);}
 }
 const quit=()=>{void driver.close().finally(()=>process.exit(130));};
 process.once('SIGINT',quit);process.once('SIGTERM',quit);
 let data=Buffer.alloc(0),skip=false;
 try{
  outer:for await(const chunk of process.stdin){
   const b:Buffer=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);let pos=0;
   while(pos<b.length){
    const lf=b.indexOf(10,pos);const block=b.subarray(pos,lf<0?b.length:lf);
    if(!skip){if(data.length+block.length>MAX_FRAME){data=Buffer.alloc(0);skip=true;await fail(null,null,new Fault('FRAME_TOO_LARGE','Frame exceeds 1 MiB'));}
    else if(block.length)data=Buffer.concat([data,block]);}
    if(lf<0)break;if(!skip)await frame(data);data=Buffer.alloc(0);skip=false;pos=lf+1;
    if(closed)break outer;
   }
  }
  if(!closed&&data.length)await fail(null,null,new Fault('TRUNCATED_FRAME','Request missing trailing newline'));
 }finally{await driver.close();}
}
main().catch(()=>{process.stderr.write('Worker startup or stream failure; check trusted roots and runtime.\n');process.exitCode=2;});
