// Offline setup regression: real archived platform install and real Chromium (if
// configured), then one supervised downloader fixture in the disposable install.
// Never contact a download host, provider, account or the Ollama port.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const [dist,overlayFlag,overlay]=process.argv.slice(2);
if(!dist||!path.isAbsolute(dist)||((overlayFlag||overlay)&&(overlayFlag!=='--test-overlay-launcher'||!overlay||!path.isAbsolute(overlay))))throw Error('Usage: node setup-browser.mjs /absolute/archive-folder [--test-overlay-launcher /absolute/launcher.mjs]');
if(process.platform!=='linux'||process.geteuid?.()===0)throw Error('Run the Linux beta test as a standard user.');
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'design-harness setup è '));
const prefix=path.join(tmp,'App è'),user=path.join(tmp,'user'),marker=path.join(tmp,'download-called.json');
const lib=path.join(prefix,'node_modules','@design-harness-local','linux-x64');
const app=path.join(prefix,'node_modules','@design-harness-local','launcher','launcher.mjs');
const launcher=path.join(prefix,'node_modules','.bin','design-harness');
const cli=path.join(lib,'node_modules','playwright','cli.js');
const env={...process.env,PATH:path.dirname(process.execPath)+path.delimiter+process.env.PATH,HOME:user,DESIGN_HARNESS_HOME:path.join(tmp,'data'),npm_config_cache:path.join(tmp,'npm-cache')};
for(const name of ['DESIGN_HARNESS_BIN','DESIGN_HARNESS_RESOURCES','DESIGN_HARNESS_BROWSER_WORKER','DESIGN_HARNESS_CHROMIUM','PLAYWRIGHT_BROWSERS_PATH','NODE_OPTIONS','NODE_PATH'])delete env[name];
const run=(bin,args,status=0,m={},json=false)=>{
 const r=spawnSync(bin,args,{env:{...env,...m},cwd:tmp,encoding:'utf8',timeout:85_000});
 assert.equal(r.error,undefined);
 assert.equal(r.status,status,JSON.stringify({bin,args,expected:status,got:r.status,out:r.stdout,err:r.stderr}).slice(0,2400));
 return json?JSON.parse(r.stdout):r.stdout;
};
const setup=(args=[],status=0,s={})=>run(launcher,['setup','browser',...args,'--json'],status,s,true);
const absent=(p)=>assert.rejects(fs.access(p),{code:'ENOENT'});
try{
 await fs.mkdir(user);
 const install=path.join(dist,'local-install.mjs');
 run(process.execPath,[install,'install','--prefix',prefix]);
 run(process.execPath,[install,'check','--prefix',prefix]);
 // An intentionally mixed-label qualification is available for testing a launcher
 // source change against a previously built and checksum-verified native archive.
 if(overlay){await fs.copyFile(overlay,app);await fs.chmod(app,0o755);}
 await fs.access(cli);
 // The guard is installed *before* exercising any setup path. It records only fixed
 // argv, the temp cache, absence of untrusted overrides, and exits without networking.
 const guard='const fs=require("node:fs");fs.writeFileSync('+JSON.stringify(marker)+',JSON.stringify({args:process.argv.slice(2),cache:process.env.PLAYWRIGHT_BROWSERS_PATH,customHost:process.env.PLAYWRIGHT_DOWNLOAD_HOST||null,nodePath:process.env.NODE_PATH||null,gc:process.env.PLAYWRIGHT_SKIP_BROWSER_GC}));process.exit(0);\n';
 const original=path.join(tmp,'shipped-playwright-cli.js');
 await fs.rename(cli,original);
 await fs.writeFile(cli,guard);
 const help=setup(['--help']);
 assert.match(help.message,/--download/);
 assert.equal(help.download_attempted,false);
 const missing=setup([],3);
 const explicit=setup(['--check'],3);
 for(const d of [missing,explicit]){
   assert.equal(d.download_attempted,false);assert.equal(d.verified,false);assert.equal(d.desktop_browser,'unchanged');
 }
 await absent(marker);
 const noInstaller=path.join(tmp,'test-guard-playwright-cli.js');
 await fs.rename(cli,noInstaller);
 try{
  const result=setup(['--download'],3);
  assert.equal(result.reason,'BROWSER_INSTALLER_NOT_IN_KIT');assert.equal(result.download_attempted,false);
 }finally{await fs.rename(noInstaller,cli);}
 await absent(marker);await absent(path.join(user,'.cache'));
 const override=path.join(tmp,'override-bad');
 const wrongOverride=setup(['--download'],3,{DESIGN_HARNESS_CHROMIUM:override});
 assert.equal(wrongOverride.reason,'CHROMIUM_OVERRIDE_BLOCKS_SETUP');assert.equal(wrongOverride.download_attempted,false);
 const outOfScope=setup(['--download'],3,{PLAYWRIGHT_BROWSERS_PATH:path.join(tmp,'other-owner-cache')});
 assert.equal(outOfScope.reason,'USER_BROWSER_CACHE_UNAVAILABLE');assert.equal(outOfScope.download_attempted,false);
 await absent(path.join(tmp,'other-owner-cache'));
 await absent(marker);
 const invoked=setup(['--download'],3,{PLAYWRIGHT_DOWNLOAD_HOST:'https://invalid.invalid',NODE_PATH:path.join(tmp,'not-a-node-path')});
 const seen=JSON.parse(await fs.readFile(marker,'utf8'));
 assert.deepEqual(seen.args,['install','chromium','--only-shell']);
 assert.equal(seen.cache,path.join(await fs.realpath(user),'.cache','ms-playwright'));
 assert.equal(seen.customHost,null);assert.equal(seen.nodePath,null);assert.equal(seen.gc,'1');
 assert.equal(invoked.download_attempted,true);assert.equal(invoked.download_completed,true);assert.equal(invoked.verified,false);
 assert.equal(invoked.reason,'DOWNLOADED_BROWSER_NOT_VERIFIED');
 await fs.unlink(marker);
 let real=false;
 if(process.env.DESIGN_HARNESS_CHROMIUM){
  const u={DESIGN_HARNESS_CHROMIUM:process.env.DESIGN_HARNESS_CHROMIUM};
  for(const args of [[],['--download']]){
   const ready=setup(args,0,u);
   assert.equal(ready.verified,true);assert.equal(ready.download_attempted,false);
   assert.equal(ready.browser.receipt.synthetic,true);
   assert.match(ready.browser.receipt.png_sha256,/^[a-f0-9]{64}$/);
   assert.equal(ready.browser.sandbox,'headless_smoke_passed');
  }
  await absent(marker);real=true;
 }
 console.log(JSON.stringify({offlineOnly:true,layout:overlay?'archived native platform with tested launcher source overlay':'unmodified installed archive launcher',helpNoDownload:true,missingNoDownload:true,missingInstallerNoDownload:true,nonDefaultCacheRefused:true,downloadArgumentsViaStub:seen.args,downloadCompletedButProbeOpen:true,compatibleChromiumVerifiedWithoutDownload:real,networkDownloadTested:false}));
}finally{await fs.rm(tmp,{recursive:true,force:true})}
