#!/usr/bin/env node
/** Register only a menu entry/icon for an *installed* engine. No root install. */
import {createHash} from 'node:crypto';
import {access,chmod,lstat,mkdir,readFile,realpath,rename,unlink,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {homedir} from 'node:os';
import {dirname,isAbsolute,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const sha=x=>createHash('sha256').update(x).digest('hex');
const exists=async p=>{try{return await lstat(p)}catch(e){if(e.code==='ENOENT')return null;throw e;}};
async function safeDir(base,sub){let p=base;for(const c of sub){p=join(p,c);let st=await exists(p);if(!st){await mkdir(p,{mode:0o700});st=await lstat(p);}if(!st.isDirectory()||st.isSymbolicLink())throw Error('Percorso di installazione non sicuro.');}return p;}
const quoteExec=s=>'"'+s.replaceAll('%','%%').replace(/["`$\\]/g,m=>'\\'+m)+'"';
async function unchanged(file,hash){const st=await exists(file);if(!st)return 'missing';if(!st.isFile()||st.isSymbolicLink()||st.size>1024*1024)return 'changed';return sha(await readFile(file))===hash?'unchanged':'changed';}
export async function register({action='install',base=process.env.XDG_DATA_HOME||join(homedir(),'.local','share'),binary=null}={}){
 if(!isAbsolute(base))throw Error('XDG_DATA_HOME deve essere assoluto.');
 await mkdir(base,{recursive:true,mode:0o700});base=await realpath(base);
 const manifestDir=await safeDir(base,['design-harness-desktop']),apps=await safeDir(base,['applications']),icons=await safeDir(base,['icons','hicolor','scalable','apps']);
 const manifestPath=join(manifestDir,'menu-entry-v1.json'),m=await exists(manifestPath),targets=[join(icons,'design-harness-desktop.svg'),join(apps,'design-harness-desktop.desktop')];
 if(m&&(!m.isFile()||m.isSymbolicLink()||m.size>16384))throw Error('Manifest locale non valido; nessun file modificato.');
 let old=null;if(m){old=JSON.parse(await readFile(manifestPath,'utf8'));if(old.v!==1||!Array.isArray(old.hashes)||old.hashes.length!==2||!old.hashes.every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))throw Error('Manifest non riconosciuto.');}
 if(action==='remove'){
  if(!old)return {state:'not-installed',preserved:[]};
  const preserved=[];for(let i=0;i<targets.length;i++){const state=await unchanged(targets[i],old.hashes[i]);if(state==='unchanged')await unlink(targets[i]);else if(state==='changed')preserved.push(i===1?'menu':'icon');}
  if(!preserved.length)await unlink(manifestPath);return {state:preserved.length?'modified-files-preserved':'removed',preserved};
 }
 if(action!=='install'||!binary||!isAbsolute(binary)||/[\x00-\x1f]/.test(binary))throw Error('Indica un eseguibile design-harness già installato con percorso assoluto.');
 const executable=await realpath(binary);await access(executable,constants.X_OK);if(!(await lstat(executable)).isFile()||/[\x00-\x1f]/.test(executable))throw Error('Motore non valido.');
 const contents=[await readFile(new URL('./public/mark.svg',import.meta.url)),Buffer.from('[Desktop Entry]\nType=Application\nName=Design Harness\nGenericName=Interface design studio\nGenericName[it]=Studio di progettazione interfacce\nComment=Create and compare interfaces in conversation\nComment[it]=Crea e confronta interfacce conversando\nExec='+quoteExec(executable)+' desktop\nIcon=design-harness-desktop\nTerminal=false\nCategories=Development;Graphics;\nStartupNotify=true\n')];
 // Fail before writes when a file belongs to the user or has been modified.
 const states=await Promise.all(targets.map((t,i)=>unchanged(t,old?.hashes[i]||'')));
 if(states.some(s=>s==='changed'))throw Error('Voce o icona esistente modificata: nessun file sovrascritto.');
 const hashes=contents.map(sha);if(old&&hashes.every((h,i)=>h===old.hashes[i]&&states[i]==='unchanged'))return {state:'unchanged'};
 // Install/update using strictly named staging files + exclusive writes. Never delete unrelated files.
 for(let i=0;i<targets.length;i++){if(states[i]==='unchanged'&&hashes[i]===old.hashes[i])continue;
  const temp=targets[i]+'.new-'+process.pid;await writeFile(temp,contents[i],{flag:'wx',mode:0o600});await chmod(temp,0o644);
  try{const current=await unchanged(targets[i],old?.hashes[i]||'');if(current!==states[i])throw Error('File modificato durante la registrazione.');await rename(temp,targets[i]);}finally{await unlink(temp).catch(()=>{});}
 }
 const temp=manifestPath+'.new-'+process.pid;await writeFile(temp,JSON.stringify({v:1,hashes})+'\n',{flag:'wx',mode:0o600});await rename(temp,manifestPath);
 return {state:'registered'};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))register({action:process.argv[2]||'install',binary:process.argv[3]}).then(r=>console.log(JSON.stringify(r)),e=>{console.error(e.message);process.exitCode=1;});
