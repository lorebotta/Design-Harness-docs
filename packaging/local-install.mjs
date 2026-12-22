#!/usr/bin/env node
/** Explicit user-space installer: only own an empty or verified managed directory.
 * Staging and rollback stay on the selected filesystem. Project/user data is never removed.
 */
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import os from 'node:os';
import path from 'node:path';
const here=fileURLToPath(new URL('.',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const [_node,_entry,op,flag,raw,...rest]=process.argv;
if(!['install','remove','check'].includes(op)||flag!=='--prefix'||!raw||rest.length){console.error('Usage: node local-install.mjs install|check|remove --prefix <dedicated-directory>');process.exit(2);}
const prefix=path.resolve(raw),parent=path.dirname(prefix),tag=process.platform+'-'+process.arch,marker='.design-harness-install.json';
if(prefix===parent||prefix===os.homedir()||prefix===process.cwd()||raw.startsWith('-')||/[\x00-\x1f]/.test(prefix))throw Error('Use a dedicated installation directory, not root, home or working directory');
if(Number(process.versions.node.split('.')[0])!==26)throw Error('Use Node 26 LTS: studio composition needs its network permissions.');
const exists=async p=>{try{return await fs.lstat(p);}catch(e){if(e.code==='ENOENT')return null;throw e;}};
const isdir=await exists(prefix);
if(isdir?.isSymbolicLink()||(isdir&&!isdir.isDirectory()))throw Error('Refusing to replace links or non-directories');
async function inventory(root){
 const rows=[];
 async function visit(rel){for(const e of (await fs.readdir(path.join(root,rel),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name,'en'))){
  const k=rel?rel+'/'+e.name:e.name;if(k===marker)continue;const p=path.join(root,k);
  if(e.isDirectory()){rows.push([k,'dir']);await visit(k);}
  else if(e.isSymbolicLink()){const dest=await fs.readlink(p),abs=path.resolve(path.dirname(p),dest);
   if(path.isAbsolute(dest)||!abs.startsWith(root+path.sep))throw Error('Unsafe installed link');rows.push([k,'link',dest]);}
  else if(e.isFile())rows.push([k,'file',sha(await fs.readFile(p))]);else throw Error('Unsupported file in installation');
 }}await visit('');return rows;
}
async function inspect(){
 if(!isdir)return null;
 const marks=await exists(path.join(prefix,marker));if(!marks){if((await fs.readdir(prefix)).length===0)return null;throw Error('Not a managed installation: nothing changed');}
 if(!marks.isFile()||marks.isSymbolicLink())throw Error('Invalid install receipt');
 const d=JSON.parse(await fs.readFile(path.join(prefix,marker),'utf8'));
 if(d.format!==1||d.prefix!==prefix||d.platform!==tag||!Array.isArray(d.files)||JSON.stringify(await inventory(prefix))!==JSON.stringify(d.files))throw Error('Installed files have changed; nothing removed. Choose a new directory.');
 return d;
}
const old=await inspect();
if(op==='check'){if(!old)throw Error('No managed installation');console.log('Verified '+old.files.length+' installed paths; projects are separate.');process.exit(0);}
if(op==='remove'){
 if(!old)throw Error('No managed installation to remove');
 // Detach before the final comparison: a thread adding an ordinary path below the
 // public prefix cannot make a new user-created file part of our recursive removal.
 const quarantine=await fs.mkdtemp(path.join(parent,'.dh-uninstall-')),candidate=path.join(quarantine,'installation');
 await fs.rename(prefix,candidate);
 if(JSON.stringify(await inventory(candidate))!==JSON.stringify(old.files)){
   if(!await exists(prefix))await fs.rename(candidate,prefix);
   throw Error('Concurrent changes; preserved the installation. Nothing was removed.');
 }
 await fs.rm(candidate,{recursive:true,force:false});await fs.rmdir(quarantine);console.log('Removed unchanged installation files only. Projects and history are untouched.');process.exit(0);
}
const sums=await fs.readFile(path.join(here,'SHA256SUMS'),'utf8'),packages=[];
for(const line of sums.trim().split('\n')){
 const m=/^([0-9a-f]{64})  ([A-Za-z0-9@._-]+)$/.exec(line);if(!m)throw Error('Invalid checksum manifest');
 const file=path.join(here,m[2]);if(sha(await fs.readFile(file))!==m[1])throw Error('Package checksum mismatch: '+m[2]);
 if(m[2].endsWith('.tgz'))packages.push(file);
}
if(packages.length!==2||!packages.some(p=>path.basename(p).includes(tag)))throw Error('Matching launcher and native archives are required');
await fs.mkdir(parent,{recursive:true});
if(await fs.realpath(parent)!==parent)throw Error('Use a canonical installation parent, not a symlink');
const stage=await fs.mkdtemp(path.join(parent,'.dh-stage-'));let previous;
try{
 await fs.writeFile(path.join(stage,'package.json'),'{"name":"design-harness-private-install","version":"0.0.0","private":true,"description":"No global changes"}\n');
// Node refuses npm.cmd without a shell: on Windows run npm's own script.
 const npm=process.platform==='win32'?[process.execPath,path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js')]:['npm'];
 const proc=spawnSync(npm[0],[...npm.slice(1),'install','--prefix',stage,'--offline','--ignore-scripts','--no-audit','--no-fund','--no-save','--package-lock=false',...packages],{stdio:'inherit',shell:false});
 if(proc.error||proc.status!==0)throw Error('Offline install failed; previous version unchanged');
 const launch=path.join(stage,'node_modules','@design-harness-local','launcher','launcher.mjs');
 const smoke=spawnSync(process.execPath,[launch,'--version'],{encoding:'utf8',timeout:15000});
 let nativeVersion;try{nativeVersion=JSON.parse(smoke.stdout).version;}catch{}
 if(smoke.status!==0||nativeVersion!=='0.1.0-beta.1')throw Error('Native launcher smoke failed before activation');
 if(process.platform==='linux'){
  const exe=path.join(prefix,'node_modules','.bin','design-harness-desktop');
  const quoted='"'+exe.replace(/([\\\x22\`$])/g,'\\$1').replace(/%/g,'%%')+'"';
  await fs.writeFile(path.join(stage,'Design Harness.desktop'),'[Desktop Entry]\nType=Application\nName=Design Harness\nComment=Create and compare interfaces locally\nTerminal=false\nCategories=Development;Graphics;\nExec='+quoted+'\n',{mode:0o755});
 }
 const files=await inventory(stage);await fs.writeFile(path.join(stage,marker),JSON.stringify({format:1,prefix,platform:tag,files})+'\n',{mode:0o600});
 // Preserve concurrent changes made during extraction. A previous version is always
 // retained locally, with its receipt, before the new directory is activated.
 if(isdir){await inspect();previous=await fs.mkdtemp(path.join(parent,'.dh-backup-'));await fs.rename(prefix,path.join(previous,'old'));}
 try{await fs.rename(stage,prefix);}catch(e){if(previous)await fs.rename(path.join(previous,'old'),prefix);throw e;}
 console.log('Installed at '+prefix+'. Run '+path.join(prefix,'node_modules','.bin','design-harness-desktop')+' or open its desktop shortcut.');if(previous)console.log('Previous installation kept for rollback: '+path.join(previous,'old'));
}finally{await fs.rm(stage,{recursive:true,force:true});}
