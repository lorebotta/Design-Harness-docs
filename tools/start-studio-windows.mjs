// Source trial for a separate, clean checkout. No installer and no removal step.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packages = ['apps/desktop', 'workers/boards', 'workers/browser'];
const file = fileURLToPath(import.meta.url);
const root = dirname(dirname(file));
function regular(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  return stat?.isFile() && stat.size > 0;
}
function runChild(program, args, options) {
  const child = spawnSync(program, args, { ...options, shell: false, stdio: 'inherit' });
  if (child.error) throw child.error;
  if (child.status !== 0) throw Error(`codice ${child.status ?? child.signal ?? 'sconosciuto'}`);
}
const receiptName = 'prova-riuscita.json';
const onWindows = process.platform === 'win32';
const maxExeBytes = 512n * 1024n * 1024n;
const samePath = (a, b) => onWindows ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b);
function absoluteLocal(p) {
  return typeof p === 'string' && isAbsolute(p) && !/[\x00-\x1f]/.test(p) &&
    (!onWindows || /^[A-Za-z]:[\\/](?![\\/])/.test(p)) && !p.split(/[\\/]/).some(part => part === '.' || part === '..');
}
function physicalDirectory(p, label) {
  const stat = absoluteLocal(p) && lstatSync(p, { bigint: true, throwIfNoEntry: false });
  if (!stat || !stat.isDirectory() || !samePath(p, realpathSync.native(p)) || stat.ino <= 0n) {
    throw Error(label + ': serve una directory locale reale, non un collegamento o una junction.');
  }
  return { dev: stat.dev.toString(), ino: stat.ino.toString() };
}
function equalIdentity(a, b) {
  return !!a && typeof a === 'object' && !Array.isArray(a) && Object.keys(a).length === 2 &&
    Object.hasOwn(a,'dev') && Object.hasOwn(a,'ino') && a.dev === b.dev && a.ino === b.ino;
}
function binaryHash(file) {
  const before = lstatSync(file, { bigint: true, throwIfNoEntry: false });
  if (!before?.isFile() || !samePath(file, realpathSync.native(file)) || before.size <= 0n || before.size > maxExeBytes) {
    throw Error('Eseguibile della prova assente o non verificabile.');
  }
  const fd = openSync(file, 'r');
  try {
    const sameFile = stat => stat.isFile() && stat.dev === before.dev && stat.ino === before.ino &&
      stat.size === before.size && stat.mtimeNs === before.mtimeNs;
    if (!sameFile(fstatSync(fd,{ bigint: true }))) throw Error('Eseguibile cambiato mentre veniva letto.');
    const h = createHash('sha256'), buffer = Buffer.allocUnsafe(64 * 1024);
    let remaining = Number(before.size);
    while (remaining > 0) {
      const n = readSync(fd,buffer,0,Math.min(buffer.length,remaining),null);
      if (!n) throw Error('Eseguibile cambiato mentre veniva letto.');
      remaining -= n;h.update(buffer.subarray(0,n));
    }
    if (!sameFile(fstatSync(fd,{ bigint: true }))) throw Error('Eseguibile cambiato mentre veniva letto.');
    return h.digest('hex');
  } finally { closeSync(fd); }
}
function trialPaths({source,trial,env}) {
  const target = join(trial,'build'), exe = join(target,'debug','design-harness.exe'), profile = join(trial,'profilo');
  const isolated = { DESIGN_HARNESS_RESOURCES: source, DESIGN_HARNESS_HOME: profile,
    CARGO_TARGET_DIR: target, CARGO_BUILD_BUILD_DIR: join(trial,'intermedi'), DESIGN_HARNESS_BIN: exe };
  // Windows treats differently-cased environment names as one key.
  const inherited = Object.fromEntries(Object.entries(env).filter(([key]) => !Object.hasOwn(isolated,key.toUpperCase())));
  return { exe,profile,options:{ cwd:source,env:{ ...inherited,...isolated } } };
}
function requireReopenResource(source, relative) {
  const path = join(source, ...relative.split('/'));
  let fd;
  try {
    const original = lstatSync(path,{bigint:true,throwIfNoEntry:false});
    if (!original?.isFile() || original.size <= 0n || !samePath(path,realpathSync.native(path))) throw Error();
    const sameFile = stat => stat.isFile() && stat.dev === original.dev && stat.ino === original.ino &&
      stat.size === original.size && stat.mtimeNs === original.mtimeNs;
    fd = openSync(path,'r');
    if (!sameFile(fstatSync(fd,{bigint:true})) ||
        readSync(fd,Buffer.alloc(1),0,1,null) !== 1 || !sameFile(fstatSync(fd,{bigint:true}))) throw Error();
  } catch {
    throw Error(relative+' della stessa copia sorgente assente, cambiato o non leggibile. Nessun avvio. Ripristina la copia sorgente originale verificata. Conserva ricevuta, profilo ed eseguibile della prova.');
  } finally { if (fd !== undefined) closeSync(fd); }
}
function existingTrial({source,local,trial,env,run}) {
  physicalDirectory(local,'Dati locali');
  if (!absoluteLocal(trial) || !samePath(dirname(trial),local) || !/^DesignHarness-prova-[A-Za-z0-9]{6}$/.test(basename(trial))) {
    throw Error('Scegli il percorso assoluto di una prova Design Harness nella cartella locale utente.');
  }
  const currentTrial = physicalDirectory(trial,'Cartella della prova');
  const recordFile = join(trial,receiptName), recordStat = lstatSync(recordFile,{ throwIfNoEntry:false });
  if (!recordStat?.isFile() || recordStat.size <= 0 || recordStat.size > 16384 ||
      !samePath(recordFile,realpathSync.native(recordFile))) throw Error('Ricevuta della prova assente o non verificabile.');
  let record;
  try { record = JSON.parse(readFileSync(recordFile,'utf8')); }
  catch { throw Error('Ricevuta della prova non leggibile. Conserva la cartella e controlla la copia originale.'); }
  if (record?.version === 1) {
    throw Error('La ricevuta versione 1 non permette di attestare l’eseguibile. Non avvio nulla: conserva ricevuta e profilo.');
  }
  const expected=['binary_sha256','profile_directory','source','source_directory','trial_directory','version'];
  if (!record || typeof record !== 'object' || Array.isArray(record) || record.version !== 2 ||
      JSON.stringify(Object.keys(record).sort())!==JSON.stringify(expected) ||
      !absoluteLocal(record.source) || !/^[a-f0-9]{64}$/.test(record.binary_sha256) ||
      typeof record.binary_sha256 !== 'string') throw Error('Ricevuta della prova non verificabile.');
  if (!samePath(record.source,source) || !equalIdentity(record.source_directory,physicalDirectory(source,'Copia sorgente'))) {
    throw Error('La prova appartiene a una copia sorgente diversa o sostituita.');
  }
  if (!equalIdentity(record.trial_directory,currentTrial)) throw Error('La cartella della prova è cambiata.');
  const { exe,profile,options } = trialPaths({source,trial,env});
  if (!equalIdentity(record.profile_directory,physicalDirectory(profile,'Profilo della prova'))) {
    throw Error('Il profilo della prova è cambiato: non apro la finestra.');
  }
  physicalDirectory(join(trial,'build'),'Directory della build');
  physicalDirectory(dirname(exe),'Directory eseguibile');
  if (binaryHash(exe) !== record.binary_sha256) {
    throw Error('L’impronta dell’eseguibile non corrisponde. Conserva il profilo e la ricevuta, non usare un EXE di un’altra prova.');
  }
  // Rust finds its resource root via this marker, then opens this launcher.
  // Don't dispatch a reopen that could select another root or fail to find its window.
  requireReopenResource(source,'knowledge/manifest.json');
  requireReopenResource(source,'apps/desktop/launcher.mjs');
  run(exe,['desktop'],options);
}

