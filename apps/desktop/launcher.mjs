#!/usr/bin/env node
import {spawn} from 'node:child_process';
import {access,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {tmpdir} from 'node:os';
import {delimiter,isAbsolute,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {startBridge} from './server.mjs';
const t=(italian,english)=>/^it/.test(process.env.DESIGN_HARNESS_LANG||Intl.DateTimeFormat().resolvedOptions().locale)?italian:english;
export async function findBrowser(env=process.env,platform=process.platform){
 const paths=platform==='darwin'?['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Chromium.app/Contents/MacOS/Chromium','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']:platform==='win32'?[env.PROGRAMFILES,env['PROGRAMFILES(X86)'],env.LOCALAPPDATA].filter(Boolean).flatMap(d=>[join(d,'Microsoft','Edge','Application','msedge.exe'),join(d,'Google','Chrome','Application','chrome.exe')]):(env.PATH??'').split(delimiter).filter(isAbsolute).flatMap(d=>['chromium','chromium-browser','google-chrome','microsoft-edge'].map(n=>join(d,n)));
 for(const p of (env.DESIGN_HARNESS_BROWSER?[env.DESIGN_HARNESS_BROWSER]:paths)){if(!isAbsolute(p))continue;try{await access(p,constants.X_OK);return p;}catch{}}
 throw Error(t('Per la finestra desktop installa Chromium, Chrome o Edge, oppure imposta DESIGN_HARNESS_BROWSER sul suo eseguibile.','For the desktop window install Chromium, Chrome or Edge, or set DESIGN_HARNESS_BROWSER to its executable.'));
}
export async function launch(){
 const browser=await findBrowser(),profile=await mkdtemp(join(tmpdir(),'design-harness-window-'));
 let bridge, child,stop=false;
 async function close(){if(stop)return;stop=true;child?.kill();if(bridge)await bridge.close();await rm(profile,{recursive:true,force:true}).catch(()=>{});}
 process.once('SIGINT',close);process.once('SIGTERM',close);
 try{
  bridge=await startBridge({executable:process.env.DESIGN_HARNESS_BIN||'design-harness'});
  // Keep the one-use bootstrap secret off the process command line, terminal and logs.
  const gate=join(profile,'launch.html');await writeFile(gate,'<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="refresh" content="0;url='+bridge.url+'"><title>Design Harness</title>',{mode:0o600,flag:'wx'});
  child=spawn(browser,['--user-data-dir='+profile,'--app='+pathToFileURL(gate).href,'--no-first-run','--disable-sync','--disable-extensions','--disable-background-networking','--disable-component-update','--no-default-browser-check','--window-size=1380,900'],{stdio:'ignore',shell:false});
  const exit=await new Promise((res,rej)=>{child.once('error',rej);child.once('close',res);});
  if(exit!==0 && !stop)throw Error(t('La finestra desktop non si è aperta. Avvia il programma in una sessione grafica con il sandbox del browser attivo.','The desktop window did not open. Start the program in a graphical session with the browser sandbox on.'));
 }finally{await close();process.off('SIGINT',close);process.off('SIGTERM',close);}
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))launch().catch(e=>{console.error(e.message);process.exitCode=1;});
