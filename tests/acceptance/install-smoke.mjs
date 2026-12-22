// Offline smoke from a complete, local bundle; no source fallback and no provider.
import assert from 'node:assert/strict';
import {runOwnedInstaller} from './run-owned-installer.mjs';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {spawn,spawnSync} from 'node:child_process';import {pathToFileURL} from 'node:url';import {once} from 'node:events';import {setTimeout as delay} from 'node:timers/promises';
const dist=process.argv[2];if(!dist||!path.isAbsolute(dist))throw Error('Usage: node install-smoke.mjs /absolute/archive-folder');
const tmp=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'design-harness install verifica è '))),prefix=path.join(tmp,'App è'),project=path.join(tmp,'Documenti');
const env={...process.env,PATH:path.dirname(process.execPath)+path.delimiter+process.env.PATH,DESIGN_HARNESS_HOME:path.join(tmp,'dati'),DESIGN_HARNESS_LANG:'it',npm_config_cache:path.join(tmp,'npm-cache')};
for(const name of ['DESIGN_HARNESS_BIN','DESIGN_HARNESS_RESOURCES','DESIGN_HARNESS_BROWSER_WORKER'])delete env[name];
const install=path.join(dist,'local-install.mjs'),launcher=path.join(prefix,'node_modules','.bin','design-harness'),tag=process.platform+'-'+process.arch;
const run=(bin,args,status=0,more={})=>{const r=spawnSync(bin,args,{env:{...env,...more},cwd:tmp,encoding:'utf8',timeout:60000});assert.equal(r.error,undefined);
 assert.equal(r.status,status,JSON.stringify({bin,args,expected:status,got:r.status,out:r.stdout,err:r.stderr}).slice(0,2000));return r.stdout;};
