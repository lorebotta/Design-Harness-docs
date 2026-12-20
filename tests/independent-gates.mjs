// Independent native CLI/desktop RPC contract smoke using only temporary, fictional files.
// No local or remote model calls. Set DESIGN_HARNESS_BIN to a reviewed native build.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const binary = process.env.DESIGN_HARNESS_BIN;
if (!binary || !path.isAbsolute(binary)) throw Error('Set DESIGN_HARNESS_BIN to a trusted native binary');
const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dh-gates-'));
const project = path.join(base, 'Progetto di verifica è');
const home = path.join(base, 'private');
const entry = path.join(project, 'index.html');
const original = '<!doctype html><html lang="it"><title>Agenda di esempio</title><p>Appuntamento fittizio</p></html>\n';
const env = {...process.env, DESIGN_HARNESS_HOME:home};
const checks = [];
function cmd(args,input,expected) {
 const result = spawnSync(binary,args,{cwd:project,input,env,encoding:'utf8',timeout:30_000,maxBuffer:2*1024*1024});
 if (result.error) throw result.error;
 const value = JSON.parse(result.stdout);
 assert.equal(result.status,expected,JSON.stringify(value));
 return value;
}
function rpc(op,input={}) {return cmd(['ui'],JSON.stringify({v:1,id:'independent-gates',op,input}),0);}
function ok(reply) {assert.equal(reply.ok,true,JSON.stringify(reply));return reply.output;}
try {
 await fs.mkdir(project);
 await fs.writeFile(entry,original);
 assert.equal(ok(rpc('workspace.get')).projects.length,0);
 const project_id = ok(rpc('project.create',{name:'Prova locale',path:project})).project_id;
 const session_id = ok(rpc('session.create',{project_id,title:'Unico caso fittizio'})).session_id;
 const otherId = ok(rpc('session.create',{project_id,title:'Altra sessione'})).session_id;
 const ctx={project_id,session_id};
 assert.equal(ok(rpc('workspace.get',ctx)).session_id,session_id);
 checks.push('native workspace context and session persistence');

 const research=cmd(['research','--session',session_id,'--text','Trovare il prossimo servizio fotografico','--offline','--json'],undefined,0);
 assert.equal(research.verdict,'INFO');
 const rid=research.run_id;
 const run={...ctx,run_id:rid};
 const context=ok(rpc('workspace.get',ctx));
 assert.equal(context.run.id,rid);
 assert.equal(context.run.can_apply,false);
 assert.equal(context.run.can_purge,true);
 assert.equal(cmd(['status','--run',rid,'--json'],undefined,0).calls,0);
 const denied=cmd(['apply','--run',rid,'--json'],undefined,2);
 assert.equal(denied.verdict,'ERROR');
 const applyReason=denied.error;
 assert.equal(rpc('version.apply',run).ok,false);
 assert.equal(await fs.readFile(entry,'utf8'),original);
 checks.push('research is INFO, zero model invocations, never writable through either interface');

 assert.equal(rpc('evidence.purge',{...run,confirm:false}).error.code,'CONFIRM_REQUIRED');
 assert.equal(rpc('evidence.purge',{...run,session_id:otherId,confirm:true}).error.code,'RUN_SCOPE');
 const receipt=ok(rpc('evidence.purge',{...run,confirm:true}));
 assert.equal(receipt.status,'finished');
 assert.equal(ok(rpc('workspace.get',ctx)).run.can_purge,false);
 assert.deepEqual(cmd(['purge','--run',rid,'--confirm','--json'],undefined,0),receipt);
 assert.equal(await fs.readFile(entry,'utf8'),original);
 checks.push('purge confirmation and session scope; receipt idempotent and project untouched');

 const capped=cmd(['create','--pr1','--session',otherId,'--no-network','--max-minutes','0','--text','Apri un appuntamento fittizio','--json'],undefined,3);
 assert.equal(capped.verdict,'OPEN');
 assert.equal(cmd(['status','--run',capped.run_id,'--json'],undefined,0).calls,0);
 assert.equal(await fs.readFile(entry,'utf8'),original);
 checks.push('zero-time run stays OPEN without provider or source edits');
 console.log(JSON.stringify({checks,applyReason,platform:process.platform,arch:process.arch,
   claim:'native CLI and desktop RPC only; no provider, browser, release installer, or account exercised'}));
} finally { await fs.rm(base,{recursive:true,force:true}); }
