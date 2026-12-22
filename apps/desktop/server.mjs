/** Loopback transport for a single desktop window. The Rust CLI owns all state. */
import http from 'node:http';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {knownPath,previewBundle} from './preview.mjs';
import {localDraftWindow} from './draft-pair.mjs';
import {captures,captureFiles} from './public/published/catalog.js';
import {validLocalPlanRequest} from './public/studio-plan.js';
const publishedImages=captureFiles(captures);
export const matchesCapture=(bytes,entry)=>bytes.length===entry.bytes&&createHash('sha256').update(bytes).digest('hex')===entry.sha256;
const assets = new Map([
  ...['catalog.js','view.js','query.js','published.css'].map(name=>['/published/'+name,['published/'+name,name.endsWith('.css')?'text/css':'text/javascript']]),
  ...Array.from(publishedImages,([name,entry])=>['/published/'+name,['published/'+name,'image/png',entry]]),
  ['/', ['index.html','text/html']], ['/clipboard.js',['clipboard.js','text/javascript']], ['/app.js',['app.js','text/javascript']],
  ['/style.css',['style.css','text/css']], ['/mark.svg',['mark.svg','image/svg+xml']],
  ['/studio.css',['studio.css','text/css']],
  ['/draft-pair.js',['draft-pair.js','text/javascript']],
  ['/studio-plan.js',['studio-plan.js','text/javascript']],
  ['/gallery.css',['gallery.css','text/css']], ['/gallery.js',['gallery.js','text/javascript']],
  ['/library.js',['library.js','text/javascript']],
  ['/provider-settings.js',['provider-settings.js','text/javascript']],
  ['/client-memory.js',['client-memory.js','text/javascript']], ['/client-memory.css',['client-memory.css','text/css']],
  ...['IBMPlexSans_400Regular.ttf','IBMPlexSans_700Bold.ttf','Lora_400Regular.ttf'].map(name=>['/fonts/'+name,['fonts/'+name,'font/ttf']])
]);
const operations = new Set(['workspace.get','project.create','session.create','message.send','candidate.select','candidate.reject_all','history.restore','settings.update','run.cancel','preview.get','version.apply','version.undo','journal.resume','version.export','evidence.purge']);
const studioActions = new Set(['get','picture','favorite','note','reject_all','choose','research','survey','inspect_material','accept_material','explore','stop_exploration','observe','capture','compare','diagnose','restore']);
const imageLimits = new Map([['picture',45],['inspect_material',24],['capture',24],['compare',45]]);
operations.add('studio');
operations.add('studio.delegation.revoke');
operations.add('studio.local_drafts');
operations.add('studio.plan.create');
operations.add('library');
operations.add('client_memory.manage');
const parsePlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
function memoryCommand(input){
 const {project_id,command}=input;
 if(typeof project_id!=='string'||!/^[A-Za-z0-9._-]{1,128}$/.test(project_id)||['.','..'].includes(project_id)||
    !parsePlain(command)||Object.keys(input).length!==2)return false;
 const keys=Object.keys(command).length;
 const id=typeof command.id==='string'&&/^[a-f0-9]{32}$/.test(command.id);
 const revision=Number.isInteger(command.expected_revision)&&command.expected_revision>0&&command.expected_revision<=0xFFFFFFFF;
 const preferences=Array.isArray(command.preferences)&&command.preferences.length<=12&&
    command.preferences.every(value=>typeof value==='string'&&Buffer.byteLength(value,'utf8')<=512);
 switch(command.action){
  case 'list':return keys===1;
  case 'get':return keys===2&&id;
  case 'create':return keys===2&&preferences;
  case 'replace':return keys===4&&id&&revision&&preferences;
  case 'delete':return keys===4&&id&&revision&&command.confirm===true;
  default:return false;
 }
}
function libraryCommand(input){
 const {project_id,command}=input;
 if(typeof project_id!=='string'||!project_id||!parsePlain(command)||Object.keys(input).length!==2)return false;
 switch(command.action){
  case 'list':case 'methods':return Object.keys(command).length===1;
  case 'picture':return Object.keys(command).length===2&&typeof command.id==='string'&&/^[a-zA-Z0-9._-]+$/.test(command.id);
  case 'revoke_codex_vision':return Object.keys(command).length===4&&command.confirm===true&&
   typeof command.id==='string'&&/^[a-zA-Z0-9._-]{1,128}$/.test(command.id)&&!['.','..'].includes(command.id)&&
   typeof command.sha256==='string'&&/^[a-f0-9]{64}$/.test(command.sha256);
  case 'derive':{
   const {parent_id,id,width,height,focus_x,focus_y,brightness}=command;
   return Object.keys(command).length===8&&typeof id==='string'&&/^[a-zA-Z0-9_-]{1,124}$/.test(id)&&!id.startsWith('open-')&&
    typeof parent_id==='string'&&/^[a-zA-Z0-9._-]{1,128}$/.test(parent_id)&&!['.','..'].includes(parent_id)&&
    [width,height].every(x=>Number.isInteger(x)&&x>=1&&x<=8192)&&width*height<=16_000_000&&
    [focus_x,focus_y].every(x=>Number.isFinite(x)&&x>=0&&x<=1)&&Number.isInteger(brightness)&&brightness>=50&&brightness<=150;
  }
  case 'search':return Object.keys(command).length===2&&parsePlain(command.query)&&
   Object.entries(command.query).every(([k,v])=>['task','content','relation','behavior'].includes(k)&&typeof v==='string');
  default:return false;
 }
}
const equal = (s,t) => {if(typeof s !== 'string'||typeof t !== 'string')return false; const a=Buffer.from(s),b=Buffer.from(t);return a.length===b.length && timingSafeEqual(a,b);};
function failure(code, message) {return Object.assign(new Error(message), {code});}
function send(res, status, type, body, extra={}) { res.writeHead(status,{'Content-Type':typeof body==='string'?type+'; charset=utf-8':type,'Content-Length':Buffer.byteLength(body),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...extra});res.end(body);}
function httpError(res,n,code,detail){send(res,n,'application/json',JSON.stringify({ok:false,error:{code,detail}}));}
async function body(req,limit=96*1024) {let n=0,parts=[];for await(const chunk of req){n+=chunk.length;if(n>limit)throw failure('INPUT_LIMIT','Richiesta troppo grande.');parts.push(chunk);}try{return JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{throw failure('INVALID_JSON','Dato non valido.');}}
export function rpcRequest(executable, envelope, opts={}) {
  const command=envelope.input.command?.action;
  const {timeout=command==='explore'?960_000:120_000,inputArgs=['ui'],signal}=opts;
  const cap=(envelope.op==='studio'?(imageLimits.get(command)??4):envelope.op==='library'&&command==='picture'?24:4)*1024*1024;
  return new Promise((resolve,reject)=>{
    const child=spawn(executable,inputArgs,{shell:false,stdio:['pipe','pipe','pipe'],windowsHide:true, cwd:opts.cwd, ...(opts.env?{env:opts.env}:{})});
    let size=0, chunks=[], done=false;
    const finish=(fn,value)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);fn(value);};
    const stop=(code,msg)=>{child.kill();finish(reject,failure(code,msg));};
    const abort=()=>stop('CANCELLED','Richiesta annullata.');
    const timer=setTimeout(()=>stop('ENGINE_TIMEOUT','Il motore non ha risposto in tempo. Controlla l’attività prima di riprovare.'),timeout);
    signal?.addEventListener('abort',abort,{once:true}); if(signal?.aborted)abort();
    child.on('error',()=>finish(reject,failure('ENGINE_UNAVAILABLE','Motore non disponibile. Installa il binario design-harness corrispondente a questa versione.')));
    child.stdout.on('data',c=>{size+=c.length;if(size>cap)stop('OUTPUT_LIMIT','Risposta oltre il limite.');else chunks.push(c);});
    // Diagnostics may contain prompts, filesystem paths or tokens: never expose or store stderr.
    child.stderr.resume();child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify(envelope)+'\n');
    child.on('close',(code)=>{
      if(done)return;
      let v;try{v=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return finish(reject,failure('ENGINE_PROTOCOL','Risposta del motore non valida.'));}
      if(v?.v!==1 || v.id!==envelope.id || typeof v.ok!=='boolean'||(v.ok && (code!==0 || !parsePlain(v.output)))||(!v.ok && !parsePlain(v.error)))return finish(reject,failure('ENGINE_PROTOCOL','Il motore usa un protocollo non compatibile.'));
      finish(resolve,v);
    });
  });
}
const mainCSP="default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'";
const previewPermissions='camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=()';
function previewCSP(mount){return "sandbox; default-src 'none'; script-src 'none'; style-src 'unsafe-inline' "+mount+"; img-src data: "+mount+"; font-src data: "+mount+"; connect-src 'none'; frame-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; media-src 'none'; worker-src 'none'";}
// A window may remove, never create, a grant. A read receipt is minted by this
// bridge only for a grant reported by the trusted engine on the selected assignment.
// No draft, backend command, path or caller-selected authority crosses this boundary.
export function windowRevocation(invokeEngine){
 let observed=null,selection=null,epoch=0;
 const pending=new Set();
 const id=s=>typeof s==='string'&&/^[A-Za-z0-9._-]{1,128}$/.test(s)&&s!=='.'&&s!=='..';
 const number=n=>Number.isSafeInteger(n)&&n>0&&n<0xffffffff;
 const correlated=(v,r)=>r?.v===1&&r.id===v.id&&r.ok===true&&!Object.hasOwn(r,'error')&&parsePlain(r.output);
 const invalidate=()=>{epoch++;observed=null;};
 return async function invoke(v){
  if(v.op==='workspace.get'){
   const {project_id:p,session_id:s}=v.input;
   const key=id(p)&&id(s)?JSON.stringify([p,s]):null;
   if(key===null||key!==selection){invalidate();selection=key;}
   const started=++epoch,blockedAtStart=pending.has(key);
   let r;try{r=await invokeEngine(v);}catch(e){if(started===epoch)invalidate();throw e;}
   if(!correlated(v,r)||!parsePlain(r.output.studio)){if(started===epoch)invalidate();return r;}
   const d={...r.output.studio};delete d.window_revoke_receipt;
   if(started===epoch){
    const eligible=key!==null&&!blockedAtStart&&!pending.has(key)&&p===r.output.project_id&&s===r.output.session_id&&p===d.project_id&&s===d.session_id&&
     d.view==='gallery'&&d.state==='gallery'&&d.delegation_armed===true&&d.delegation_attempted===false&&
     d.chosen===null&&!d.active_version&&!d.recovery_notice&&Array.isArray(d.versions)&&d.versions.length===0&&
     Array.isArray(d.boards)&&d.boards.length===2&&number(d.revision)&&number(d.round);
    if(!eligible)observed=null;
    else{
     if(!observed||observed.p!==p||observed.s!==s||observed.rev!==d.revision||observed.round!==d.round)
      observed={p,s,rev:d.revision,round:d.round,handle:randomBytes(24).toString('base64url')};
     d.window_revoke_receipt=observed.handle;
    }
   }
   return {...r,output:{...r.output,studio:d}};
  }
  if(v.op!=='studio.delegation.revoke')return invokeEngine(v);
  const {receipt,confirm}=v.input,owner=observed;
  if(!owner||confirm!==true||Object.keys(v.input).length!==2||typeof receipt!=='string'||receipt.length!==32||!equal(receipt,owner.handle))
   throw failure('WINDOW_GRANT_STALE','Autorizzazione cambiata. Aggiorna la galleria prima di confermare.');
  invalidate(); // consume before I/O, including ambiguous errors/timeouts; never auto-retry.
  const cmd={v:1,id:v.id,op:'studio',input:{project_id:owner.p,session_id:owner.s,
   command:{action:'revoke_delegation',revision:owner.rev}}};
  const key=JSON.stringify([owner.p,owner.s]);pending.add(key);
  let r;try{r=await invokeEngine(cmd);}catch{/* possibly committed */}finally{pending.delete(key);}
  if(!correlated(v,r)||r.output.project_id!==owner.p||r.output.session_id!==owner.s||r.output.round!==owner.round||
    r.output.revision!==owner.rev+1||r.output.view!=='gallery'||r.output.state!=='gallery'||r.output.chosen!==null||
    r.output.delegation_armed!==false||r.output.delegation_attempted!==false)
   throw failure('WINDOW_REVOKE_UNCONFIRMED','Revoca non confermata. Aggiorna la galleria per controllare, senza ripetere la richiesta.');
  return {v:1,id:v.id,ok:true,output:{revoked:true}};
 };
}
// Only errors raised before Store detaches evidence may leave the old cache
// available. An interrupted or uncorrelated reply is not proof of no change.
const purgePreWrite=new Set(['CONFIRM_REQUIRED','UNKNOWN_PROJECT','PROJECT_BUSY','RUN_SCOPE',
 'JOB_STILL_CLOSING','PURGE_REQUIRES_TERMINAL_RUN','RECOVERY_JOURNAL_REQUIRES_RETENTION']);
