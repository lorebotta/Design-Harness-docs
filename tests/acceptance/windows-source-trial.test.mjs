import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import * as trialCommands from '../../tools/start-studio-windows.mjs';
const {sourceTrial}=trialCommands;

// The orchestration and filesystem are real; cargo, npm and the Windows GUI are NOT run.
function put(path, data) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, data); }
function trial(t, controls = {}) {
  const base = mkdtempSync(join(tmpdir(), 'prova Caffè [1] '));
  t.after(() => rmSync(base, { recursive: true, force: true })); // Only this test's new fixture.
  const source = join(base, 'sorgente à parte'), local = join(base, 'Dati locali');
  const npm = join(base, 'strumenti vari', 'npm-cli.js'), node = join(base, 'strumenti vari', 'node.exe');
  const incumbent = join(local, 'studio-dev', 'debug', 'design-harness.exe');
  const oldBuild = join(local, 'Intermedi precedenti');
  const oldIntermediate = join(oldBuild, 'compile.txt');
  put(incumbent, 'NON TOCCARE'); put(oldIntermediate, 'INTERMEDIO ESISTENTE'); put(npm, 'fixture npm');
  for (const dir of ['apps/desktop','workers/boards','workers/browser']) put(join(source, dir, 'package-lock.json'), '{}');
  put(join(source, 'rust-toolchain.toml'), '[toolchain]\nchannel = "1.100.1"\n');
  put(join(source, 'apps/desktop/launcher.mjs'), '// local launcher fixture, never executed');
  put(join(source, 'knowledge/manifest.json'), '{}');
  const calls = [];
  const run = (program, args, { cwd, env }) => {
    calls.push({ program, args, env }); const n = calls.length;
    assert.equal(cwd, source); assert.equal(env.design_harness_bin, undefined);
    if (controls.fail === n) throw Error(`fixture errore ${n}`);
    if (n === 1 && controls.checkIntermediates) {
      const privateBuild = join(dirname(env.CARGO_TARGET_DIR), 'intermedi');
      assert.deepEqual(Object.keys(env).filter(key => key.toUpperCase() === 'CARGO_BUILD_BUILD_DIR'), ['CARGO_BUILD_BUILD_DIR']);
      assert.equal(env.CARGO_BUILD_BUILD_DIR, privateBuild);
      put(join(privateBuild, 'compile.txt'), 'nuovo intermedio fittizio');
    }
    if (n === 1 && !controls.noExe) put(env.DESIGN_HARNESS_BIN, 'fake binary; never executed');
    if (n === 1 && controls.lateDependency) put(join(source, 'apps/desktop/node_modules/incumbent'), 'NON TOCCARE');
    if (n === 1 && controls.otherWorker) put(join(source, 'workers/browser/dist/incumbent'), 'NON TOCCARE');
    if (n === 5 && !controls.noWorker) put(join(source, 'workers/browser/dist/worker.js'), 'fixture worker');
    if (n === 6 && !controls.noProfile) put(join(env.DESIGN_HARNESS_HOME,'test-profile.txt'),'simulated project data');
    if (n === 6 && controls.changedOnClose) put(env.DESIGN_HARNESS_BIN,'different benign fixture bytes');
  };
  return { source, local, calls, incumbent, oldIntermediate, npm, node, go: () => sourceTrial({ source, local, npm, node,
    env: { DESIGN_HARNESS_HOME: dirname(incumbent), design_harness_bin: incumbent, CARGO_TARGET_DIR: dirname(incumbent),
      cargo_build_Build_Dir: oldBuild, CARGO_BUILD_BUILD_DIR: oldBuild },
    allowRegistry: controls.allowRegistry, run, log: () => {} }) };
}
function receipt(s) { return join(dirname(s.calls[0].env.CARGO_TARGET_DIR), 'prova-riuscita.json'); }
for (const allowRegistry of [false, true]) test(`sequenza completa: registri ${allowRegistry}`, t => {
  const s = trial(t, { allowRegistry }); s.go();
  const [cargo, desktop, boards, browser, worker, launch] = s.calls;
  assert.deepEqual(cargo.args,['run','1.100.1-x86_64-pc-windows-msvc','cargo','build','--locked', ...(allowRegistry ? [] : ['--offline'])]);
  assert.equal(cargo.program, 'rustup.exe');
  for (const [actual, prefix] of [[desktop,'apps/desktop'],[boards,'workers/boards'],[browser,'workers/browser']]) {
    assert.equal(actual.program, s.node); assert.deepEqual(actual.args, [s.npm,'--prefix',prefix,'ci','--ignore-scripts','--no-audit','--no-fund','--include=dev','--include=optional',...(allowRegistry ? [] : ['--offline'])]);
  }
  assert.equal(worker.program, s.node); assert.deepEqual(worker.args,[s.npm,'--prefix','workers/browser','--ignore-scripts','run','build']);
  const trialRoot = dirname(receipt(s)); assert.match(relative(s.local,trialRoot),/^DesignHarness-prova-[a-zA-Z0-9]+$/);
  assert.equal(launch.env.DESIGN_HARNESS_HOME,join(trialRoot,'profilo')); assert.equal(launch.program,join(trialRoot,'build','debug','design-harness.exe'));
  assert.deepEqual(launch.args,['desktop']); assert.equal(s.calls.length,6);
  const saved=JSON.parse(readFileSync(receipt(s),'utf8'));
  assert.equal(saved.version,2);assert.equal(saved.source,s.source);
  assert.equal(saved.binary_sha256,createHash('sha256').update(readFileSync(launch.program)).digest('hex'));
  for(const key of ['source_directory','trial_directory','profile_directory'])assert.match(saved[key].ino,/^[1-9][0-9]*$/);
  assert.equal(readFileSync(s.incumbent,'utf8'),'NON TOCCARE');
});
for (const fail of [1,2,3,4,5,6]) test(`arresto alla fase ${fail}`, t => {
  const s = trial(t, { fail }); assert.throws(s.go, new RegExp(`fixture errore ${fail}`)); assert.equal(s.calls.length,fail);
  assert.equal(existsSync(receipt(s)),false); assert.equal(readFileSync(s.incumbent,'utf8'),'NON TOCCARE');
});
for (const skip of ['noExe','noWorker']) test(`artefatto mancante: ${skip}`, t => {
  const s = trial(t,{[skip]:true}); assert.throws(s.go,/eseguibile nella nuova cartella|Worker compilato assente/);
  assert.equal(s.calls.length,skip==='noExe'?1:5); assert.equal(existsSync(receipt(s)),false);
});
for (const path of ['apps/desktop/node_modules','workers/boards/node_modules','workers/browser/node_modules','workers/browser/dist']) test(`protegge ${path}`, t => {
  const s = trial(t); const sentinel=join(s.source,path,'esistente.txt'); put(sentinel,'NON TOCCARE');
  assert.throws(s.go,/Copia non nuova/); assert.equal(s.calls.length,0); assert.deepEqual(readdirSync(s.local),['Intermedi precedenti','studio-dev']);assert.equal(readFileSync(sentinel,'utf8'),'NON TOCCARE');
});