// npm's .cmd shim needs a shell: on Windows start the same launcher with Node.
const app=(args,...rest)=>process.platform==='win32'?run(process.execPath,[path.join(prefix,'node_modules/@design-harness-local/launcher/launcher.mjs'),...args],...rest):run(launcher,args,...rest);
const inst=(action,code=0)=>run(process.execPath,[install,action,'--prefix',prefix],code);
const installKit=(bin,args)=>runOwnedInstaller(bin,args,{cwd:tmp,env});
try{
 await fs.mkdir(project);const p=path.join(project,'locale.txt');await fs.writeFile(p,'Da mantenere');
 if(process.platform==='linux'){
  const command=path.join(dist,'INSTALLA-LINUX.sh');await installKit('/bin/sh',[command,'--prefix',prefix]);run('/bin/sh',[command,'--prefix',prefix],2);
 }else {await installKit(process.execPath,[install,'install','--prefix',prefix]);}
 inst('check');
 assert.equal(JSON.parse(app(['--version'])).version,'0.1.0-beta.1');
 const d=JSON.parse(app(['doctor','--json']));assert.equal(d.worker_compiled,true);assert.equal(d.seed_records,90);assert.equal(d.metered_calls,0);
 assert.equal(d.resources.worker_dependencies,true,'The installed runtime must resolve its own bundled worker dependencies');
 assert.equal(d.browser.playwright_version,'1.65.2');assert.equal(d.browser.axe_version,'4.14.1');assert.equal(d.browser.expected_version,'159.0.8154.6');
 const lib=path.join(prefix,'node_modules','@design-harness-local',tag),res=path.join(lib,'resources');
 for(const f of ['apps/desktop/README.md','apps/desktop/register-linux.mjs','apps/desktop/launcher.mjs','apps/desktop/package-lock.json','knowledge','workers/browser/dist/worker.js','workers/browser/package-lock.json','schemas/v1/browser-worker-response.schema.json','skills','prompts'])await fs.access(path.join(res,f));
 await fs.access(path.join(lib,'node_modules','playwright','cli.js'));await fs.access(path.join(lib,'node_modules','axe-core','LICENSE'));
 for(const mod of ['parse5','entities'])await fs.access(path.join(lib,'node_modules',mod,'package.json'));
 // An absent browser produces OPEN, no download, and leaves the input intact.
 const staticProj=path.join(tmp,'No browser'),flow=path.join(tmp,'flow.json');await fs.mkdir(staticProj);
 const html='<!doctype html><html lang="it"><title>Diagnostica</title><h1>Prova locale</h1></html>';await fs.writeFile(path.join(staticProj,'index.html'),html);
 await fs.writeFile(flow,JSON.stringify({steps:[{action:'expectVisible',role:'heading',name:'Prova locale'}]}));
 const missing=JSON.parse(app(['verify','--project',staticProj,'--flow',flow,'--json'],3,{DESIGN_HARNESS_CHROMIUM:path.join(tmp,'no-such-browser')}));assert.equal(missing.verdict,'OPEN');
 assert.equal(await fs.readFile(path.join(staticProj,'index.html'),'utf8'),html);
 if(process.env.DESIGN_HARNESS_CHROMIUM){
   const smoke=JSON.parse(app(['doctor','--check-browser','--json']));assert.equal(smoke.browser_smoke,'passed',JSON.stringify(smoke.browser));assert.equal(smoke.ipc.browser_roundtrip,true);
   // Boot the installed desktop bridge (including the real HTML parser) and render its actual UI.
   const {startBridge,rpcRequest}=await import(pathToFileURL(path.join(res,'apps/desktop/server.mjs')));
   const {chromium}=await import(pathToFileURL(path.join(lib,'node_modules/playwright/index.mjs')));
   const bridge=await startBridge({invoke:r=>rpcRequest(process.platform==='win32'?path.join(lib,'bin/design-harness.exe'):launcher,r,{env:{...env,DESIGN_HARNESS_RESOURCES:res},cwd:tmp})});
   let browser;
   try{browser=await chromium.launch({executablePath:process.env.DESIGN_HARNESS_CHROMIUM,headless:true,chromiumSandbox:true});
    const page=await browser.newPage({locale:'it-IT'}),origins=new Set();page.on('request',req=>origins.add(new URL(req.url()).origin));
    await page.goto(bridge.url);await page.getByLabel('Indirizzo del sito da rifare').waitFor();await page.getByRole('button',{name:'Crea le proposte'}).waitFor();assert.deepEqual([...origins],[bridge.origin]);
    console.log('Installed desktop shell + bridge + Rust + SQLite rendered in isolated real Chromium. No OS window or provider claim.');
   }finally{await browser?.close();await bridge.close();}
 }
 if(process.platform==='linux'){
  const shortcut=await fs.readFile(path.join(prefix,'Design Harness.desktop'),'utf8');assert.ok(shortcut.includes('Exec="'+path.join(prefix,'node_modules','.bin','design-harness-desktop')+'"'));
  const reg=path.join(res,'apps/desktop/register-linux.mjs'),xdg={XDG_DATA_HOME:path.join(tmp,'xdg')};
  assert.equal(JSON.parse(run(process.execPath,[reg,'install',launcher],0,xdg)).state,'registered');assert.equal(JSON.parse(run(process.execPath,[reg,'remove'],0,xdg)).state,'removed');
 }
 // Added personal file must prevent uninstall, not be deleted.
 const unknown=path.join(prefix,'nota-personale.txt');await fs.writeFile(unknown,'conservare');inst('remove',1);assert.equal(await fs.readFile(unknown,'utf8'),'conservare');await fs.unlink(unknown);
 if(process.platform==='linux'){
  // Interrupt only this isolated installer process group during staging, before activation.
  const c=spawn(process.execPath,[install,'install','--prefix',prefix],{env,cwd:tmp,detached:true,stdio:'ignore'});const done=once(c,'exit');
  try{let staged=false;for(let i=0;i<2000&&c.exitCode===null;i++){if((await fs.readdir(tmp)).some(x=>x.startsWith('.dh-stage-'))){staged=true;break;}await delay(5);}
   assert.ok(staged,'missed the staging window');process.kill(-c.pid,'SIGTERM');await done;
  }finally{if(c.exitCode===null&&c.signalCode===null){process.kill(-c.pid,'SIGKILL');await done;}}
  inst('check');assert.equal(await fs.readFile(p,'utf8'),'Da mantenere');
 }
 await installKit(process.execPath,[install,'install','--prefix',prefix]);inst('check');assert.ok((await fs.readdir(tmp)).some(x=>x.startsWith('.dh-backup-')));
 inst('remove');assert.equal(await fs.readFile(p,'utf8'),'Da mantenere');await assert.rejects(fs.access(prefix));
 console.log('Offline install, native launcher, packaged resources and doctor, optional menu registration, safe update/removal all PASS on '+tag);
}catch(error){
 // A failed assertion must not be masked by removing a fixture while an OS child may still write.
 console.error('Isolated failed smoke fixture retained:',tmp);throw error;
}
await fs.rm(tmp,{recursive:true,force:false});
