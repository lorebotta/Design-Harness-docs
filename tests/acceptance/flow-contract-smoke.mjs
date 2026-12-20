// Run against a trusted debug/release build or the installed offline kit.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const binary = process.env.DESIGN_HARNESS_BIN;
if (!binary || !path.isAbsolute(binary)) throw Error('Set DESIGN_HARNESS_BIN to an absolute trusted executable');
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dh-flow-contract-'));
const project = path.join(dir, 'project');
const html = '<!doctype html><html lang="it"><meta charset="utf-8"><title>Flusso sintetico</title><link rel="stylesheet" href="style.css"><main><h1>Flusso sintetico</h1><p>Prova locale senza dati reali.</p><button type="button">Conferma esempio</button><p role="status" aria-label="Esito esempio">In attesa</p></main><script src="flow.js"></script></html>';
const js = 'document.querySelector("button").addEventListener("click",()=>{document.querySelector("[role=status]").textContent="Esempio confermato";});';
const css = 'body{font:18px system-ui;color:#172135;background:#fff;margin:3rem}button{font:inherit;padding:12px;color:#172135;background:#f2f5fa;border:2px solid #172135}';
const steps = [
  {action:'click',role:'button',name:'Conferma esempio'},
  {action:'expectText',role:'status',name:'Esito esempio',value:'Esempio confermato'},
];
const env = {
  ...process.env,
  DESIGN_HARNESS_HOME:path.join(dir,'state'),
  PATH:path.dirname(process.execPath)+path.delimiter+process.env.PATH,
};
function run(args, expected, extra = {}) {
  const result = spawnSync(binary, args, {env:{...env,...extra},encoding:'utf8',timeout:120_000,maxBuffer:2*1024*1024});
  if (result.error) throw result.error;
  const output = JSON.parse(result.stdout);
  assert.equal(result.status,expected,JSON.stringify({command:args[0],verdict:output.verdict,reason:output.report?.reason,code:result.status}));
  return {output, raw: result.stdout+result.stderr};
}
function calls(id) {
  return run(['status','--run',id,'--project',project,'--json'],0).output.calls;
}
async function unchanged() {
  assert.deepEqual((await fs.readdir(project)).sort(),['flow.js','index.html','style.css']);
  for (const [file,original] of Object.entries({'flow.js':js,'index.html':html,'style.css':css})) {
    assert.equal(await fs.readFile(path.join(project,file),'utf8'),original);
  }
}
try {
  await fs.mkdir(project);
  for (const [file,contents] of Object.entries({'flow.js':js,'index.html':html,'style.css':css})) {
    await fs.writeFile(path.join(project,file),contents);
  }
  const plan=path.join(dir,'plan.json'), marker=path.join(dir,'worker-started'), stub=path.join(dir,'worker-stub.mjs');
  await fs.writeFile(stub,`import {writeFileSync} from 'node:fs'; writeFileSync(${JSON.stringify(marker)},'started');`);
  const forbidden='PRIVATE_FIXTURE_NAME_5D4C40C5';
  await fs.writeFile(plan,JSON.stringify({steps:[steps[0],{...steps[1],role:'meter',name:forbidden}]}));
  const args=['verify','--project',project,'--flow',plan,'--offline','--json'];
  const invalid=run(args,3,{DESIGN_HARNESS_BROWSER_WORKER:stub});
  assert.equal(invalid.output.verdict,'OPEN');
  assert.equal(invalid.output.report.reason,'OPEN: FLOW_CONTRACT_INVALID: step=2 field=role category=UNSUPPORTED_ROLE');
  assert.equal(invalid.output.report.applied,false);
  assert.ok(!invalid.raw.includes(forbidden));
  await assert.rejects(fs.access(marker),{code:'ENOENT'});
  assert.equal(calls(invalid.output.run_id),0);
  await unchanged();

  if (!process.argv.includes('--negative-only')) {
    await fs.writeFile(plan,JSON.stringify({steps}));
    const valid=run(args,0).output;
    assert.equal(valid.verdict,'PASS');
    assert.equal(valid.report.applied,false);
    assert.equal(calls(valid.run_id),0);
    await unchanged();
  }
  console.log(JSON.stringify({unsupported_role:'OPEN before worker',positive_real_browser:process.argv.includes('--negative-only')?'not requested':'PASS',provider_calls:0,source_unchanged:true}));
} finally {
  await fs.rm(dir,{recursive:true,force:true});
}
