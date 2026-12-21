// Narrow CLI boundary; no Studio vault, browser, inference or network.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const bin=process.env.DESIGN_HARNESS_BIN;
assert.ok(bin && path.isAbsolute(bin),'Point DESIGN_HARNESS_BIN at the exact trusted build.');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'design-harness-budget-guidance-'));
const profile=path.join(root,'unopened-profile');
const env={HOME:root,DESIGN_HARNESS_HOME:profile,PATH:'',LANG:'C.UTF-8',TZ:'UTC'};
if(process.platform==='win32'){
 env.USERPROFILE=root;
 env.SystemRoot=process.env.SystemRoot;
}
const command=(...args)=>{
 const out=spawnSync(bin,args,{cwd:root,env,encoding:'utf8',timeout:5000,windowsHide:true});
 assert.ifError(out.error);
 assert.equal(out.signal,null);
 assert.equal(fs.existsSync(profile),false,'The guidance must not open a project or allocate work.');
 return out;
};
const code='FINAL_SECONDS_REQUIRE_PR1_DESIGN';
try {
 // Omit the brief and use a nonexistent project. Rejection must occur *before*
 // looking up the project or initiating any phase, even on a future configured PC.
 const args=['--final-seconds','50','--project',path.join(root,'nonexistent')];
 for(const cmd of ['create','redesign','verify']){
  const out=command(cmd,...args,'--json');
  assert.equal(out.status,2);
  assert.equal(out.stderr,'');
  assert.deepEqual(JSON.parse(out.stdout),{ok:false,verdict:'ERROR',error:code});
 }
 console.log('Unchanged early rejection and JSON contract: 3/3.');
 const failures=[];
 for(const cmd of ['create','redesign']){
  const out=command(cmd,...args);
  assert.equal(out.status,2);
  assert.equal(out.stdout,'');
  assert.ok(out.stderr.includes(code));
  if(!out.stderr.includes('--max-minutes N') || !out.stderr.includes('scadenza separata'))failures.push(cmd);
 }
 const help=command('--help');
 assert.equal(help.status,0);
 assert.equal(help.stderr,'');
 assert.ok(help.stdout.includes('con --pr1') && help.stdout.includes('--final-seconds N'));
 if(!help.stdout.includes('--max-minutes N') || !help.stdout.includes('scadenza separata'))failures.push('--help');
 assert.deepEqual(failures,[],'Studio guidance must name the supported cap and the separate verification deadline.');
 console.log('Actionable Studio guidance: 3/3.');
}finally{
 // Own empty inspection directory only. If a regression creates a profile,
 // leave it in place for investigation instead of recursively removing it.
 if(fs.readdirSync(root).length===0)fs.rmdirSync(root);
}
