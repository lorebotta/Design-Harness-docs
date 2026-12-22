#!/usr/bin/env node
/** Installed as the npm launcher. No compilation, downloading or telemetry on install or start. */
import {createRequire} from 'node:module';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import fs from 'node:fs';

const t=(italian,english)=>/^it/.test(process.env.DESIGN_HARNESS_LANG||Intl.DateTimeFormat().resolvedOptions().locale)?italian:english;

if(Number(process.versions.node.split('.')[0])!==26){console.error(t('Design Harness Studio richiede Node 26.','Design Harness Studio needs Node 26.'));process.exit(2);}
const require=createRequire(import.meta.url),tag=process.platform+'-'+process.arch;
const version='0.1.0-beta.1';
const flags=process.argv.slice(2);
const setup=flags[0]==='setup'&&flags[1]==='browser';
const setupModes=new Set(['--check','--download','--json','--help','-h']);
const browserHelp='design-harness setup browser [--check | --download] [--json]\n'+t('Verifica Chromium e la sandbox del worker. Senza --download non scarica nulla. --download chiede solo il Chromium Playwright del kit, nella cache utente. Non installa il browser della finestra.','Checks Chromium and the worker’s sandbox. Without --download nothing is downloaded. --download fetches only the kit’s Playwright Chromium, into the user cache. It does not install the window’s browser.');
function die(s){console.error(s);process.exit(2);}
if(setup){
 const opt=flags.slice(2);
 if(new Set(opt).size!==opt.length||opt.some(x=>!setupModes.has(x))||(opt.includes('--check')&&opt.includes('--download')))die(t('Opzioni non valide. ','Invalid options. ')+browserHelp);
 if(opt.includes('--help')||opt.includes('-h')){
  if(opt.includes('--json'))console.log(JSON.stringify({message:browserHelp,download_attempted:false}));
  else console.log(browserHelp);
  process.exit(0);
 }
}
let root;
try{
 const meta=require.resolve('@design-harness-local/'+tag+'/package.json');
 if(require(meta).version!==version)die(t('Versione del pacchetto nativo non corrispondente; reinstalla entrambi gli archivi verificati.','The native package is a different version; reinstall both verified archives.'));
 root=path.dirname(meta);
}catch{die(t('Pacchetto nativo non disponibile per '+tag+'. Installa i due archivi locali della stessa versione per una piattaforma collaudata.','Native package not available for '+tag+'. Install the two local archives of the same version for a tested platform.'));}
const bin=path.join(root,'bin','design-harness'+(process.platform==='win32'?'.exe':''));
const assets=path.join(root,'resources');
const env={...process.env,DESIGN_HARNESS_BIN:bin,DESIGN_HARNESS_RESOURCES:assets,DESIGN_HARNESS_BROWSER_WORKER:path.join(assets,'workers','browser','dist','worker.js')};
// What an agent can call from any folder: the portable command, or npm's own.
const command=['design-harness.cmd','.bin/design-harness.cmd','.bin/design-harness'].map((n,i)=>path.join(root,'..','..',i?'':'..',n)).find(f=>fs.existsSync(f)&&(process.platform!=='win32'||f.endsWith('.cmd')));
if(command)env.DESIGN_HARNESS_COMMAND=command;

