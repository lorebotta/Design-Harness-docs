import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runOwnedInstaller} from './run-owned-installer.mjs';

const run = (script, timeoutMs) => runOwnedInstaller(process.execPath, ['-e', script], {cwd: process.cwd(), env: {}, timeoutMs});

test('installer driver accepts only actual success', async () => {
  await run('process.exit(0)', 10_000);
  await assert.rejects(run("console.error('fixture failure');process.exit(7)",10_000), e => e.code === 'DH_INSTALL_EXIT' && e.status === 7 && e.message.includes('fixture failure'));
});
test('installer driver reports a deadline rather than a failure exit', async () => {
  await assert.rejects(run('setInterval(()=>{},1000)', 250), e => e.code === 'DH_TEST_TIMEOUT');
});
test('POSIX timeout also terminates fixture child sharing the dedicated process group', {skip: process.platform === 'win32', timeout: 15_000}, async () => {
  const script = `require('node:child_process').spawn(process.execPath,['-e',"process.stdout.write('child started');setInterval(()=>{},1000)"],{stdio:['ignore','inherit','inherit']});setInterval(()=>{},1000);`;
  // The grandchild holds the output pipes. close cannot resolve until they are closed.
  await assert.rejects(run(script, 3_000), e => e.code === 'DH_TEST_TIMEOUT' && e.message.includes('child started'));
});
