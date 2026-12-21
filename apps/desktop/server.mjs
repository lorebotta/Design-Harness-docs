/** Loopback transport for a single desktop window. The Rust CLI owns all state. */
import http from 'node:http';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {knownPath,previewBundle} from './preview.mjs';
import {captures,captureFiles} from './public/published/catalog.js';
const publishedImages=captureFiles(captures);
export const matchesCapture=(bytes,entry)=>bytes.length===entry.bytes&&createHash('sha256').update(bytes).digest('hex')===entry.sha256;
const assets = new Map([
  ...['catalog.js','view.js','query.js','published.css'].map(name=>['/published/'+name,['published/'+name,name.endsWith('.css')?'text/css':'text/javascript']]),
  ...Array.from(publishedImages,([name,entry])=>['/published/'+name,['published/'+name,'image/png',entry]]),
  ['/', ['index.html','text/html']], ['/clipboard.js',['clipboard.js','text/javascript']], ['/app.js',['app.js','text/javascript']],
  ['/style.css',['style.css','text/css']], ['/mark.svg',['mark.svg','image/svg+xml']],
  ['/studio.css',['studio.css','text/css']],
  ['/gallery.css',['gallery.css','text/css']], ['/gallery.js',['gallery.js','text/javascript']],
  ['/library.js',['library.js','text/javascript']],
  ['/client-memory.js',['client-memory.js','text/javascript']], ['/client-memory.css',['client-memory.css','text/css']],
  ...['IBMPlexSans_400Regular.ttf','IBMPlexSans_700Bold.ttf','Lora_400Regular.ttf'].map(name=>['/fonts/'+name,['fonts/'+name,'font/ttf']])
]);
const operations = new Set(['workspace.get','project.create','session.create','message.send','candidate.select','candidate.reject_all','history.restore','settings.update','run.cancel','preview.get','version.apply','version.undo','journal.resume','version.export','evidence.purge']);
const studioActions = new Set(['get','picture','favorite','note','reject_all','choose','research','survey','inspect_material','accept_material','explore','stop_exploration','observe','capture','compare','diagnose','restore']);
const imageLimits = new Map([['picture',45],['inspect_material',24],['capture',24],['compare',45]]);
operations.add('studio');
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
export async function startBridge({executable='design-harness',invoke=null}={}) {
 const invokeEngine=invoke??(r=>rpcRequest(executable,r));
 let ticket=randomBytes(32).toString('base64url'),cookie=randomBytes(32).toString('base64url'),host='',origin='',busy=0;
 const previews=new Map();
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
   busy++;
   try{
    const reply=await invokeEngine(v);
    if(v.op==='preview.get'&&reply.ok){
     const bundle=previewBundle(reply.output);
     if(!bundle)return httpError(res,422,'PREVIEW_UNAVAILABLE','Anteprima non disponibile nei limiti del render locale.');
     const key=randomBytes(24).toString('base64url'), mount='/preview/'+key+'/';
     while(previews.size>=12)previews.delete(previews.keys().next().value);
     previews.set(key,{...bundle,scope:JSON.stringify([v.input.project_id,v.input.session_id])});
     return send(res,200,'application/json',JSON.stringify({...reply,output:{
      url:bundle.html?mount+'index.html':null, captures:Object.fromEntries([...bundle.caps.keys()].map(v=>[v,mount+'__capture__/'+v])),warnings:bundle.warnings
     }}));
    }
    if(v.op==='evidence.purge'&&reply.ok){const scope=JSON.stringify([v.input.project_id,v.input.session_id]);for(const [key,b] of previews)if(b.scope===scope)previews.delete(key);}
    return send(res,200,'application/json',JSON.stringify(reply));
   }finally{busy--;}
  }catch(e){if(!res.headersSent)httpError(res,e.code==='INPUT_LIMIT'?413:e.code==='INVALID_JSON'?400:503,e.code??'DESKTOP_ERROR',e.code?e.message:'Impossibile completare l’operazione.');else res.end();}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 host='127.0.0.1:'+server.address().port;origin='http://'+host;
 return {origin,url:origin+'/#'+ticket,close:()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);})};
}
