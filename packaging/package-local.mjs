#!/usr/bin/env node
/** Assemble offline, machine-local prerelease archives. Never invokes publish or hosted services. */
import {cp,mkdir,readFile,writeFile,mkdtemp,readdir,lstat,chmod,rm,realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const base=fileURLToPath(new URL('../',import.meta.url));
const args=process.argv.slice(2);
const crossWin=args.length===5&&args[4]==='--cross-windows-x64'&&process.platform==='linux';
if((args.length!==4&&!crossWin)||args[0]!=='--binary'||args[2]!=='--out'){console.error('Usage: node packaging/package-local.mjs --binary <native-release-binary> --out <new-directory> [--cross-windows-x64]');process.exit(2);}
const binary=await realpath(args[1]),out=path.resolve(args[3]),tag=crossWin?'win32-x64':process.platform+'-'+process.arch,pkgOS=tag.split('-')[0],pkgArch=tag.split('-')[1],ver='0.1.0-beta.1';
if(!['linux-x64','darwin-x64','darwin-arm64','win32-x64'].includes(tag))throw Error('Unsupported host; cross-building never certifies native execution');
if(!(await lstat(binary)).isFile())throw Error('Provide a native binary built on this host');
const bs=await readFile(binary);
if(tag==='linux-x64'&&(bs.readUInt32BE(0)!==0x7f454c46||bs[4]!==2||bs.readUInt16LE(18)!==62))throw Error('Expected native x86-64 ELF');
if(tag==='win32-x64'){
 const off=bs.length>=64?bs.readUInt32LE(60):0;
 if(bs[0]!==77||bs[1]!==90||off<64||off+26>bs.length||bs.readUInt32LE(off)!==0x4550||bs.readUInt16LE(off+4)!==0x8664||bs.readUInt16LE(off+24)!==0x20b||(bs.readUInt16LE(off+22)&0x2002)!==2)throw Error('Expected AMD64 PE32+ executable, not an ELF, library, or unrelated target');
}
const based=await realpath(base);
if(out===based||out.startsWith(based+path.sep))throw Error('Place private release output outside the checkout');
await mkdir(out,{recursive:false,mode:0o700});
const stage=await mkdtemp(path.join(os.tmpdir(),'design-harness-package-')),app=path.join(stage,'main'),plat=path.join(stage,'platform'),resources=path.join(plat,'resources');
const sha=x=>createHash('sha256').update(x).digest('hex');
const json=(p,x)=>writeFile(p,JSON.stringify(x,null,2)+'\n');
const copy=async(src,dest)=>{await mkdir(path.dirname(dest),{recursive:true});await cp(src,dest,{recursive:true,errorOnExist:true,force:false,filter:async(f)=>{if((await lstat(f)).isSymbolicLink())throw Error('Refusing to package a symlink: '+path.basename(f));return !['node_modules','.git','.DS_Store'].includes(path.basename(f));}});};
const pack=dir=>{const r=spawnSync(process.platform==='win32'?'npm.cmd':'npm',['pack','--json','--offline','--ignore-scripts','--pack-destination',out],{cwd:dir,shell:false,encoding:'utf8'});if(r.status!==0)throw Error('Local npm packing failed: '+r.stderr.slice(0,1000));return JSON.parse(r.stdout)[0].filename;};
try{
 await mkdir(app);await mkdir(plat);await mkdir(resources);
 const binName=pkgOS==='win32'?'design-harness.exe':'design-harness';await copy(binary,path.join(plat,'bin',binName));await chmod(path.join(plat,'bin',binName),0o755);
 for(const d of ['knowledge','schemas','skills','prompts','docs','assets'])await copy(path.join(base,d),path.join(resources,d));
 for(const f of ['README.md','BOARD-RUNTIME-NOTICE.md','published-captures.json'])await copy(path.join(base,'packaging',f),path.join(resources,'packaging',f));
 const desktopRoot=path.join(base,'apps','desktop');
 const desktopFiles=(await readdir(desktopRoot,{withFileTypes:true})).filter(d=>d.isFile()&&d.name.endsWith('.mjs')).map(d=>d.name);
 for(const f of [...desktopFiles,'package.json','package-lock.json','README.md','THIRD_PARTY_NOTICES.md','public'])await copy(path.join(desktopRoot,f),path.join(resources,'apps','desktop',f));
 for(const f of ['dist','package.json','package-lock.json'])await copy(path.join(base,'workers','browser',f),path.join(resources,'workers','browser',f));
 await copy(path.join(base,'LICENSE-CODE'),path.join(plat,'LICENSE-CODE'));await copy(path.join(base,'LICENSE-CODE'),path.join(app,'LICENSE-CODE'));
 await copy(path.join(base,'packaging','README.md'),path.join(app,'README.md'));
 const wpath=path.join(base,'workers','browser'),worker=JSON.parse(await readFile(path.join(wpath,'package.json'),'utf8'));
 for(const mod of ['axe-core','playwright','playwright-core'])await copy(path.join(wpath,'node_modules',mod),path.join(plat,'node_modules',mod));
 const desktopPkg=JSON.parse(await readFile(path.join(desktopRoot,'package.json'),'utf8'));
 const desktopLock=JSON.parse(await readFile(path.join(desktopRoot,'package-lock.json'),'utf8'));
 for(const [mod,expected] of [['parse5','8.0.0'],['entities','6.0.1']]){
   const from=path.join(desktopRoot,'node_modules',mod);
   if(desktopLock.packages['node_modules/'+mod]?.version!==expected||JSON.parse(await readFile(path.join(from,'package.json'),'utf8')).version!==expected)throw Error('Desktop dependency did not match the reviewed local lock: '+mod);
   await copy(from,path.join(plat,'node_modules',mod));
 }
 // The renderer runs under a Node permission grant scoped to workers/boards.
 // Its physical dependency directory MUST be inside that root (no symlinks or hoisting).
 const boardsRoot=path.join(base,'workers','boards'), boardDest=path.join(resources,'workers','boards');
 const bindingByTag={'linux-x64':'canvas-linux-x64-gnu','darwin-x64':'canvas-darwin-x64','darwin-arm64':'canvas-darwin-arm64','win32-x64':'canvas-win32-x64-msvc'};
 const nativeBinding='@napi-rs/'+bindingByTag[tag], boardLock=JSON.parse(await readFile(path.join(boardsRoot,'package-lock.json'),'utf8'));
 if(pkgOS==='linux'&&!process.report.getReport().header.glibcVersionRuntime)throw Error('Only the reviewed glibc Linux x64 board runtime is supported');
 const approved=['@napi-rs/canvas','harfbuzzjs','zod'];
 const declared=Object.keys(boardLock.packages[''].dependencies).sort().join();
 if(declared!==approved.slice().sort().join())throw Error('Review changed board dependency set before packaging');
 // Node refuses to type-strip a .ts entry anywhere underneath an installed node_modules.
 // Compile from reviewed source using the exact local, locked compiler; no scripts/network.
 const tsc=path.join(boardsRoot,'node_modules','typescript'), tsLock=boardLock.packages['node_modules/typescript'];
 if(!tsLock||JSON.parse(await readFile(path.join(tsc,'package.json'),'utf8')).version!==tsLock.version)throw Error('Missing locked board TypeScript compiler');
 const compile=spawnSync(process.execPath,[path.join(tsc,'bin/tsc'),'-p',path.join(boardsRoot,'tsconfig.json'),'--noEmit','false','--rewriteRelativeImportExtensions','--outDir',path.join(boardDest,'dist')],{cwd:boardsRoot,stdio:'inherit'});
 if(compile.error||compile.status!==0)throw Error('Board compositor did not compile');
 for(const f of ['README.md','package.json','package-lock.json'])await copy(path.join(boardsRoot,f),path.join(boardDest,f));
 for(const mod of [...approved,nativeBinding]){
   const depdir=crossWin && mod===nativeBinding && process.env.DESIGN_HARNESS_BOARDS_TARGET_DEPS ? await realpath(process.env.DESIGN_HARNESS_BOARDS_TARGET_DEPS) : path.join(boardsRoot,'node_modules');
   const src=path.join(depdir,mod), pkg=JSON.parse(await readFile(path.join(src,'package.json'),'utf8'));
   const locked=boardLock.packages['node_modules/'+mod];
   if(!locked||pkg.name!==mod||pkg.version!==locked.version)throw Error('Board dependency does not match the reviewed lock: '+mod);
   if(mod===nativeBinding && (!pkg.os?.includes(pkgOS)||!pkg.cpu?.includes(pkgArch)))throw Error('Incorrect native canvas target: '+mod);
   await copy(src,path.join(boardDest,'node_modules',mod));
 }
 // Offline handoff helper only; never bundle a live consumer-provider test runner.
 await copy(path.join(base,'tools','study.mjs'),path.join(resources,'tools','study.mjs'));
 // Agent scripts and grammar only. Never copy models, virtualenvs or provider clients.
 for(const f of ['README.md','infer.py','models.json','qwen3-vl.json','board.gbnf','comparison.gbnf','direction.gbnf'])await copy(path.join(base,'workers','local',f),path.join(resources,'workers','local',f));
 const deps={...worker.dependencies,...desktopPkg.dependencies};
 const platformName='@design-harness-local/'+tag;
 await json(path.join(plat,'package.json'),{name:platformName,version:ver,private:true,os:[pkgOS],cpu:[pkgArch],engines:{node:'>=26 <27'},files:['bin','resources/**','resources/workers/boards/node_modules/**','LICENSE-CODE'],description:'Local, unpublished Design Harness runtime for '+tag,dependencies:deps,bundleDependencies:Object.keys(deps)});
 const inventory=spawnSync(process.env.PYTHON||'python3',[path.join(base,'packaging','sbom.py'),'--platform-root',plat,'--binary',binary,'--host',tag,...(crossWin?['--target-triple','x86_64-pc-windows-gnu']:[])],{cwd:base,stdio:'inherit',shell:false});
 if(inventory.error||inventory.status!==0)throw Error('Missing verified SBOM or license material. No package will be accepted.');
 await copy(path.join(base,'packaging','launcher.mjs'),path.join(app,'launcher.mjs'));await chmod(path.join(app,'launcher.mjs'),0o755);
 const desktop=path.join(app,'desktop.mjs');await writeFile(desktop,"#!/usr/bin/env node\nprocess.argv.splice(2,0,'desktop');\nawait import('./launcher.mjs');\n");await chmod(desktop,0o755);
 await json(path.join(app,'package.json'),{name:'@design-harness-local/launcher',version:ver,private:true,type:'module',description:'Private local beta archive',engines:{node:'>=26 <27'},bin:{'design-harness':'launcher.mjs','design-harness-desktop':'desktop.mjs'},optionalDependencies:{[platformName]:ver},license:'UNLICENSED'});
 const pf=pack(plat),mf=pack(app);const names=[pf,mf];
 await copy(path.join(base,'packaging','local-install.mjs'),path.join(out,'local-install.mjs'));names.push('local-install.mjs');
 for(const f of ['README.md','BOARD-RUNTIME-NOTICE.md']){await copy(path.join(base,'packaging',f),path.join(out,f));names.push(f);}
 await copy(path.join(base,'packaging','LEGGIMI.md'),path.join(out,'LEGGIMI.md'));names.push('LEGGIMI.md');
 for(const f of ['SBOM.cdx.json','THIRD-PARTY-NOTICES.txt']){await copy(path.join(resources,f),path.join(out,f));names.push(f);}
 if(pkgOS==='linux'){await copy(path.join(base,'packaging','INSTALLA-LINUX.sh'),path.join(out,'INSTALLA-LINUX.sh'));await chmod(path.join(out,'INSTALLA-LINUX.sh'),0o755);names.push('INSTALLA-LINUX.sh');}
 const sums=[];for(const f of names)sums.push(sha(await readFile(path.join(out,f)))+'  '+f);
 await writeFile(path.join(out,'SHA256SUMS'),sums.join('\n')+'\n');
 console.log(JSON.stringify({version:ver,native:tag,cross_compiled:crossWin,native_execution_verified:false,binary:sha(bs),archives:[pf,mf],checksums:sums,unpublished:true}));
}finally{await rm(stage,{recursive:true,force:true});}