function refusedPurge(v,reply){
 return reply?.v===1&&reply.id===v.id&&reply.ok===false&&!Object.hasOwn(reply,'output')&&
  parsePlain(reply.error)&&purgePreWrite.has(reply.error.code);
}
const previewScope=input=>JSON.stringify([input.project_id,input.session_id]);
const scopeId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id);
export async function startBridge({executable='design-harness',invoke=null}={}) {
 const engine=invoke??(r=>rpcRequest(executable,r));
 let ticket=randomBytes(32).toString('base64url'),cookie=randomBytes(32).toString('base64url'),host='',origin='',busy=0;
 const previews=new Map(), reading=new Set(), purging=new Map();
 function mountPreview(bundle,scope){
  const key=randomBytes(24).toString('base64url'),prefix='/preview/'+key+'/';
  while(previews.size>=12)previews.delete(previews.keys().next().value);
  previews.set(key,{...bundle,scope});
  return {key,prefix,url:bundle.html?prefix+'index.html':null};
 }
 const drafts=localDraftWindow({mount:mountPreview,remove:key=>previews.delete(key),allowed:scope=>!purging.has(scope)});
 // Fence the actual Studio command, after any specialized op has resolved
 // its own authorized scope. Do not turn another session into a write target.
 const invokeEngine=windowRevocation(async request=>{
  const writes=request.op==='studio'&&!['get','picture','capture','compare','inspect_material'].includes(request.input.command?.action);
  const key=writes?drafts.startMutation(request.input):null;
  try{return await engine(request);}finally{drafts.settleMutation(key);}
 });
 // Only in-flight requests (at most the bridge's busy limit) need a fence.
 // A late read keeps its own invalidation bit even after the purge entry ends.
 function invalidatePreviews(scope){
  drafts.invalidate(scope);
  for(const entry of reading)if(entry.scope===scope)entry.invalidated=true;
  for(const [key,bundle] of previews)if(bundle.scope===scope)previews.delete(key);
 }
 const server=http.createServer({maxHeaderSize:8192,requestTimeout:150_000,headersTimeout:10000},async(req,res)=>{
  try{
   if(req.headers.host!==host || req.socket.remoteAddress!=='127.0.0.1')return httpError(res,403,'ORIGIN','Origine non autorizzata.');
   const url=new URL(req.url,origin),path=url.pathname;
   if(url.origin!==origin||url.search)return httpError(res,400,'PATH','Percorso non valido.');
   if((req.url.startsWith('/published/')||path.startsWith('/published/'))&&req.url!==path)return httpError(res,400,'PATH','Percorso non valido.');
   if(req.method==='GET' && assets.has(path)){
    const [file,type,capture]=assets.get(path);
    const bytes=await readFile(new URL('./public/'+file,import.meta.url));
    if(capture&&!matchesCapture(bytes,capture))return httpError(res,503,'PUBLISHED_CAPTURE','Cattura non verificata.');
    return send(res,200,type,bytes,{'Content-Security-Policy':mainCSP,'X-DNS-Prefetch-Control':'off','X-Frame-Options':'DENY','Cross-Origin-Resource-Policy':'same-origin'});
   }
   const previewPath = path.match(/^\/preview\/([a-zA-Z0-9_-]{32})\/(.+)$/);
   if(req.method==='GET' && previewPath){
    const [,key,requested]=previewPath, bundle=previews.get(key);
    if(!bundle)return httpError(res,404,'PREVIEW_EXPIRED','Riapri l’anteprima.');
    if(purging.has(bundle.scope))return httpError(res,409,'PREVIEW_PURGE_PENDING','Attendi la conclusione della rimozione prima di riaprire l’anteprima.');
    const headers={'Permissions-Policy':previewPermissions,'X-DNS-Prefetch-Control':'off'};
    if(requested==='index.html'&&bundle.html){
     return send(res,200,'text/html',bundle.html,{...headers,'Content-Security-Policy':previewCSP(origin+'/preview/'+key+'/')});
    }
    const asset=knownPath(requested)?bundle.files.get(requested):requested.startsWith('__capture__/')?bundle.caps.get(requested.slice(12)):null;
    if(!asset)return httpError(res,404,'PREVIEW_ASSET','Risorsa non compresa.');
    // Sandboxed documents have an opaque origin; allow anonymous fonts, never credentials.
    return send(res,200,asset.media,asset.bytes,{...headers,...(asset.media.startsWith('font/')?{'Access-Control-Allow-Origin':'null'}:{})});
   }
   if(req.method!=='POST'||!['/session','/rpc'].includes(path))return httpError(res,404,'NOT_FOUND','Non trovato.');
   if(req.headers.origin!==origin || (req.headers['content-type']||'').split(';')[0]!=='application/json')return httpError(res,403,'ORIGIN','Origine non autorizzata.');
   if(path==='/session'){
    const v=await body(req,512);
    if(!ticket||!equal(v?.ticket,ticket))return httpError(res,403,'SESSION','Avvia di nuovo l’app dal launcher.');
    ticket=null;return send(res,200,'application/json','{"ok":true}',{'Set-Cookie':'dh='+cookie+'; HttpOnly; SameSite=Strict; Path=/rpc'});
   }
   if(!equal(req.headers.cookie??'','dh='+cookie))return httpError(res,403,'SESSION','Sessione locale non valida.');
   const v=await body(req);
   if(!parsePlain(v)||v.v!==1||typeof v.id!=='string'||!/^[a-zA-Z0-9-]{1,64}$/.test(v.id)||!operations.has(v.op)||!parsePlain(v.input))return httpError(res,400,'REQUEST','Operazione non valida.');
   if(v.op==='studio.plan.create'&&!validLocalPlanRequest(v.input))
    return httpError(res,400,'LOCAL_PLAN_INVALID','Controlla il gesto e il risultato del piano locale.');
   if(v.op==='studio'){
    const command=v.input.command;
    if(command?.action==='explore'){
     // Gallery exploration is local and separate from the CLI-only development trial.
     if(Object.hasOwn(command,'develop')||command.engine==='codex_sol')
      return httpError(res,400,'REQUEST','Lo sviluppo e le prove esterne non sono disponibili nella galleria.');
     if(!Number.isInteger(command.max_seconds)||command.max_seconds<1||command.max_seconds>900)
      return httpError(res,400,'REQUEST','Durata della prova locale non valida.');
    }
    const humanContrast=command?.action==='contrast'&&command.assessment?.author==='user';
    if(!humanContrast&&!studioActions.has(command?.action))return httpError(res,400,'REQUEST','Comando non disponibile nella galleria.');
   }
   if(v.op==='client_memory.manage'&&!memoryCommand(v.input))return httpError(res,400,'INVALID_MEMORY_COMMAND','Controlla la richiesta della memoria locale.');
   if(v.op==='library'&&!libraryCommand(v.input))return httpError(res,400,'REQUEST','Comando non disponibile nella biblioteca.');
   if(busy>=6)return httpError(res,429,'BUSY','Sono in corso altre operazioni.');
   if(v.op==='studio.local_drafts'){
    const result=drafts.compare(v.input);
    if(!result.output)return httpError(res,result.status,result.code,result.detail);
    return send(res,200,'application/json',JSON.stringify({v:1,id:v.id,ok:true,output:result.output}));
   }
   const observing=v.op==='workspace.get'?drafts.begin(v):null;
   const read=v.op==='preview.get'?{scope:previewScope(v.input),invalidated:false}:null;
   // This only coordinates the ephemeral cache. The engine still owns consent,
   // validates the run and scope, and performs (or refuses) the removal.
   const purge=v.op==='evidence.purge'&&v.input.confirm===true&&
    [v.input.project_id,v.input.session_id,v.input.run_id].every(scopeId)?previewScope(v.input):null;
   if(read&&purging.has(read.scope))
    return httpError(res,409,'PREVIEW_PURGE_PENDING','Attendi la conclusione della rimozione prima di riaprire l’anteprima.');
   busy++;
   if(read)reading.add(read);
   if(purge)purging.set(purge,(purging.get(purge)??0)+1);
   try{
    if(v.op==='studio.plan.create'){
     const {project_id,session_id,board_id,round,revision,steps}=v.input;
     // No renderer-controlled engine operation or field can enter this branch.
     let outcome;
     try{outcome=await invokeEngine({v:1,id:v.id,op:'studio',input:{project_id,session_id,
      command:{action:'plan_local',board_id,round,revision,steps,confirm:true}}});}
     catch{throw failure('LOCAL_PLAN_UNCONFIRMED','Salvataggio non confermato. Aggiorna lo studio senza reinviare.');}
     if(outcome?.v===1&&outcome.id===v.id&&outcome.ok===false&&!Object.hasOwn(outcome,'output')&&
        ['STALE_STUDIO','LOCAL_PLAN_SCOPE_CHANGED','LOCAL_PLAN_NOT_AVAILABLE','RUN_ALREADY_ACTIVE','PROJECT_BUSY'].includes(outcome.error?.code)){
      return httpError(res,409,'LOCAL_PLAN_CHANGED','La direzione, lo studio o il piano è cambiato. Aggiorna prima di riprovare.');
     }
     const saved=outcome?.output;
     if(outcome?.v!==1||outcome.id!==v.id||outcome.ok!==true||Object.hasOwn(outcome,'error')||!parsePlain(saved)||
        saved.project_id!==project_id||saved.session_id!==session_id||saved.chosen!==board_id||saved.round!==round||
        saved.revision!==revision+1||saved.state!=='selected'||saved.local_plan_start!==false||saved.step_count!==steps.length)
      throw failure('LOCAL_PLAN_UNCONFIRMED','Salvataggio non confermato. Aggiorna lo studio senza reinviare.');
     return send(res,200,'application/json',JSON.stringify({v:1,id:v.id,ok:true,output:{step_count:saved.step_count}}));
    }
    let reply;
    try{reply=await invokeEngine(v);}catch(error){
     if(purge)invalidatePreviews(purge);
     if(observing)drafts.observe(v,observing,null);
     throw error;
    }
    if(purge&&!refusedPurge(v,reply))invalidatePreviews(purge);
    if(observing)reply=drafts.observe(v,observing,reply);
    if(read&&reply.ok){
     if(read.invalidated||purging.has(read.scope))
      return httpError(res,409,'PREVIEW_EXPIRED','L’anteprima non è più attuale. Riaprila per controllare la versione disponibile.');
     const bundle=previewBundle(reply.output);
     if(!bundle)return httpError(res,422,'PREVIEW_UNAVAILABLE','Anteprima non disponibile nei limiti del render locale.');
     const {prefix,url}=mountPreview(bundle,read.scope);
     return send(res,200,'application/json',JSON.stringify({...reply,output:{
      url,captures:Object.fromEntries([...bundle.caps.keys()].map(v=>[v,prefix+'__capture__/'+v])),warnings:bundle.warnings
     }}));
    }
    return send(res,200,'application/json',JSON.stringify(reply));
   }finally{
    if(read)reading.delete(read);
    if(purge){
     const count=purging.get(purge);
     if(count===1)purging.delete(purge);else purging.set(purge,count-1);
    }
    busy--;
   }
  }catch(e){if(!res.headersSent)httpError(res,e.code==='INPUT_LIMIT'?413:e.code==='INVALID_JSON'?400:503,e.code??'DESKTOP_ERROR',e.code?e.message:'Impossibile completare l’operazione.');else res.end();}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 host='127.0.0.1:'+server.address().port;origin='http://'+host;
 return {origin,url:origin+'/#'+ticket,close:()=>new Promise(resolve=>{drafts.clear();server.closeAllConnections();server.close(resolve);})};
}