for (const [option,rel] of [['lateDependency','apps/desktop/node_modules/incumbent'], ['otherWorker','workers/browser/dist/incumbent']]) test(`rifiuta il contenuto comparso durante la build: ${option}`, t => {
  const s = trial(t,{[option]:true}); assert.throws(s.go); assert.equal(s.calls.length,1);
  assert.equal(readFileSync(join(s.source,rel),'utf8'),'NON TOCCARE'); assert.equal(existsSync(receipt(s)),false);
});
test('rifiuta un progetto JS collegato a una directory esterna', t => {
  const s=trial(t), directory=join(s.source,'apps/desktop'), external=join(dirname(s.source),'esterno');
  put(join(external,'package-lock.json'),'{}'); rmSync(directory,{recursive:true}); symlinkSync(external,directory,'junction');
  assert.throws(s.go,/collegamento o una junction/); assert.equal(s.calls.length,0); assert.deepEqual(readdirSync(external),['package-lock.json']);
});

test('isola gli intermedi Cargo senza toccare la vecchia cartella', t => {
  const s = trial(t, { checkIntermediates: true }); s.go();
  const privateBuild = join(dirname(receipt(s)), 'intermedi');
  assert.equal(readFileSync(join(privateBuild, 'compile.txt'),'utf8'),'nuovo intermedio fittizio');
  assert.equal(readFileSync(s.oldIntermediate,'utf8'),'INTERMEDIO ESISTENTE');
});

test('guida il riavvio dalla stessa prova via normale ingresso, non con eseguibile arbitrario', () => {
  const docs = readFileSync(new URL('../../docs/studio.md', import.meta.url), 'utf8');
  const preparation = docs.split('## Dalla richiesta alla prima tavola')[0];
  const reopen = [...preparation.matchAll(/```powershell\r?\n([^]*?)```/g)].map(([, script]) => script)
    .find(script => script.includes('--riapri-prova'));
  assert.ok(reopen, 'esempio PowerShell di riapertura assente');
  assert.match(reopen, /npm\.cmd --prefix apps\/desktop run studio:prova-windows -- --riapri-prova "\$prova"/);
  assert.doesNotMatch(reopen, /[\u2018-\u201f]|DESIGN_HARNESS_BIN.*desktop/u);
  assert.match(preparation,/versione 1.*non.*verific/i);
  assert.match(preparation,/non verifica i contenuti del profilo, il codice JavaScript, il worker o il commit/);
});

