// Private synthetic fixture for the end-to-end UI test. No public page or model is contacted.
// Usage: node seed-web-vision.mjs /path/to/design-harness [/path/to/source-checkout]
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [binary, checkout] = process.argv.slice(2);
assert(binary, 'Pass the local Design Harness binary');
const bin = resolve(binary);
const repo = checkout ? resolve(checkout) : resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const temp = mkdtempSync(join(tmpdir(), 'dh-rights-ui-'));
const profile = join(temp, 'profile');
const subject = join(temp, 'subject');
const resources = join(temp, 'fixture-resources');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const page = 'https://studio.example.org/catalogue';
const url = page + '/photo.png';
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAHXRFWHREZXNjcmlwdGlvbgBQUklWQVRFLUFOQ0lMTEFSWUq9BbcAAAAPSURBVHicY/gQoKFxyQ0ACjkCqWEcCNIAAAAASUVORK5CYII=', 'base64');
const html = `<!doctype html><article><img src="${url}" alt="Stampa"></article>`;
const report = sha(html);

async function fixtureResources() {
  const worker = join(resources, 'apps/desktop');
  mkdirSync(join(worker, 'node_modules/parse5'), { recursive: true }); // marker for the fixture worker, not a parser
  mkdirSync(join(resources, 'knowledge'), { recursive: true });
  writeFileSync(join(resources, 'knowledge/manifest.json'), '{}');
  for (const part of ['src', 'node_modules', 'package.json']) {
    cpSync(join(repo, 'workers/boards', part), join(resources, 'workers/boards', part), { recursive: true });
  }
  // The only replacement is the test transport: two exact requests, no socket or fetch.
  const { collect } = await import(pathToFileURL(join(repo, 'apps/desktop/research.mjs')));
  const items = collect(page, html);
  assert.deepEqual(items, [{ kind: 'photo', url, via: 'img' }]);
  const table = {
    page: { page, sha256: report, items },
    image: image.toString('base64'),
  };
  writeFileSync(join(worker, 'research.mjs'), `
    let input = '';
    for await (const part of process.stdin) input += part;
    const q = JSON.parse(input);
    if (Object.keys(q).sort().join() !== 'image,url' || typeof q.image !== 'boolean'
        || q.url !== (q.image ? ${JSON.stringify(url)} : ${JSON.stringify(page)})) process.exit(1);
    const data = ${JSON.stringify(table)};
    process.stdout.write(q.image ? Buffer.from(data.image, 'base64') : JSON.stringify(data.page));
  `);
}

const env = { DESIGN_HARNESS_HOME: profile, DESIGN_HARNESS_RESOURCES: resources };
for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR']) {
  if (process.env[key] !== undefined) env[key] = process.env[key];
}
function call(op, input) {
  const proc = spawnSync(bin, ['ui'], {
    env, input: JSON.stringify({ v: 1, id: 'rights-qa', op, input }), encoding: 'utf8', timeout: 35000,
  });
  assert.ifError(proc.error);
  assert.equal(proc.status, 0, proc.stdout || proc.stderr);
  const answer = JSON.parse(proc.stdout);
  assert.equal(answer.ok, true, JSON.stringify(answer.error));
  return answer.output;
}

try {
  mkdirSync(subject);
  await fixtureResources();
  const project = call('project.create', { name: 'Riferimenti sintetici', path: subject });
  const ids = call('session.create', { ...project, title: 'Revoca del riferimento' });
  const settings = input => call('settings.update', { project_id: ids.project_id, ...input });
  const library = command => call('library', { project_id: ids.project_id, command });
  const studio = command => call('studio', { ...ids, command });
  settings({ offline: false, online_research: true });
  const doc = call('message.send', { ...ids, text: 'Scegli una stampa.', public_page: page });
  const consent = { revision: doc.revision, page, report, url, confirm: true };
  const inspected = studio({ ...consent, action: 'inspect_material' });
  assert.equal(inspected.sha256, sha(image));
  studio({ ...consent, action: 'accept_material', sha256: inspected.sha256, material: {
    id: 'sintetica', kind: 'photo', identification: 'Stampa per test', license: 'Concessione nel solo fixture',
    modify: true, codex_vision: true,
  } });
  library({ action: 'derive', parent_id: 'sintetica', id: 'variante', width: 4, height: 3 });
  settings({ offline: true, online_research: false, allow_remote: false });
  const rows = library({ action: 'list' }).sources.filter(r => ['sintetica', 'variante'].includes(r.id));
  assert.equal(rows.length, 2);
  assert(rows.every(r => r.material.codex_vision === true && !r.permissions.external));
  writeFileSync(join(profile, 'design-harness-synthetic-ui-fixture.json'), JSON.stringify({
    kind: 'synthetic-web-vision-fixture', project_id: ids.project_id, original_id: 'sintetica', derivative_id: 'variante',
  }));
  rmSync(resources, { recursive: true }); // no stubbed transport survives into the real UI test
  console.log(JSON.stringify({ profile, parent: temp, project_id: ids.project_id, session_id: ids.session_id,
    materials: rows.map(({id, sha256}) => ({id, sha256})), offline: true }));
} catch (error) {
  rmSync(temp, { recursive: true, force: true });
  throw error;
}
