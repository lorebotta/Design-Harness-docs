// Test driver only. Spawn a dedicated group for this fixture's installer and its npm child.
// A cold offline archive extraction takes longer than simple launcher/doctor commands.
import {spawn} from 'node:child_process';

export function runOwnedInstaller(bin, args, {cwd, env, timeoutMs = 180_000}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw Error('Invalid installer test deadline');
  return new Promise((resolve, reject) => {
    const group = process.platform !== 'win32';
    const child = spawn(bin, args, {cwd, env, shell: false, detached: group, stdio: ['ignore', 'pipe', 'pipe']});
    let detail = '', expired = false;
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', chunk => { detail = (detail + chunk).slice(-2000); });
    }
    const timer = setTimeout(() => {
      expired = true;
      try {
        if (child.pid && child.exitCode === null && child.signalCode === null) {
          if (group) process.kill(-child.pid, 'SIGKILL');
          else { child.kill('SIGKILL'); child.stdout.destroy(); child.stderr.destroy(); }
        } else {
          // Never signal a group by a stale leader PID. Only detach our local pipes.
          child.stdout.destroy(); child.stderr.destroy();
        }
      } catch (error) {
        if (error.code !== 'ESRCH') { reject(error); }
      }
    }, timeoutMs);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', (status, signal) => {
      clearTimeout(timer);
      if (expired) {
        reject(Object.assign(Error(`Installer test exceeded ${timeoutMs} ms: ${detail}`), {code: 'DH_TEST_TIMEOUT'}));
      } else if (status !== 0) {
        reject(Object.assign(Error(`Installer exited ${status ?? signal}: ${detail}`), {code: 'DH_INSTALL_EXIT', status, signal}));
      } else { resolve(); }
    });
  });
}
