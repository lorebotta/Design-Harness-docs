// G3 contract with the native runtime, SQLite and real sandboxed Chromium.
// No Ollama daemon, model, provider process, live site or source-project writes.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const binary=process.env.DESIGN_HARNESS_BIN, chromium=process.env.DESIGN_HARNESS_CHROMIUM;
if(!binary||!chromium||![binary,chromium].every(path.isAbsolute))throw Error('Set absolute DESIGN_HARNESS_BIN and DESIGN_HARNESS_CHROMIUM.');
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'design-harness scope à-'));
const project=path.join(tmp,'Studio locale È con spazi');
const catalog=path.join(project,'catalogo');
const data=path.join(tmp,'vault');
const env={HOME:tmp,PATH:path.dirname(process.execPath),LANG:'C.UTF-8',DESIGN_HARNESS_HOME:data,DESIGN_HARNESS_CHROMIUM:chromium,
 DESIGN_HARNESS_RESOURCES:path.resolve(process.env.DESIGN_HARNESS_RESOURCES||'.')};
const goodName='Disponibilità visibile',entryRoute='/catalogo/',detail='/catalogo/dettaglio/';
const wrap=(body,head='')=>'<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Catalogo ceramiche</title>'+head+'</head><body><main>'+body+'</main></body></html>';
const heading='<h1>Catalogo ceramiche</h1>';
const entry=wrap(heading+'<button id="apri" type="button">Mostra disponibilità</button><p hidden id="esito" role="status" aria-label="Esito disponibilità">'+goodName+'</p><p><a href="'+detail+'">Scheda tornio</a></p>','<link rel="stylesheet" href="/catalogo/stile.css"><script defer src="app.js"></script>');
const files={
 'index.html':wrap('<h1>Origine sentinella indipendente</h1>'),
 'stile.css':'body { color: #a00000 } /* Not the scoped asset. */',
 'altro/index.html':wrap('<h1>Scheda del progetto fratello</h1>'),
 'catalogo/index.html':entry,
 'catalogo/stile.css':'@import "tema/colori.css"; body{font:18px/1.5 system-ui;color:#17221e;background:#fff}button{padding:.75rem}',
 'catalogo/tema/colori.css':'a{color:#23453B}',
 'catalogo/dettaglio/index.html':wrap('<h1>Scheda tornio</h1><p>Prova locale, senza dati reali.</p><a href="/catalogo/">Torna al catalogo</a>'),
 'catalogo/app.js':"document.querySelector('#apri').addEventListener('click',()=>{document.querySelector('#esito').hidden=false})"
};
function run(args,code){
 const r=spawnSync(binary,[...args,'--json'],{encoding:'utf8',env,cwd:tmp,timeout:140000,maxBuffer:2*1024*1024});
 if(r.error)throw r.error;
 const out=JSON.parse(r.stdout);
 assert.equal(r.status,code,JSON.stringify({args,out,stderr:r.stderr}));
 return out;
}
const command=(op,...args)=>[op,'--project',project,'--scope','/catalogo',...args];
try{
 for(const [rel,contents] of Object.entries(files)){
  const name=path.join(project,rel);await fs.mkdir(path.dirname(name),{recursive:true});await fs.writeFile(name,contents);
 }
 const flow=path.join(tmp,'percorso catalogo.json');
 await fs.writeFile(flow,JSON.stringify({route:entryRoute,steps:[
  {action:'click',role:'button',name:'Mostra disponibilità'},
  {action:'expectText',role:'status',name:'Esito disponibilità',value:goodName},
  {action:'click',role:'link',name:'Scheda tornio'},
  {action:'expectURL',value:detail},
  {action:'expectText',role:'heading',name:'Scheda tornio',value:'Scheda tornio'}
 ]}));
 const pass=run(command('verify','--flow',flow,'--no-network'),0);assert.equal(pass.verdict,'PASS');
 const info=run(command('status','--run',pass.run_id),0);assert.equal(info.calls,0);assert.equal(info.verdict,'PASS');
 const report=run(command('report','--run',pass.run_id,'--redact'),0);assert.equal(report.verdict,'PASS');assert.equal(report.redacted,true);
 assert.match(run(['report','--project',catalog,'--run',pass.run_id],2).error,/STATIC_SCOPE_SELECTION_MISMATCH/);
 assert.equal(run(['apply','--project',project,'--run',pass.run_id],2).verdict,'ERROR');
 assert.match(run(command('apply','--run',pass.run_id),2).error,/APPLY_REQUIRES_PASS/);

 // A valid redesign enters the scoped pipeline but model access was not authorized.
 const offline=run(command('redesign','--pr1','--text','Mantieni il catalogo locale e rendi la scheda più facile da trovare.','--no-network'),3);
 assert.equal(run(command('status','--run',offline.run_id),0).calls,0);
 assert.match(JSON.stringify(offline),/MODEL_REQUIRED|NETWORK_ISOLATION_UNVERIFIED/);

 // Even a same-named file *inside* the subtree must not stand in for the outside URI.
 await fs.writeFile(path.join(catalog,'index.html'),entry.replace(detail,'/index.html'));
 const denied=run(command('redesign','--pr1','--text','Non raggiungere le pagine fuori ambito.','--no-network'),3);
 assert.match(JSON.stringify(denied),/STATIC_SCOPE_OPEN/);
 assert.equal(run(command('status','--run',denied.run_id),0).calls,0);
 await fs.writeFile(path.join(catalog,'index.html'),entry);

 // Authored plan mistakes are never silently re-rooted.
 const mismatch=path.join(tmp,'wrong route.json');
 await fs.writeFile(mismatch,JSON.stringify({route:'/',steps:[{action:'expectURL',value:'/'}]}));
 const wrong=run(command('verify','--flow',mismatch,'--no-network'),3);
 assert.match(JSON.stringify(wrong),/STATIC_SCOPE_OPEN/);

 // A browser-time navigation is denied even when it is not discovered by the static reader.
 // If an outside page were actually readable here, the witness assertion would pass.
 const dynamicFlow=path.join(tmp,'browser guard.json');
 await fs.writeFile(dynamicFlow,JSON.stringify({route:entryRoute,steps:[
  {action:'click',role:'button',name:'Apri fuori'},
  {action:'expectText',role:'heading',name:'Origine sentinella indipendente',value:'Origine sentinella indipendente'}
 ]}));
 await fs.writeFile(path.join(catalog,'index.html'),wrap(heading+"<button type=\"button\" onclick=\"location.assign('/index.html')\">Apri fuori</button>"));
 const dynamic=run(command('verify','--flow',dynamicFlow,'--no-network'),3);
 assert.match(JSON.stringify(dynamic),/STATIC_SCOPE_OPEN/);
 assert.equal(run(command('status','--run',dynamic.run_id),0).calls,0);
 await fs.writeFile(path.join(catalog,'index.html'),entry);

 for(const name of ['/catalogo/../altro','//catalogo','/catalogo%2f..','/catalogo/','/.git','/credentials']){
  assert.match(run(['redesign','--project',project,'--scope',name,'--text','controllo'],2).error,/INVALID_STATIC_SCOPE_PATH/);
 }
 const empty=path.join(project,'vuoto');await fs.mkdir(empty);
 assert.match(run(['redesign','--pr1','--project',project,'--scope','/vuoto','--text','controllo'],3).detail,/index.html/);
 if(process.platform!=='win32'){
  await fs.symlink(path.join(project,'altro'),path.join(project,'collegamento'));
  assert.match(run(['redesign','--project',project,'--scope','/collegamento','--text','non leggere alias'],2).error,/STATIC_SCOPE_UNSAFE_DIRECTORY/);
  const externalAsset=path.join(catalog,'fuori.css');await fs.link(path.join(project,'stile.css'),externalAsset);
  await fs.writeFile(path.join(catalog,'index.html'),entry.replace('/catalogo/stile.css','fuori.css'));
  const crossLink=run(command('verify','--flow',flow,'--no-network'),3);
  assert.match(JSON.stringify(crossLink),/STATIC_SCOPE_HARDLINK_UNSUPPORTED/);
  await fs.writeFile(path.join(catalog,'index.html'),entry);
  await fs.unlink(externalAsset);
 }
 for(const [file,original] of Object.entries(files))assert.equal(await fs.readFile(path.join(project,file),'utf8'),original,file);
 console.log(JSON.stringify({scopedVerification:info.verdict,scope:'/catalogo',verifiedOriginalRoute:entryRoute,verifiedDestination:detail,separateSiblingUnchanged:true,sourceBytesUnchanged:true,allowedScriptExecutedOnlyInBrowser:true,relativeAndAbsoluteAssetsObservedInRealChromium:true,providerCalls:info.calls,wrongRouteAndExternalRootReference:'OPEN',browserTimeScopeEscape:'OPEN',traversalAndSymlinkRejected:true,aliasCannotReadScopedRunWithoutFlag:true,redesignWithoutProvider:offline.verdict},null,2));
}finally{await fs.rm(tmp,{recursive:true,force:true});}