function reopenFixture(t){
  assert.equal(typeof trialCommands.windowsSourceAction,'function','missing guarded reopen entry');
  const s=trial(t);s.go();
  const trialRoot=dirname(receipt(s)), launched=[];
  const opts={source:s.source,local:s.local,npm:s.npm,node:s.node,
   host:{platform:'win32',arch:'x64',nodeVersion:'26.15.1'},
   env:{design_harness_bin:s.incumbent,DESIGN_HARNESS_HOME:dirname(s.incumbent)},
   run:(program,args,scope)=>launched.push({program,args,scope}),log:()=>{}};
  const go=(args=['--riapri-prova',trialRoot],patch={})=>trialCommands.windowsSourceAction(args,{...opts,...patch});
  return {s,trialRoot,launched,go};
}
const exe=f=>join(f.trialRoot,'build','debug','design-harness.exe');
const profile=f=>join(f.trialRoot,'profilo');

test('existing CLI dispatcher reopens only the attested local exe and same synthetic profile without a build or registry',t=>{
  const f=reopenFixture(t),saved=readFileSync(receipt(f.s));f.go();
  assert.equal(f.launched.length,1);
  const [{program,args,scope}]=f.launched;
  assert.equal(program,exe(f));assert.deepEqual(args,['desktop']);assert.equal(scope.cwd,f.s.source);
  assert.equal(scope.env.DESIGN_HARNESS_RESOURCES,f.s.source);assert.equal(scope.env.DESIGN_HARNESS_HOME,profile(f));
  assert.equal(scope.env.DESIGN_HARNESS_BIN,exe(f));assert.equal(scope.env.design_harness_bin,undefined);
  assert.deepEqual(readFileSync(receipt(f.s)),saved);
  assert.equal(readFileSync(join(profile(f),'test-profile.txt'),'utf8'),'simulated project data');
});

test('same pathname but different harmless bytes is never dispatched; old v1 receipt is preserved without upgrading',t=>{
  const f=reopenFixture(t),saved=readFileSync(receipt(f.s));writeFileSync(exe(f),'replacement benign fixture');
  assert.throws(f.go,/eseguibile.*diverso|impronta.*corrisponde/i);
  assert.deepEqual(f.launched,[]);assert.deepEqual(readFileSync(receipt(f.s)),saved);
  const old=JSON.stringify({version:1,source:f.s.source});writeFileSync(receipt(f.s),old);
  assert.throws(f.go,/versione 1|attestare/i);
  assert.equal(readFileSync(receipt(f.s),'utf8'),old);assert.deepEqual(f.launched,[]);
});

test('no invocation when checkout, trial or profile loses its identity or is redirected outside the owner trial',t=>{
  for(const targetOf of [f=>f.s.source,f=>f.trialRoot,profile]){
    const f=reopenFixture(t),target=targetOf(f),moved=target+'-prior';
    renameSync(target,moved);mkdirSync(target);
    if(target===f.trialRoot)writeFileSync(receipt(f.s),readFileSync(join(moved,'prova-riuscita.json')));
    assert.throws(f.go);assert.deepEqual(f.launched,[]);
  }
  for(const leafOf of [f=>f.trialRoot,profile,exe,f=>receipt(f.s)]){
    const f=reopenFixture(t),leaf=leafOf(f),moved=leaf+'-prior';renameSync(leaf,moved);
    symlinkSync(moved,leaf,leaf.endsWith('.exe')||leaf.endsWith('.json')?'file':'junction');
    assert.throws(f.go);assert.deepEqual(f.launched,[]);
  }
});

test('no launch on missing/malformed receipt, unsafe path, unexpected argument, wrong host, or absent profile',t=>{
  const f=reopenFixture(t),where=f.trialRoot;
  for(const args of [['--riapri-prova','relative'],['--riapri-prova',dirname(where)],
     ['--riapri-prova',f.s.source],['--riapri-prova'],['--riapri-prova',where,'--consenti-registri']]){
    assert.throws(()=>f.go(args));assert.deepEqual(f.launched,[]);
  }
  for(const host of [{platform:'linux',arch:'x64',nodeVersion:'26.0.0'},{platform:'win32',arch:'x64',nodeVersion:'24.0.0'},
    {platform:'win32',arch:'arm64',nodeVersion:'26.0.0'}]){
    assert.throws(()=>f.go(undefined,{host}),/Windows x64 con Node 26 x64/);
    assert.deepEqual(f.launched,[]);
  }
  const receiptPath=receipt(f.s),original=readFileSync(receiptPath,'utf8');
  for(const contents of ['garbage','null',JSON.stringify({...JSON.parse(original),script:'extra'})]){
    writeFileSync(receiptPath,contents);assert.throws(f.go);assert.deepEqual(f.launched,[]);
  }
  writeFileSync(receiptPath,original);rmSync(profile(f),{recursive:true});assert.throws(f.go);assert.deepEqual(f.launched,[]);
});