const ownedDirectory=(dir)=>{
 const m=fs.lstatSync(dir);
 if(!m.isDirectory()||(process.geteuid&&m.uid!==process.geteuid()))throw Error('UNSAFE_USER_BROWSER_CACHE');
};
function browserCache(){
 const windows=process.platform==='win32',home=windows?env.LOCALAPPDATA:env.HOME;
 if(!home||!path.isAbsolute(home)||process.geteuid?.()===0)throw Error('USER_BROWSER_CACHE_REQUIRED');
 let base=fs.realpathSync(home);
 ownedDirectory(base);
 const segments=windows?['ms-playwright']:process.platform==='darwin'?['Library','Caches','ms-playwright']:['.cache','ms-playwright'];
 const target=path.join(base,...segments);
 // A diagnostic may read an explicit existing browser. Installation never writes to
 // a project path, the package's hermetic cache, or an arbitrary alternate cache.
 const alternate=env.PLAYWRIGHT_BROWSERS_PATH;
 if(alternate&&(!path.isAbsolute(alternate)||path.normalize(alternate)!==target))throw Error('USER_BROWSER_CACHE_OVERRIDE');
 for(const name of segments){
  base=path.join(base,name);
  try{fs.mkdirSync(base,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
  ownedDirectory(base);
  if(fs.realpathSync(base)!==base)throw Error('UNSAFE_USER_BROWSER_CACHE');
 }
 return target;
}
function pinnedInstaller(version){
 const deps=path.join(root,'node_modules'),pw=path.join(deps,'playwright'),cp=path.join(deps,'playwright-core');
 for(const p of [deps,pw,cp])if(fs.realpathSync(p)!==p||!fs.lstatSync(p).isDirectory())throw Error('BROWSER_INSTALLER_NOT_IN_KIT');
 const pkg=(base)=>{
  const p=path.join(base,'package.json');
  if(fs.realpathSync(p)!==p||!fs.lstatSync(p).isFile())throw Error('BROWSER_INSTALLER_NOT_IN_KIT');
  return JSON.parse(fs.readFileSync(p,'utf8'));
 };
 const x=pkg(pw),y=pkg(cp),entry=path.join(pw,'cli.js');
 if(!version||x.name!=='playwright'||x.bin?.playwright!=='cli.js'||x.version!==version||y.name!=='playwright-core'||y.version!==version||
    fs.realpathSync(entry)!==entry||!fs.lstatSync(entry).isFile())throw Error('BROWSER_INSTALLER_NOT_IN_KIT');
 return entry;
}
function downloadEnvironment(){
 // Keep the host's network routing, but never forward credentials, node hooks,
 // npm configuration, browser download host overrides or TLS relaxation.
 const clean={PATH:process.platform==='win32'&&env.SystemRoot?path.join(env.SystemRoot,'System32'):'/usr/bin:/bin',PLAYWRIGHT_SKIP_BROWSER_GC:'1'};
 for(const k of ['HOME','USERPROFILE','LOCALAPPDATA','SystemRoot','SYSTEMROOT'])if(env[k])clean[k]=env[k];
 for(const k of ['HTTPS_PROXY','https_proxy','HTTP_PROXY','http_proxy','ALL_PROXY','all_proxy']){
  if(!env[k])continue;
  let proxy;
  try{proxy=new URL(env[k]);}catch{throw Error('BROWSER_PROXY_NOT_SUPPORTED');}
  if(!['https:','http:','socks:','socks5:','socks5h:','socks4:','socks4a:'].includes(proxy.protocol)||proxy.username||proxy.password||proxy.search||proxy.hash||(proxy.pathname&&proxy.pathname!=='/'))throw Error('BROWSER_PROXY_NOT_SUPPORTED');
  clean[k]=env[k];
 }
 for(const k of ['NO_PROXY','no_proxy'])if(env[k]&&!/[\r\n]/.test(env[k]))clean[k]=env[k];
 return clean;
}
function doctor(runtimeEnv){
 const r=spawnSync(bin,['doctor','--check-browser','--json'],{encoding:'utf8',env:runtimeEnv,cwd:assets,timeout:55_000,maxBuffer:1024*1024,stdio:['ignore','pipe','pipe']});
 if(r.error)return null;
 try{const value=JSON.parse(r.stdout);return value.browser&&typeof value.browser_smoke==='string'?value:null;}catch{return null;}
}
function setupBrowser(){
 const requested=flags.includes('--download'),structured=flags.includes('--json');
 const base={download_requested:requested,download_attempted:false,download_completed:false,verified:false,scope:'worker_headless_chromium',desktop_browser:'unchanged'};
 const result=(code,reason,detail,diagnostic=null,changes={})=>{
  const out={...base,...changes,verdict:code===0?'PASS':'OPEN',reason,detail,browser:diagnostic?.browser??null};
  if(structured)console.log(JSON.stringify(out));
  else console.log(detail+'\n'+t('Il browser della finestra di Design Harness non viene modificato.','The browser used by the Design Harness window is not changed.'));
  process.exitCode=code;
 };
 const before=doctor(env);
 if(!before)return result(3,'BROWSER_DIAGNOSTIC_UNAVAILABLE',t('Il controllo locale non è partito. Verifica che il kit sia completo. Nessun download effettuato.','The local check did not start. Make sure the kit is complete. Nothing was downloaded.'));
 if(before.browser_smoke==='passed')return result(0,'BROWSER_ALREADY_VERIFIED',t('Chromium del worker verificato con la sandbox. Nessun download necessario.','The worker’s Chromium was verified with its sandbox. No download needed.'),before,{verified:true});
 if(!requested)return result(3,'BROWSER_CHECK_OPEN',t('Chromium del worker non verificato. Nessun download effettuato. Se il kit è completo e manca solo Chromium, usa setup browser --download.','The worker’s Chromium is not verified. Nothing was downloaded. If the kit is complete and only Chromium is missing, use setup browser --download.'),before);
 if(before.external_browser_configured)return result(3,'CHROMIUM_OVERRIDE_BLOCKS_SETUP',t('DESIGN_HARNESS_CHROMIUM è impostato: correggi o rimuovi il percorso prima di scaricare. Nessun download effettuato.','DESIGN_HARNESS_CHROMIUM is set: correct or remove the path before downloading. Nothing was downloaded.'),before);
 if(before.browser.candidate==='pinned_cache_candidate')return result(3,'CACHED_BROWSER_NOT_VERIFIED',t('Chromium è già presente ma non ha superato la prova. Controlla librerie e sandbox con doctor --check-browser. Nessuna reinstallazione.','Chromium is already there but did not pass the test. Check libraries and sandbox with doctor --check-browser. Nothing was reinstalled.'),before);
 if(before.browser.candidate!=='pinned_cache_not_found'||before.node_runtime?.supported!==true||before.resources?.worker_dependencies!==true||before.ipc?.browser_request_schema!==true||before.ipc?.browser_response_schema!==true)return result(3,'BROWSER_INSTALL_PREREQUISITE',t('Mancano componenti verificabili del kit oppure Node non è compatibile. Nessun download effettuato.','Parts of the kit that can be verified are missing, or Node is not compatible. Nothing was downloaded.'),before);
 let entry,childEnv,cache;
 try{entry=pinnedInstaller(before.browser.playwright_version);}catch{return result(3,'BROWSER_INSTALLER_NOT_IN_KIT',t('Il programma di installazione Playwright del kit manca o non è della versione prevista. Nessun download effettuato.','The kit’s Playwright installer is missing or is not the expected version. Nothing was downloaded.'),before);}
 try{childEnv=downloadEnvironment();}catch{return result(3,'BROWSER_PROXY_NOT_SUPPORTED',t('Il proxy configurato non può essere usato da questa procedura. Nessun download effettuato.','This procedure cannot use the configured proxy. Nothing was downloaded.'),before);}
 try{cache=browserCache();}catch{return result(3,'USER_BROWSER_CACHE_UNAVAILABLE',t('La cache utente standard non è sicura o scrivibile. Rimuovi eventuali impostazioni Playwright della cache e non usare sudo. Nessun download effettuato.','The standard user cache is not safe or writable. Remove any Playwright cache settings and do not use sudo. Nothing was downloaded.'),before);}
 childEnv.PLAYWRIGHT_BROWSERS_PATH=cache;
 // Fixed argv; especially no --with-deps, chmod, arbitrary package, or shell.
 const fetched=spawnSync(process.execPath,[entry,'install','chromium','--only-shell'],{
  cwd:root,env:childEnv,shell:false,timeout:480_000,
  stdio:structured?['ignore','ignore','ignore']:['ignore','inherit','inherit']
 });
 if(fetched.error||fetched.status!==0)return result(3,'BROWSER_DOWNLOAD_NOT_COMPLETED',t('Download non completato. Verifica connessione, spazio e permessi; non disabilitare la sandbox.','Download not completed. Check connection, space and permissions; do not disable the sandbox.'),before,{download_attempted:true});
 const after=doctor({...env,PLAYWRIGHT_BROWSERS_PATH:cache});
 const changes={download_attempted:true,download_completed:true,verified:after?.browser_smoke==='passed'};
 if(!changes.verified)return result(3,'DOWNLOADED_BROWSER_NOT_VERIFIED',t('Playwright ha terminato, ma Chromium non ha superato la prova locale. Controlla librerie e sandbox con doctor --check-browser.','Playwright finished, but Chromium did not pass the local test. Check libraries and sandbox with doctor --check-browser.'),after,changes);
 return result(0,'DOWNLOADED_BROWSER_VERIFIED',t('Chromium del worker installato e verificato con la sandbox.','The worker’s Chromium was installed and verified with its sandbox.'),after,changes);
}
if(setup){setupBrowser();}else{
 let [cmd,args]=[bin,flags];
 if(args[0]==='desktop'||path.basename(process.argv[1]).replace(/\.cmd$/,'').includes('desktop')){
  cmd=process.execPath;args=[path.join(assets,'apps','desktop','launcher.mjs')];
 }
 const p=spawn(cmd,args,{stdio:'inherit',env,shell:false});
 for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>p.kill(s));
 p.once('error',()=>{console.error(t('Impossibile avviare il componente locale. Verifica piattaforma, installazione e permessi.','The local component could not be started. Check platform, installation and permissions.'));process.exitCode=2;});
 p.once('exit',(code,s)=>{process.exitCode=code??(s==='SIGINT'?130:2);});
}
