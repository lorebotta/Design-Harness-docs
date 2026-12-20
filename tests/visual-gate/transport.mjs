#!/usr/bin/env node
// Test-only, manually mediated exchange. No remote endpoints or inference.
import { createHash, randomUUID } from 'node:crypto';
import { constants as fsFlags } from 'node:fs';
import {
  link, lstat, mkdir, open, readdir, realpath, rename, rm, statfs, unlink,
} from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const KIND = 'design-harness-dot-mediated-test-transport/v1';
const MODEL = 'dh-dot-mediated-test:1';
const LOOPBACK = '127.0.0.1';
const TMPFS = 0x01021994n;
const MAX_REQUEST = 7 * 1024 * 1024;
const MAX_REPLY = 512 * 1024;
const MAX_IMAGE = 2 * 1024 * 1024;
const MAX_IMAGES_TOTAL = 4 * 1024 * 1024;
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const STAGES = new Map([
  ['facts,goal,steps,task,unknowns', 'brief'],
  ['directions,shortlist', 'concepts'],
  ['candidates', 'generation'],
  ['choice,confidence,criterion,pair,proof,risk', 'review'],
  ['difference,limitation,same_task,visible_hierarchy', 'review-reference'],
  ['html,reason', 'repair'],
]);

class Rejected extends Error {
  constructor(code, status = 400) {
    super(code);
    this.status = status;
  }
}
function check(test, code, status) {
  if (!test) throw new Rejected(code, status);
}
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const sha256 = value => createHash('sha256').update(value).digest('hex');
const now = () => new Date().toISOString();
const encode = value => Buffer.from(JSON.stringify(value) + '\n');
const idFormat = /^[0-9]{6}$/u;
const validateId = id => (check(idFormat.test(id ?? ''), 'INVALID_REQUEST_ID'), id);

function parseJson(bytes, error = 'INVALID_JSON') {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  } catch {
    throw new Rejected(error);
  }
}
function integer(raw, fallback, min, max) {
  if (raw === undefined) return fallback;
  check(/^[0-9]+$/u.test(raw), 'INVALID_INTEGER');
  const value = Number(raw);
  check(Number.isSafeInteger(value) && value >= min && value <= max, 'INTEGER_OUT_OF_RANGE');
  return value;
}
function cli(args) {
  const operation = args[0];
  const options = {
    serve: ['private-dir', 'port', 'max-requests', 'wait-ms', 'run-ms'],
    reply: ['private-dir', 'id', 'worker'],
    status: ['private-dir'],
    stop: ['private-dir'],
  };
  check(Object.hasOwn(options, operation), 'EXPECTED_SERVE_REPLY_STATUS_OR_STOP');
  const parsed = Object.create(null);
  for (let i = 1; i < args.length; i += 2) {
    const key = args[i].slice(2);
    check(args[i].startsWith('--') && options[operation].includes(key)
      && !Object.hasOwn(parsed, key) && args[i + 1] && !args[i + 1].startsWith('--'),
    'INVALID_OR_DUPLICATED_OPTION');
    parsed[key] = args[i + 1];
  }
  return { operation, parsed };
}

async function privateDir(input) {
  check(typeof input === 'string' && isAbsolute(input) && resolve(input) !== '/', 'NEED_ABSOLUTE_PRIVATE_DIR');
  const root = resolve(input);
  const own = process.getuid?.();
  check(own !== undefined && await realpath(root) === root, 'PRIVATE_DIR_MUST_NOT_BE_SYMLINK');
  const st = await lstat(root);
  check(st.isDirectory() && st.uid === own && (st.mode & 0o077) === 0, 'PRIVATE_DIR_MUST_BE_OWNED_0700');
  check((await statfs(root, { bigint: true })).type === TMPFS, 'PRIVATE_DIR_MUST_BE_TMPFS');
  return root;
}

async function syncDir(path) {
  const f = await open(path, fsFlags.O_DIRECTORY | fsFlags.O_RDONLY | fsFlags.O_NOFOLLOW);
  try { await f.sync(); } finally { await f.close(); }
}

