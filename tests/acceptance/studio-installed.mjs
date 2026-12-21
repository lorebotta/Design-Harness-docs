// Exercise the shipped Rust-to-compositor path from a fresh private installation.
// Usage: node tests/acceptance/studio-installed.mjs /absolute/path/to/kit
// Synthetic inputs and a fresh user cache only; never start a model, download or open a project supplied by a user.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {inflateSync} from 'node:zlib';

const kit=path.resolve(process.argv[2]??''), tmp=await mkdtemp(path.join(tmpdir(),'dh-kit-board-'));
const user=path.join(tmp,'home'), prefix=path.join(tmp,'Installazione Caffè'), project=path.join(tmp,'Progetto sintetico');
const data=path.join(user,'profilo'), marker=path.join(project,'keep.txt');
const installer=path.join(kit,'local-install.mjs');
const launcher=path.join(prefix,'node_modules/@design-harness-local/launcher/launcher.mjs');
const env={HOME:user,PATH:[path.dirname(process.execPath),'/usr/bin','/bin'].join(path.delimiter),
 DESIGN_HARNESS_HOME:data,npm_config_cache:path.join(tmp,'npm'),npm_config_offline:'true',
 npm_config_ignore_scripts:'true',npm_config_audit:'false',npm_config_fund:'false',npm_config_update_notifier:'false'};
const run=(argv,status=0,input)=>{
 const r=spawnSync(process.execPath,argv,{cwd:tmp,input,encoding:'utf8',env,shell:false,timeout:120_000,maxBuffer:4*1024*1024});
 assert.ifError(r.error);assert.equal(r.status,status,(r.stderr+' '+r.stdout).slice(0,1200));return r.stdout;
};
const rpc=(start,command,ok=true)=>{
 const body={v:1,id:'fresh-kit',op:'studio',input:{project_id:start.project_id,session_id:start.session_id,command}};
 const resp=JSON.parse(run([launcher,'ui'],0,JSON.stringify(body)+'\n'));assert.equal(resp.ok,ok,JSON.stringify(resp.error));
 return ok?resp.output:resp.error;
};
const hash=b=>createHash('sha256').update(b).digest('hex');
function inspect(bytes,color){
 assert.deepEqual([...bytes.subarray(0,8)],[137,80,78,71,13,10,26,10]);const packed=[];
 for(let i=8;i<bytes.length;){const n=bytes.readUInt32BE(i),k=bytes.toString('ascii',i+4,i+8),b=bytes.subarray(i+8,i+8+n);
  if(k==='IHDR'){assert.equal(b.readUInt32BE(),1440);assert.equal(b.readUInt32BE(4),900);assert.equal(b[8],8);assert.ok([2,6].includes(b[9]));assert.equal(b[12],0);}
  if(k==='IDAT')packed.push(b);i+=n+12;
 }
 // Every predictor has zero left/up/diagonal for the first pixel of the first row.
 const row=inflateSync(Buffer.concat(packed));assert.ok(row[0]<=4);assert.deepEqual([...row.subarray(1,4)],color);
}
try{
 await mkdir(user);await mkdir(project);await writeFile(marker,'untouched','utf8');
 run([installer,'install','--prefix',prefix]);run([installer,'check','--prefix',prefix]);
 const start=JSON.parse(run([launcher,'create','--project',project,'--text','Confrontare due stampe locali.','--json'],3));
 const s=rpc(start,{action:'research',revision:start.revision,question:'Dove parte il confronto?',source_ids:[],query:{task:'formato'}});
 const id=s.studies.at(-1).id, proof=(fill,extra=[])=>rpc(start,{action:'proof',study_id:id,layout:{width:1440,height:900,layers:[{type:'rect',x:0,y:0,width:1440,height:900,fill},...extra]}});
 const a=proof('#1189c0'),b=proof('#984210');
 for(const [x,rgb] of [[a,[17,137,192]],[b,[152,66,16]]]){const bytes=Buffer.from(x.png,'base64');assert.equal(hash(bytes),x.sha256);inspect(bytes,rgb);}
 assert.notEqual(a.sha256,b.sha256);
 const ink=proof('#1189c0',[{type:'text',x:32,y:32,width:450,height:100,font:'IBMPlexSans_400Regular.ttf',size:32,text:'Caffè e tè',fill:'#ffffff'}]);
 const inkBytes=Buffer.from(ink.png,'base64');assert.equal(hash(inkBytes),ink.sha256);inspect(inkBytes,[17,137,192]);assert.notEqual(ink.sha256,a.sha256);

 const invalid=rpc(start,{action:'proof',study_id:id,layout:{width:10,height:10,layers:[{type:'rect',x:0,y:0,width:10,height:10,fill:'invalid'}]}},false);
 assert.match(invalid.code,/BOARD_STRUCTURE|BOARD_RENDER_REJECTED/);
 run([installer,'remove','--prefix',prefix]);
 assert.equal(await readFile(marker,'utf8'),'untouched');
 console.log(JSON.stringify({check:'installed_rust_studio_two_pixel_proofs',node:process.version,colors:2,accented_bundled_font:true,integrity:true,invalid_rejected:true,project_retained:true,native_window_tested:false}));
} finally {await rm(tmp,{recursive:true,force:true});}
