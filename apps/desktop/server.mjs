/** Loopback transport for a single desktop window. The Rust CLI owns all state.
 * Its messages are for developers: the window explains each code in the person's language. */
import http from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';

const assets=new Map([
  ['/',['index.html','text/html']],
  ...['app.js','parts.js'].map(name=>['/'+name,[name,'text/javascript']]),
  ['/style.css',['style.css','text/css']],['/mark.svg',['mark.svg','image/svg+xml']],
  ...['IBMPlexSans_400Regular.ttf','IBMPlexSans_700Bold.ttf'].map(name=>['/fonts/'+name,['fonts/'+name,'font/ttf']])
]);
const operations=new Set(['workspace.get','language.set','provider.status','provider.open','project.create','project.delete','session.create','message.send','settings.update','client_memory.manage','studio','preview.open']);
// Everything the window may ask of the studio. Longer work answers at once and
// is then followed with `get`, so a lost connection never loses the result.
const quick=new Set(['get','picture','choose','reject_all','stop_exploration','restore','deliver']);
const long=new Set(['propose','delegate','realize']);
const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const scopeId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id);
const equal=(s,t)=>{if(typeof s!=='string'||typeof t!=='string')return false;const a=Buffer.from(s),b=Buffer.from(t);return a.length===b.length&&timingSafeEqual(a,b);};
const failure=(code,message)=>Object.assign(new Error(message),{code});
function send(res,status,type,body,extra={}){res.writeHead(status,{'Content-Type':typeof body==='string'?type+'; charset=utf-8':type,'Content-Length':Buffer.byteLength(body),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...extra});res.end(body);}
const httpError=(res,n,code,detail)=>send(res,n,'application/json',JSON.stringify({ok:false,error:{code,detail}}));
async function body(req,limit=96*1024){
  let n=0;const parts=[];
  for await(const chunk of req){n+=chunk.length;if(n>limit)throw failure('INPUT_LIMIT','Request too large.');parts.push(chunk);}
  try{return JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{throw failure('INVALID_JSON','Invalid data.');}
}

export function rpcRequest(executable,envelope,opts={}){
  const command=envelope.input.command?.action;
  // The engine stops its own work first; this only catches an engine that hangs.
  // Its longest work, at the highest effort, may take 9600 seconds.
  const {timeout=long.has(command)?10_800_000:120_000,inputArgs=['ui'],signal}=opts;
  const cap=({picture:45,site:90}[command]??8)*1024*1024;
  return new Promise((resolve,reject)=>{
    const child=spawn(executable,inputArgs,{shell:false,stdio:['pipe','pipe','pipe'],windowsHide:true,cwd:opts.cwd,...(opts.env?{env:opts.env}:{})});
    let size=0,done=false;const chunks=[];
    const finish=(fn,value)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);fn(value);};
    const stop=(code,msg)=>{child.kill();finish(reject,failure(code,msg));};
    const abort=()=>stop('CANCELLED','Request cancelled.');
    const timer=setTimeout(()=>stop('ENGINE_TIMEOUT','The engine did not answer in time.'),timeout);
    signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
    child.on('error',()=>finish(reject,failure('ENGINE_UNAVAILABLE','Engine not available. Install the design-harness binary that matches this version.')));
    child.stdout.on('data',c=>{size+=c.length;if(size>cap)stop('OUTPUT_LIMIT','Answer over the limit.');else chunks.push(c);});
    // Diagnostics may contain prompts, filesystem paths or tokens: never expose or store stderr.
    child.stderr.resume();child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify(envelope)+'\n');
    child.on('close',code=>{
      if(done)return;
      let v;try{v=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return finish(reject,failure('ENGINE_PROTOCOL','Invalid answer from the engine.'));}
      if(v?.v!==1||v.id!==envelope.id||typeof v.ok!=='boolean'||(v.ok&&(code!==0||!plain(v.output)))||(!v.ok&&!plain(v.error)))return finish(reject,failure('ENGINE_PROTOCOL','The engine uses an incompatible protocol.'));
      finish(resolve,v);
    });
  });
}

const mainCSP="default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'";
const previewPermissions='camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=(), payment=(), usb=()';
// The finished page runs its own scripts in an opaque origin: no network, no
// storage, no access to this window, to the engine or to other previews.
const previewCSP=mount=>`sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' ${mount}; img-src data: ${mount}; font-src data: ${mount}; connect-src 'none'; frame-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; media-src 'none'; worker-src 'none'`;
// Links to the outside would replace the page with a browser error.
const stay="<script>addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(a&&!a.getAttribute('href').startsWith('#'))e.preventDefault()},true)</script>";
const fileName=/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,120}$/;
const media=new Set(['text/html','text/css','image/png','image/webp','font/ttf','font/otf']);