async function writeNew(path, value) {
  const f = await open(path, fsFlags.O_WRONLY | fsFlags.O_CREAT | fsFlags.O_EXCL | fsFlags.O_NOFOLLOW, 0o600);
  try { await f.writeFile(value); await f.sync(); } finally { await f.close(); }
}

// A concurrent writer never clobbers an existing final receipt or reply.
async function atomicNew(path, value) {
  const parent = dirname(path);
  const temporary = join(parent, '.adding-' + randomUUID());
  try {
    await writeNew(temporary, value);
    await link(temporary, path);
    await syncDir(parent);
  } finally {
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}
async function readFileBounded(path, max, optional = false) {
  let f;
  try {
    f = await open(path, fsFlags.O_RDONLY | fsFlags.O_NOFOLLOW | fsFlags.O_NONBLOCK);
  } catch (error) {
    if (optional && error.code === 'ENOENT') return null;
    throw error;
  }
  try {
    const st = await f.stat();
    check(st.isFile() && st.uid === process.getuid() && (st.mode & 0o077) === 0
      && st.size > 0 && st.size <= max, 'INVALID_PRIVATE_FILE');
    const data = await f.readFile();
    check(data.length === st.size, 'PRIVATE_FILE_CHANGED');
    return data;
  } finally { await f.close(); }
}
async function readJson(path, max, optional = false) {
  const data = await readFileBounded(path, max, optional);
  return data === null ? null : parseJson(data);
}
async function readStream(stream, limit) {
  const parts = [];
  let size = 0;
  for await (const part of stream) {
    const bytes = Buffer.isBuffer(part) ? part : Buffer.from(part);
    size += bytes.length;
    check(size <= limit, 'BODY_LIMIT', 413);
    parts.push(bytes);
  }
  check(size > 0, 'EMPTY_BODY');
  return Buffer.concat(parts, size);
}

function requestImages(message) {
  const list = message.images ?? [];
  check(Array.isArray(list) && list.length <= 4, 'INVALID_IMAGE_LIST');
  let total = 0;
  return list.map((item, index) => {
    check(typeof item === 'string' && item.length <= Math.ceil(MAX_IMAGE / 3) * 4
      && item.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/u.test(item), 'INVALID_PNG_BASE64');
    const bytes = Buffer.from(item, 'base64');
    check(bytes.length >= 33 && bytes.length <= MAX_IMAGE && bytes.toString('base64') === item
      && bytes.subarray(0, 8).equals(PNG) && bytes.readUInt32BE(8) === 13
      && bytes.toString('ascii', 12, 16) === 'IHDR', 'EXPECTED_PNG');
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    check(width > 0 && height > 0 && width * height <= 16_000_000, 'PNG_DIMENSIONS_LIMIT');
    total += bytes.length;
    check(total <= MAX_IMAGES_TOTAL, 'PNG_TOTAL_LIMIT', 413);
    return { bytes, meta: { file: 'image-' + String(index + 1).padStart(2, '0') + '.png',
      index, width, height, size: bytes.length, sha256: sha256(bytes) } };
  });
}
function validateChat(value) {
  check(isObject(value) && value.model === MODEL, 'UNKNOWN_TEST_MODEL', 404);
  check(value.stream === false && isObject(value.format)
    && Array.isArray(value.messages) && value.messages.length === 1, 'UNSUPPORTED_CHAT_ENVELOPE');
  const message = value.messages[0];
  check(isObject(message) && message.role === 'user' && typeof message.content === 'string'
    && Buffer.byteLength(message.content) > 0 && Buffer.byteLength(message.content) <= 256 * 1024,
  'UNSUPPORTED_MESSAGE');
  const schema = JSON.stringify(value.format);
  check(Buffer.byteLength(schema) <= 64 * 1024, 'SCHEMA_LIMIT', 413);
  const keys = isObject(value.format.properties) ? Object.keys(value.format.properties).sort() : [];
  return { images: requestImages(message), schemaSha256: sha256(schema),
    stage: STAGES.get(keys.join(',')) ?? 'unknown', schemaKeys: keys };
}
function send(res, status, value) {
  if (res.destroyed || res.writableEnded) return;
  const bytes = encode(value);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': bytes.length,
    'Connection': 'close', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(bytes);
}

async function publishRequest(root, request, raw, images) {
  const parent = join(root, 'requests');
  const temporary = join(parent, '.pending-' + randomUUID());
  await mkdir(temporary, { mode: 0o700 });
  try {
    await writeNew(join(temporary, 'request.json'), raw);
    for (const { bytes, meta } of images) await writeNew(join(temporary, meta.file), bytes);
    await writeNew(join(temporary, 'envelope.json'), encode(request));
    await syncDir(temporary);
    await rename(temporary, join(parent, request.id));
    await syncDir(parent);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

async function serve(root, opts) {
  check((await readdir(root)).length === 0, 'PRIVATE_DIR_MUST_BE_EMPTY');
  const cfg = {
    kind: KIND, model: MODEL, instance: randomUUID(), pid: process.pid,
    maxRequests: integer(opts['max-requests'], 8, 1, 24),
    waitMs: integer(opts['wait-ms'], 90_000, 100, 600_000),
    runMs: integer(opts['run-ms'], 1_200_000, 1000, 3_600_000),
  };
  const expectedPort = integer(opts.port, 11434, 0, 65535);
  await writeNew(join(root, 'claim.json'), encode({ kind: KIND, instance: cfg.instance }));
  let accepting = false;
  let stopping = false;
  let active = false;
  let seq = 0;
  let expires = 0;
  let port = 0;
  let stopFallback;

  async function awaitReply(request, res) {
    const path = join(root, 'replies', request.id + '.json');
    const receipt = {
      kind: KIND, instance: cfg.instance, id: request.id, at: null,
      bytes: null, responseSha256: null, outcome: 'REPLY_DEADLINE',
    };
    let answer = null;
    try {
      while (Date.now() < request.deadlineMs && !stopping && !res.destroyed) {
        const reply = await readJson(path, MAX_REPLY * 6 + 4096, true);
        if (reply !== null) {
          check(reply.kind === KIND && reply.instance === cfg.instance && reply.id === request.id
            && reply.requestSha256 === request.requestSha256
            && typeof reply.text === 'string' && Buffer.byteLength(reply.text) <= MAX_REPLY
            && isObject(parseJson(Buffer.from(reply.text))) && sha256(reply.text) === reply.responseSha256,
          'INVALID_REPLY');
          if (Date.now() >= request.deadlineMs || stopping || res.destroyed) break;
          receipt.outcome = 'REPLY_RETURNED';
          receipt.responseSha256 = reply.responseSha256;
          receipt.bytes = Buffer.byteLength(reply.text);
          answer = reply.text;
          break;
        }
        await sleep(50);
      }
      if (answer === null && stopping) receipt.outcome = 'RUN_STOPPED';
      if (answer === null && res.destroyed) receipt.outcome = 'CLIENT_DISCONNECTED';
    } catch (error) {
      receipt.outcome = error instanceof Rejected ? error.message : 'EXCHANGE_IO_ERROR';
    }
    receipt.at = now();
    await atomicNew(join(root, 'receipts', request.id + '.json'), encode(receipt));
    process.stdout.write(JSON.stringify({ event: receipt.outcome, id: request.id }) + '\n');
    if (answer === null) send(res, 503, { error: receipt.outcome });
    else send(res, 200, { model: MODEL, done: true, message: { role: 'assistant', content: answer },
      test_transport: KIND }); // Deliberately no fabricated token, latency or cost metrics.
  }
  async function handle(req, res) {
    let ownedSlot = false;
    try {
      check(accepting && !stopping, 'RUN_NOT_AVAILABLE', 503);
      check(req.socket.remoteAddress === LOOPBACK && req.headers.host === LOOPBACK + ':' + port,
        'LOOPBACK_REQUIRED', 403);
      check(!req.headers.authorization && !req.headers.cookie && !req.headers.origin
        && !req.headers['transfer-encoding'], 'UNEXPECTED_HEADERS', 403);
      if (req.method === 'GET' && req.url === '/api/version') {
        return send(res, 200, { version: KIND });
      }
      check(req.method === 'POST' && ['/api/show', '/api/chat'].includes(req.url), 'UNSUPPORTED_ROUTE', 404);
      const maximum = req.url === '/api/show' ? 2048 : MAX_REQUEST;
      check(req.headers['content-type'] === 'application/json', 'JSON_CONTENT_TYPE_REQUIRED', 415);
      check(/^[0-9]+$/u.test(req.headers['content-length'] ?? ''), 'CONTENT_LENGTH_REQUIRED', 411);
      check(Number(req.headers['content-length']) > 0
        && Number(req.headers['content-length']) <= maximum, 'BODY_LIMIT', 413);
      if (req.url === '/api/chat') {
        check(seq < cfg.maxRequests && Date.now() < expires, 'RUN_BUDGET_EXHAUSTED', 429);
        check(!active, 'ONE_PENDING_REQUEST_ALLOWED', 409);
        active = true;
        ownedSlot = true;
      }
      const raw = await readStream(req, maximum);
      check(raw.length === Number(req.headers['content-length']), 'TRUNCATED_BODY');
      const value = parseJson(raw);
      if (req.url === '/api/show') {
        check(isObject(value) && value.model === MODEL, 'UNKNOWN_TEST_MODEL', 404);
        return send(res, 200, { model_info: { test_transport: KIND, inference_backend: 'none' },
          capabilities: ['completion', 'vision'] });
      }
      const { images, ...labels } = validateChat(value);
      check(!stopping && Date.now() < expires, 'RUN_NOT_AVAILABLE', 503);
      const id = String(++seq).padStart(6, '0');
      const request = {
        kind: KIND, instance: cfg.instance, model: MODEL, id, ...labels,
        at: now(), deadlineMs: Math.min(Date.now() + cfg.waitMs, expires),
        requestFile: 'request.json', requestSha256: sha256(raw), requestBytes: raw.length,
        images: images.map(x => x.meta),
      };
      await publishRequest(root, request, raw, images);
      process.stdout.write(JSON.stringify({ event: 'REQUEST_READY', id, stage: labels.stage }) + '\n');
      await awaitReply(request, res);
    } catch (error) {
      send(res, error instanceof Rejected ? error.status : 500,
        { error: error instanceof Rejected ? error.message : 'EXCHANGE_IO_ERROR' });
    } finally { if (ownedSlot) active = false; }
  }

  const server = createServer({ headersTimeout: 10_000, requestTimeout: 15_000, maxHeaderSize: 8192 }, handle);
  let stopCheck;
  let stopReason = 'STOPPED';
  function stop(reason) {
    if (stopping) return;
    stopping = true;
    accepting = false;
    stopReason = reason;
    server.close();
    server.closeIdleConnections();
    // Let pending requests record RUN_STOPPED first; incomplete clients cannot
    // keep the disposable listener alive past its shutdown grace period.
    stopFallback = setTimeout(() => server.closeAllConnections(), 750);
    stopFallback.unref();
  }
  const done = new Promise(resolve => server.once('close', resolve));
  try {
    await new Promise((ok, bad) => {
      server.once('error', bad);
      server.listen({ host: LOOPBACK, port: expectedPort, exclusive: true }, ok);
    });
  } catch (error) {
    await unlink(join(root, 'claim.json'));
    if (error.code === 'EADDRINUSE') throw new Rejected('LOOPBACK_PORT_BUSY');
    throw error;
  }
  server.on('error', () => stop('SERVER_ERROR'));
  port = server.address().port;
  expires = Date.now() + cfg.runMs;
  try {
    for (const dir of ['requests', 'replies', 'receipts']) await mkdir(join(root, dir), { mode: 0o700 });
    cfg.port = port;
    cfg.host = LOOPBACK;
    cfg.expires = expires;
    cfg.startedAt = now();
    await atomicNew(join(root, 'ready.json'), encode(cfg));
    accepting = true;
    process.stdout.write(JSON.stringify({ event: 'TEST_TRANSPORT_READY', ...cfg }) + '\n');
    process.once('SIGINT', () => stop('SIGINT'));
    process.once('SIGTERM', () => stop('SIGTERM'));
    stopCheck = setInterval(() => {
      if (Date.now() >= expires) stop('RUN_DEADLINE');
      else readJson(join(root, 'stop.json'), 4096, true).then(signal => {
        if (signal?.kind === KIND && signal.instance === cfg.instance) stop('OPERATOR_STOP');
      }).catch(() => stop('STOP_RECEIPT_INVALID'));
    }, 100);
    await done;
    await atomicNew(join(root, 'stopped.json'),
      encode({ kind: KIND, instance: cfg.instance, reason: stopReason, at: now(), requests: seq }));
  } finally {
    clearInterval(stopCheck);
    if (server.listening) stop('EXCHANGE_CLOSED');
    else clearTimeout(stopFallback);
  }
}

async function main() {
  const { operation, parsed } = cli(process.argv.slice(2));
  const root = await privateDir(parsed['private-dir']);
  if (operation === 'serve') return await serve(root, parsed);
  const ready = await readJson(join(root, 'ready.json'), 16_384);
  check(ready.kind === KIND && typeof ready.instance === 'string', 'UNKNOWN_RUN');
  const stopped = await readJson(join(root, 'stopped.json'), 4096, true);
  if (operation === 'status') {
    const requests = [];
    for (const id of (await readdir(join(root, 'requests'))).filter(x => idFormat.test(x)).sort()) {
      const row = await readJson(join(root, 'requests', id, 'envelope.json'), 16_384);
      const terminal = await readJson(join(root, 'receipts', id + '.json'), 4096, true);
      requests.push({ id, stage: row.stage, deadlineMs: row.deadlineMs,
        requestSha256: row.requestSha256, imageCount: row.images.length, terminal: terminal?.outcome ?? null });
    }
    console.log(JSON.stringify({ ready, stopped, requests }));
    return;
  }
  if (operation === 'stop') {
    if (!stopped) await atomicNew(join(root, 'stop.json'),
      encode({ kind: KIND, instance: ready.instance, at: now() }));
    console.log(JSON.stringify({ stopRequested: !stopped, instance: ready.instance }));
    return;
  }
  check(!stopped && Date.now() < ready.expires && !(await readJson(join(root, 'stop.json'), 4096, true)), 'RUN_NOT_AVAILABLE');
  const id = validateId(parsed.id);
  check(/^[A-Za-z0-9_.-]{1,64}$/u.test(parsed.worker ?? ''), 'WORKER_TAG_REQUIRED');
  const request = await readJson(join(root, 'requests', id, 'envelope.json'), 16_384);
  const raw = await readStream(process.stdin, MAX_REPLY);
  check(isObject(parseJson(raw)), 'JSON_OBJECT_REPLY_REQUIRED');
  check(request.id === id && request.kind === KIND && request.instance === ready.instance
    && Date.now() < request.deadlineMs && !(await readJson(join(root, 'receipts', id + '.json'), 4096, true)),
  'REQUEST_NOT_PENDING');
  const output = {
    kind: KIND, instance: ready.instance, id, workerTag: parsed.worker, at: now(),
    requestSha256: request.requestSha256, responseSha256: sha256(raw),
    text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw),
  };
  await atomicNew(join(root, 'replies', id + '.json'), encode(output));
  console.log(JSON.stringify({ submitted: id, workerTag: parsed.worker, responseSha256: output.responseSha256 }));
}

main().catch(error => {
  const code = error instanceof Rejected ? error.message
    : error.code === 'EEXIST' ? 'ALREADY_PUBLISHED'
      : error.code === 'ENOENT' ? 'QUEUE_OR_REQUEST_NOT_FOUND' : 'TRANSPORT_IO_ERROR';
  console.error(JSON.stringify({ error: code }));
  process.exitCode = 1;
});