test('a replaced binary on first close cannot be declared the one that was initially opened',t=>{
  const s=trial(t,{changedOnClose:true});
  assert.throws(s.go,/eseguibile.*cambiat/i);
  assert.equal(s.calls.length,6);assert.equal(existsSync(receipt(s)),false);
});

test('closing a first trial without a saved profile creates no reopen receipt',t=>{
  const s=trial(t,{noProfile:true});s.go();
  assert.equal(s.calls.length,6);assert.equal(existsSync(receipt(s)),false);
});


const trialLauncher=f=>join(f.s.source,'apps','desktop','launcher.mjs');
const trialManifest=f=>join(f.s.source,'knowledge','manifest.json');
const trialWorker=f=>join(f.s.source,'workers','browser','dist','worker.js');
function retainReopenState(f){
 const paths=[receipt(f.s),exe(f),join(profile(f),'test-profile.txt')];
 const bytes=paths.map(path=>readFileSync(path));
 return ()=>{for(const [i,path] of paths.entries())assert.deepEqual(readFileSync(path),bytes[i]);};
}

test('reopen refuses missing launcher from an otherwise valid receipt; no substitute source launches',t=>{
 const f=reopenFixture(t),unchanged=retainReopenState(f);
 const launcher=trialLauncher(f),original=launcher+'.saved';
 renameSync(launcher,original);
 const other=join(f.trialRoot,'build','resources','apps','desktop','launcher.mjs');
 put(other,'foreign launcher fixture, never executed');
 assert.throws(f.go,/apps[\\/]desktop[\\/]launcher\.mjs.*stessa copia sorgente.*Conserva.*profilo/i);
 assert.deepEqual(f.launched,[]);unchanged();
 assert.equal(readFileSync(other,'utf8'),'foreign launcher fixture, never executed');
 assert.match(readFileSync(original,'utf8'),/never executed/);
});

test('missing source manifest cannot let the same trial reopen against alternate resources',t=>{
 const f=reopenFixture(t),unchanged=retainReopenState(f);
 renameSync(trialManifest(f),trialManifest(f)+'.saved');
 const alt=join(f.trialRoot,'build','resources','knowledge','manifest.json');
 put(alt,'{"fixture":"different resource root"}');
 assert.throws(f.go,/knowledge[\\/]manifest\.json.*stessa copia sorgente.*Conserva.*profilo/i);
 assert.deepEqual(f.launched,[]);unchanged();
 assert.match(readFileSync(alt,'utf8'),/different resource root/);
});

test('launcher must be a nonempty ordinary file, not a redirected path',t=>{
 for(const kind of ['empty','directory','file-link','directory-link']){
  const f=reopenFixture(t),unchanged=retainReopenState(f);
  const local=trialLauncher(f),other=join(f.trialRoot,'outside-launcher.mjs');
  if(kind==='empty')writeFileSync(local,'');
  if(kind==='directory'){renameSync(local,local+'.saved');mkdirSync(local);}
  if(kind==='file-link'){renameSync(local,other);symlinkSync(other,local,'file');}
  if(kind==='directory-link'){
   const old=dirname(local),elsewhere=join(f.trialRoot,'outside-desktop');
   renameSync(old,elsewhere);symlinkSync(elsewhere,old,'junction');
  }
  assert.throws(f.go,/launcher\.mjs/);
  assert.deepEqual(f.launched,[]);unchanged();
 }
});

test('local launcher readability is checked without executing it', {
 skip:process.platform==='win32'||process.getuid?.()===0
},t=>{
 const f=reopenFixture(t),unchanged=retainReopenState(f);
 const path=trialLauncher(f);
 chmodSync(path,0);
 try {
  assert.throws(()=>readFileSync(path),{code:'EACCES'});
  assert.throws(f.go,/launcher\.mjs.*leggibile/);
  assert.deepEqual(f.launched,[]);unchanged();
 } finally { chmodSync(path,0o600); }
});

test('reopening a valid trial does not depend on the separate verification worker',t=>{
 const f=reopenFixture(t),unchanged=retainReopenState(f);
 renameSync(trialWorker(f),trialWorker(f)+'.saved');
 f.go();
 assert.equal(f.launched.length,1);
 assert.equal(f.launched[0].program,exe(f));
 assert.deepEqual(f.launched[0].args,['desktop']);unchanged();
});
