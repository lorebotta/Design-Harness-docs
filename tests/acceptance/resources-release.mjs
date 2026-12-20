// Exercise a release-format native binary away from source and installed bundles.
// Usage from repository root: DESIGN_HARNESS_BIN=/absolute/path/to/release/design-harness node tests/acceptance/resources-release.mjs
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const binary = process.env.DESIGN_HARNESS_BIN;
assert(path.isAbsolute(binary ?? ''), 'Set DESIGN_HARNESS_BIN to a trusted release native binary');
const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'dh-release-resources-'));
try {
 const app = path.join(temp, 'bin', path.basename(binary));
 const bundled = path.join(temp, 'resources');
 await fs.mkdir(path.dirname(app));
 await fs.copyFile(binary, app);
 if (process.platform !== 'win32') await fs.chmod(app, 0o700);
 const cwd = path.join(temp, 'unrelated working directory');
 await fs.mkdir(cwd);
 const env = {...process.env, DESIGN_HARNESS_HOME:path.join(temp, 'test state')};
 for (const key of ['DESIGN_HARNESS_RESOURCES','DESIGN_HARNESS_BROWSER_WORKER','DESIGN_HARNESS_CHROMIUM']) delete env[key];
 const execute = (args, code, override) => {
  const cmd = spawnSync(app, args, {cwd, env:{...env,...override}, encoding:'utf8', timeout:20000});
  if (cmd.error) throw cmd.error;
  assert.equal(cmd.status, code, cmd.stdout + cmd.stderr);
  return cmd;
 };
 const run = (args, code, override) => JSON.parse(execute(args, code, override).stdout);
 assert.match(execute(['desktop'], 2).stderr, /RESOURCES_MISSING/);
 assert.equal(run(['init','--json'], 2).error, 'RESOURCES_MISSING');
 assert.deepEqual(await fs.readdir(cwd), []);

 const missing = run(['doctor','--check-browser','--json'], 0);
 assert.equal(missing.health, 'degraded');
 assert.equal(missing.resources.error, 'RESOURCES_MISSING');
 assert.equal(missing.browser.smoke_error, 'RESOURCES_MISSING');
 assert.equal(missing.seed_records, null);
 assert.equal(missing.metered_calls, 0);
 const explicit = run(['doctor','--json'], 0, {DESIGN_HARNESS_RESOURCES:source});
 assert.equal(explicit.resources.error, null);
 assert.equal(explicit.resources.desktop_launcher, true);
 assert.equal(explicit.seed_records, 90);
 assert.equal(explicit.metered_calls, 0);
 for (const dept of ['knowledge','schemas']) await fs.cp(path.join(source,dept),path.join(bundled,dept),{recursive:true});
 // A marker and real knowledge/schema files stand in for the exe-relative kit;
 // don't launch a browser or infer that the complete package is installed.
 await fs.mkdir(path.join(bundled,'apps','desktop'),{recursive:true});
 await fs.copyFile(path.join(source,'apps','desktop','launcher.mjs'),path.join(bundled,'apps','desktop','launcher.mjs'));
 const adjacent = run(['doctor','--json'], 0);
 assert.equal(adjacent.resources.error, null);
 assert.equal(adjacent.resources.desktop_launcher, true);
 assert.equal(adjacent.seed_records, explicit.seed_records);
 assert.equal(adjacent.metered_calls, 0);
 console.log('PASS: standalone release rejects missing resources; doctor says why; explicit override and executable-relative layout work.');
} finally { await fs.rm(temp,{recursive:true,force:true}); }