export function sourceTrial({ source, local, npm, node, env, allowRegistry, run = runChild, log = console.log }) {
  if (![source, local, npm, node].every(p => typeof p === 'string' && isAbsolute(p)) ||
      basename(npm).toLowerCase() !== 'npm-cli.js' || !regular(npm)) {
    throw Error('Avvia la prova con npm.cmd dalla copia sorgente; servono Node, npm e LOCALAPPDATA validi.');
  }
  if (source === dirname(source) || !['', 'apps', 'workers', ...packages].every(
    relative => lstatSync(join(source, relative), { throwIfNoEntry: false })?.isDirectory()
  )) throw Error('Usa una copia dedicata con directory reali, non un collegamento o una junction.');
  if (!regular(join(source, 'rust-toolchain.toml'))) throw Error('Manifest Rust locale assente.');
  for (const pkg of packages) {
    if (!regular(join(source, pkg, 'package-lock.json'))) throw Error(`Lockfile assente: ${pkg}`);
  }
  for (const relative of [...packages.map(pkg => `${pkg}/node_modules`), 'workers/browser/dist']) {
    if (lstatSync(join(source, relative), { throwIfNoEntry: false })) {
      throw Error(`Copia non nuova: ${relative} esiste. Usa un’altra copia sorgente, senza cancellare questa.`);
    }
  }
  const channel = /^channel\s*=\s*"(\d+\.\d+\.\d+)"\s*$/m.exec(readFileSync(join(source, 'rust-toolchain.toml'), 'utf8'))?.[1];
  if (!channel) throw Error('Versione Rust esatta non trovata in rust-toolchain.toml.');
  const sourceDirectory = physicalDirectory(source,'Copia sorgente');
  physicalDirectory(local,'Dati locali');
  const trial = mkdtempSync(join(local,'DesignHarness-prova-'));
  const trialDirectory = physicalDirectory(trial,'Cartella della prova');
  const { exe,profile,options } = trialPaths({source,trial,env});
  const step = (name, program, args) => {
    try { run(program, args, options); }
    catch (error) { throw Error(`${name}: ${error.message}. Prova interrotta; nessun tentativo automatico.`); }
  };
  log(`Cartella di questa prova (conservala per riaprire lo stesso profilo): ${trial}`);
  step('Compilazione Rust', 'rustup.exe', ['run', `${channel}-x86_64-pc-windows-msvc`, 'cargo', 'build', '--locked', ...(allowRegistry ? [] : ['--offline'])]);
  if (!regular(exe)) throw Error('La compilazione non ha prodotto un eseguibile nella nuova cartella.');
  // Reserve the new worker output atomically before any npm ci. A second trial
  // against the same checkout must stop rather than replace installed packages.
  mkdirSync(join(source, 'workers/browser/dist'));
  for (const pkg of packages) {
    if (lstatSync(join(source, pkg, 'node_modules'), { throwIfNoEntry: false })) throw Error(`Dipendenze comparse in ${pkg}: preparazione interrotta.`);
    step(`Dipendenze ${pkg}`, node, [npm, '--prefix', pkg, 'ci', '--ignore-scripts', '--no-audit', '--no-fund', '--include=dev', '--include=optional', ...(allowRegistry ? [] : ['--offline'])]);
  }
  step('Worker del browser', node, [npm, '--prefix', 'workers/browser', '--ignore-scripts', 'run', 'build']);
  if (!regular(join(source, 'workers/browser/dist/worker.js'))) throw Error('Worker compilato assente: la finestra non viene avviata.');
  physicalDirectory(join(trial,'build'),'Directory della build');
  physicalDirectory(dirname(exe),'Directory eseguibile');
  const binary_sha256 = binaryHash(exe);
  step('Avvio finestra', exe, ['desktop']);
  if (!equalIdentity(sourceDirectory,physicalDirectory(source,'Copia sorgente')) ||
      !equalIdentity(trialDirectory,physicalDirectory(trial,'Cartella della prova')) ||
      binaryHash(exe)!==binary_sha256) throw Error('Eseguibile o cartella cambiati: nessuna ricevuta salvata.');
  if (!lstatSync(profile,{throwIfNoEntry:false})) {
    log('Non è stato salvato alcun profilo da riaprire.');
    return;
  }
  const profileDirectory=physicalDirectory(profile,'Profilo della prova');
  writeFileSync(join(trial,receiptName),JSON.stringify({ version:2, source, binary_sha256,
    source_directory:sourceDirectory, trial_directory:trialDirectory, profile_directory:profileDirectory
  }),{ flag:'wx',mode:0o600 });
}
export function windowsSourceAction(args,{host={platform:process.platform,arch:process.arch,nodeVersion:process.versions.node},
    source=root,local=process.env.LOCALAPPDATA,npm=process.env.npm_execpath,node=process.execPath,env=process.env,
    run=runChild,log=console.log}={}) {
  if (host.platform!=='win32' || host.arch!=='x64' || Number(host.nodeVersion.split('.')[0])!==26) {
    throw Error('Questa prova sorgente richiede Windows x64 con Node 26 x64.');
  }
  if (args[0]==='--riapri-prova' && args.length===2) {
    return existingTrial({source,local,trial:args[1],env,run});
  }
  if (args.length>1 || (args.length===1 && args[0]!=='--consenti-registri')) {
    throw Error('Opzioni: --consenti-registri per una nuova prova, oppure --riapri-prova <cartella assoluta> senza altre opzioni.');
  }
  return sourceTrial({source,local,npm,node,env,allowRegistry:args.length===1,run,log});
}
if (process.argv[1] && resolve(process.argv[1])===file) {
  try {windowsSourceAction(process.argv.slice(2));}
  catch (error) {console.error(error.message);process.exitCode=1;}
}