export async function startBridge({executable='design-harness',invoke=null}={}){
  const engine=invoke??(r=>rpcRequest(executable,r));
  let ticket=randomBytes(32).toString('base64url'),host='',origin='',busy=0;
  const cookie=randomBytes(32).toString('base64url'),previews=new Map(),jobs=new Map();
  const scope=i=>JSON.stringify([i.project_id,i.session_id]);

  /** Mount one saved version. Only names and types the engine may produce. */
  function mount(files){
    const kept=new Map();
    for(const [name,item] of Object.entries(files??{}))
      if(fileName.test(name)&&media.has(item?.media)&&typeof item.b64==='string')kept.set(name,{media:item.media,bytes:Buffer.from(item.b64,'base64')});
    if(!kept.has('index.html'))throw failure('PREVIEW_UNAVAILABLE','Preview not available.');
    const key=randomBytes(24).toString('base64url');
    while(previews.size>=6)previews.delete(previews.keys().next().value);
    previews.set(key,kept);
    return `/preview/${key}/index.html`;
  }
  async function answer(v){
    const {command}=v.input,key=scope(v.input);
    if(v.op==='preview.open'){
      const {project_id,session_id,run_id}=v.input;
      const reply=await engine({v:1,id:v.id,op:'studio',input:{project_id,session_id,command:{action:'site',run_id}}});
      return reply.ok?{...reply,output:{url:mount(reply.output.files)}}:reply;
    }
    if(v.op==='studio'&&long.has(command.action)){
      if(jobs.get(key)?.running)throw failure('EXPLORATION_RUNNING','Some work is already in progress.');
      const job={action:command.action,running:true,error:null};jobs.set(key,job);
      engine(v).then(r=>{job.error=r.ok?null:r.error;},e=>{job.error={code:e.code??'DESKTOP_ERROR',detail:e.message};}).finally(()=>{job.running=false;});
      return {v:1,id:v.id,ok:true,output:{started:true}};
    }
    const reply=await engine(v);
    if(v.op==='studio'&&command.action==='get'&&reply.ok)return {...reply,output:{...reply.output,job:jobs.get(key)??null}};
    return reply;
  }
  const server=http.createServer({maxHeaderSize:8192,requestTimeout:150_000,headersTimeout:10_000},async(req,res)=>{
    try{
      if(req.headers.host!==host||req.socket.remoteAddress!=='127.0.0.1')return httpError(res,403,'ORIGIN','Origin not allowed.');
      const url=new URL(req.url,origin),path=url.pathname;
      if(url.origin!==origin||url.search)return httpError(res,400,'PATH','Invalid path.');
      if(req.method==='GET'&&assets.has(path)){
        const [file,type]=assets.get(path);
        return send(res,200,type,await readFile(new URL('./public/'+file,import.meta.url)),{'Content-Security-Policy':mainCSP,'X-DNS-Prefetch-Control':'off','X-Frame-Options':'DENY','Cross-Origin-Resource-Policy':'same-origin'});
      }
      const wanted=path.match(/^\/preview\/([A-Za-z0-9_-]{32})\/([^/]+)$/);
      if(req.method==='GET'&&wanted){
        const file=previews.get(wanted[1])?.get(wanted[2]);
        if(!file)return httpError(res,404,'PREVIEW_EXPIRED','Open the preview again.');
        const headers={'Permissions-Policy':previewPermissions,'X-DNS-Prefetch-Control':'off'};
        if(file.media==='text/html')
          return send(res,200,file.media,file.bytes.toString('utf8')+stay,{...headers,'Content-Security-Policy':previewCSP(`${origin}/preview/${wanted[1]}/`)});
        // Sandboxed documents have an opaque origin; allow anonymous fonts, never credentials.
        return send(res,200,file.media,file.bytes,{...headers,...(file.media.startsWith('font/')?{'Access-Control-Allow-Origin':'null'}:{})});
      }
      if(req.method!=='POST'||!['/session','/rpc'].includes(path))return httpError(res,404,'NOT_FOUND','Not found.');
      if(req.headers.origin!==origin||(req.headers['content-type']||'').split(';')[0]!=='application/json')return httpError(res,403,'ORIGIN','Origin not allowed.');
      if(path==='/session'){
        const v=await body(req,512);
        if(!ticket||!equal(v?.ticket,ticket))return httpError(res,403,'SESSION','Start the app again from the launcher.');
        ticket=null;return send(res,200,'application/json','{"ok":true}',{'Set-Cookie':'dh='+cookie+'; HttpOnly; SameSite=Strict; Path=/rpc'});
      }
      if(!equal(req.headers.cookie??'','dh='+cookie))return httpError(res,403,'SESSION','Invalid local session.');
      const v=await body(req);
      if(!plain(v)||v.v!==1||typeof v.id!=='string'||!/^[a-zA-Z0-9-]{1,64}$/.test(v.id)||!operations.has(v.op)||!plain(v.input))return httpError(res,400,'REQUEST','Invalid operation.');
      const {command}=v.input;
      if(v.op==='studio'&&!(plain(command)&&(quick.has(command.action)||long.has(command.action))))return httpError(res,400,'REQUEST','Command not available in the window.');
      if(['studio','preview.open'].includes(v.op)&&!(scopeId(v.input.project_id)&&scopeId(v.input.session_id)))return httpError(res,400,'REQUEST','Invalid project.');
      if(busy>=6)return httpError(res,429,'BUSY','Other operations are in progress.');
      busy++;
      try{return send(res,200,'application/json',JSON.stringify(await answer(v)));}finally{busy--;}
    }catch(e){
      if(res.headersSent)return res.end();
      httpError(res,{INPUT_LIMIT:413,INVALID_JSON:400,EXPLORATION_RUNNING:409}[e.code]??503,e.code??'DESKTOP_ERROR',e.code?e.message:'The operation could not be completed.');
    }
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  host='127.0.0.1:'+server.address().port;origin='http://'+host;
  return {origin,url:origin+'/#'+ticket,close:()=>new Promise(resolve=>{previews.clear();server.closeAllConnections();server.close(resolve);})};
}
