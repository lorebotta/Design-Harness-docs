import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, linkSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import test from 'node:test'

process.env.DISABLE_SYSTEM_FONTS_LOAD = '1'
const { createCanvas, loadImage } = await import('@napi-rs/canvas')

const rect = { type: 'rect', x: 0, y: 0, width: 240, height: 128, fill: '#112233' }
const board = (...layers) => ({ width: 240, height: 128, layers })

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'board-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const output = join(dir, 'result.png')
  function run(description) {
    writeFileSync(join(dir, 'board.json'), typeof description === 'string' ? description : JSON.stringify(description))
    const result = spawnSync(process.execPath, [
      '--permission', '--allow-addons', '--allow-fs-read=.',
      '--allow-fs-read=' + dir, '--allow-fs-write=' + dir,
      'src/render.ts', dir, output
    ], { encoding: 'utf8', timeout: 10000, env: { SystemRoot: process.env.SystemRoot } })
    assert.ifError(result.error)
    return result
  }
  async function render(description) {
    const { status, stderr, stdout } = run(description)
    assert.equal(status, 0, stderr)
    if (stderr) assert.match(stderr, /PERM0001/)
    assert.match(stdout, /^[^\r\n]+\r?\n$/)
    const image = await loadImage(readFileSync(output))
    assert.equal(image.width, description.width)
    assert.equal(image.height, description.height)
    const ctx = createCanvas(image.width, image.height).getContext('2d')
    ctx.drawImage(image, 0, 0)
    return { report: JSON.parse(stdout), ctx, pixel: (x, y) => [...ctx.getImageData(x, y, 1, 1).data] }
  }
  function reject(description, reason) {
    const { status, stdout, stderr } = run(description)
    assert.equal(status, 1, stderr)
    assert.equal(stdout, '')
    assert.match(stderr, reason)
    assert.equal(existsSync(output), false)
  }
  return { dir, output, render, reject, run }
}

test('produces a PNG at full resolution in painter order and one report', async t => {
  const { render } = fixture(t)
  const { report, pixel } = await render(board(rect, { ...rect, width: 40, fill: '#ff0000' }))
  assert.deepEqual(report, { width: 240, height: 128, layers: 2, files: [] })
  assert.deepEqual(pixel(39, 20), [255, 0, 0, 255])
  assert.deepEqual(pixel(40, 20), [17, 34, 51, 255])
})

test('rejects malformed, oversized or active input with no output', t => {
  const { reject } = fixture(t)
  reject('{', /JSON/)
  reject(' '.repeat(524289), /dimensione/)
  reject({ ...board(rect), width: 8193 }, /BOARD_STRUCTURE\r?\n$/)
  reject({ ...board(rect), width: 5000, height: 5000 }, /pixel/)
  reject(board(...Array(513).fill(rect)), /BOARD_STRUCTURE\r?\n$/)
  reject(board({ ...rect, onload: 'throw Error()' }), /BOARD_STRUCTURE_LAYER_1/)
  reject(board({ ...rect, fill: 'url(https://example.invalid)' }), /BOARD_STRUCTURE_LAYER_1/)
})

test('keeps an existing destination intact and cleans up temporary files', t => {
  const { dir, output, run } = fixture(t)
  writeFileSync(output, 'keep')
  const { status, stderr } = run(board(rect))
  assert.equal(status, 1)
  assert.match(stderr, /output/)
  assert.equal(readFileSync(output, 'utf8'), 'keep')
  assert.deepEqual(readdirSync(dir).sort(), ['board.json', 'result.png'])
})

test('refuses hard-linked input even for board.json', t => {
  const { dir, reject } = fixture(t)
  writeFileSync(join(dir, 'copy'), '')
  linkSync(join(dir, 'copy'), join(dir, 'board.json'))
  reject(board(rect), /collegamento/)
})

test('draws curves and rejects markup and malformed path data', async t => {
  const { render, reject } = fixture(t)
  const path = { type: 'path', d: 'M0 0 L100 0 Q100 100 0 100 Z', fill: '#ffffffff' }
  for (const d of ['M0 0 L2 Z', '<svg onload="bad"/>', 'M0 0 L90000 0', 'M0 0 ' + 'L1 2 '.repeat(512)]) {
    reject(board({ ...path, d }), /BOARD_PATH_LAYER_1/)
  }
  const { pixel } = await render(board(path))
  assert.deepEqual(pixel(15, 15), [255, 255, 255, 255])
  assert.deepEqual(pixel(95, 95), [0, 0, 0, 0])
})

test('uses the staged font for both lines, rejects missing glyphs and overflow', async t => {
  const { dir, render, reject } = fixture(t)
  const label = { ...rect, type: 'text', font: 'local.ttf', text: 'È più\nCaffè', size: 32, align: 'right' }
  reject(board(label), /assente/)
  writeFileSync(join(dir, label.font), 'invalid')
  reject(board(label), /font/i)

  const systemFont = process.env.BOARD_TEST_FONT ?? (process.platform === 'win32'
    ? 'C:/Windows/Fonts/arial.ttf'
    : '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
  copyFileSync(systemFont, join(dir, label.font))
  reject(board({ ...label, text: '\u{10ffff}' }), /BOARD_GLYPH_LAYER_1/)
  for (const change of [{ width: 10 }, { height: 35 }, { x: 5 }]) {
    reject(board({ ...label, ...change }), /BOARD_TEXT_(WIDTH|HEIGHT|BOUNDS)_LAYER_1/)
  }
  const { ctx, report } = await render(board(label))
  assert.deepEqual(report.files, [label.font])
  assert.equal(ctx.getImageData(0, 0, 100, 128).data.some(Boolean), false)
  assert.ok(ctx.getImageData(140, 0, 100, 38).data.some(Boolean))
  assert.ok(ctx.getImageData(140, 40, 100, 38).data.some(Boolean))
})

const image = { type: 'image', file: 'pair.png', x: 0, y: 0, width: 120, height: 120 }

test('a shared PNG copy contains the artwork without private text chunks', async t => {
  const { dir, run, output } = fixture(t)
  const original = createCanvas(3, 2)
  const ctx = original.getContext('2d')
  ctx.fillStyle = '#fad173'
  ctx.fillRect(1, 0, 1, 2)
  const raw = original.toBuffer('image/png')
  const chunk = Buffer.from('tEXtComment\0PRIVATE_METADATA')
  const size = Buffer.alloc(4), sum = Buffer.alloc(4)
  size.writeUInt32BE(chunk.length - 4)
  sum.writeUInt32BE(crc32(chunk))
  const input = Buffer.concat([raw.subarray(0, -12), size, chunk, sum, raw.subarray(-12)])
  writeFileSync(join(dir, 'original.png'), input)
  const result = run({ operation: 'normalize', format: 'png' })
  assert.equal(result.status, 0, result.stderr)
  const working = readFileSync(output)
  assert.ok(!working.includes('PRIVATE_METADATA'))
  assert.deepEqual(readFileSync(join(dir, 'original.png')), input)
  const copy = createCanvas(3, 2).getContext('2d')
  copy.drawImage(await loadImage(working), 0, 0)
  assert.deepEqual(copy.getImageData(0, 0, 3, 2).data, ctx.getImageData(0, 0, 3, 2).data)
})

test('normalization rejects damaged JPEG, animated WebP and inconsistent dimensions', async t => {
  const { dir, run, reject, output } = fixture(t)
  const normalize = { operation:'normalize', format:'webp' }
  const jpeg = createCanvas(8, 4).toBuffer('image/jpeg')
  writeFileSync(join(dir, 'original.jpeg'), jpeg.subarray(0, -2))
  reject({ ...normalize, format:'jpeg' }, /JPEG/)
  const webp = createCanvas(8, 4).toBuffer('image/webp', 100)
  const header = webp.indexOf('VP8X')
  const frame = webp.indexOf('VP8L')
  assert.equal(header, 12)
  assert.ok(frame > header)
  const path = join(dir, 'original.webp')
  for (const [pos, value] of [[4, 0], [header+8, 2], [header+12, 8], [frame+10, 0x3f]]) {
    const invalid = Buffer.from(webp)
    invalid[pos] = value
    writeFileSync(path, invalid)
    reject(normalize, /WebP|pixel/)
  }
  const animated = Buffer.concat([webp, Buffer.from('ANMF\0\0\0\0')])
  animated.writeUInt32LE(animated.length-8, 4)
  writeFileSync(path, animated)
  reject(normalize, /WebP/)
  writeFileSync(path, webp)
  reject({ ...normalize, layers:[] }, /BOARD_STRUCTURE/)
  assert.equal(run(normalize).status, 0)
  const decoded = await loadImage(readFileSync(output))
  assert.deepEqual([decoded.width, decoded.height], [8, 4])
})

test('only the separate photo operation can adjust brightness, with alpha intact', async t => {
  const { dir, render, reject } = fixture(t)
  const photo = createCanvas(32, 16)
  const source = photo.getContext('2d')
  source.fillStyle = '#80402080'
  source.fillRect(16, 0, 16, 16)
  writeFileSync(join(dir, 'original.png'), photo.toBuffer('image/png'))
  const derivative = { operation:'derive', width:64, height:64, focusX:1, focusY:0.5, brightness:150 }
  reject({ ...derivative, brightness:151 }, /BOARD_STRUCTURE/)
  reject({ ...derivative, layers:[rect] }, /BOARD_STRUCTURE/)
  reject(board({ ...image, brightness:110 }), /BOARD_STRUCTURE_LAYER_1/)
  const { pixel } = await render(derivative)
  const [red, green, blue, alpha] = pixel(10, 32)
  assert.equal(alpha, 128)
  assert.ok(Math.abs(red - 192) <= 2 && Math.abs(green - 96) <= 2 && Math.abs(blue - 48) <= 2)
})

test('crops both PNG and JPEG on the focal point without changing the source', async t => {
  const { dir, render } = fixture(t)
  const pair = createCanvas(200, 80)
  const ctx = pair.getContext('2d')
  ctx.fillStyle = '#ff0000'
  ctx.fillRect(0, 0, 100, 80)
  ctx.fillStyle = '#0000ff'
  ctx.fillRect(100, 0, 100, 80)
  const png = pair.toBuffer('image/png')
  writeFileSync(join(dir, image.file), png)
  writeFileSync(join(dir, 'pair.jpg'), pair.toBuffer('image/jpeg'))
  const { report, pixel } = await render(board(
    { ...image, focusX: 0 }, { ...image, file: 'pair.jpg', x: 120, focusX: 1 }
  ))
  assert.deepEqual(report.files, ['pair.png', 'pair.jpg'])
  assert.deepEqual(pixel(115, 55), [255, 0, 0, 255])
  assert.ok(pixel(125, 55)[2] > 245)
  assert.deepEqual(readFileSync(join(dir, image.file)), png)
})

test('refuses traversal, remote references, links, impostors and oversized raster headers', t => {
  const { dir, reject } = fixture(t)
  for (const file of ['../file.png', '..\\file.png', 'https://example.invalid/a.png', 'C:\\file.png', 'con.png', 'file.svg']) {
    reject(board({ ...image, file }), /BOARD_STRUCTURE_LAYER_1/)
  }
  reject(board(image), /assente/)
  const path = join(dir, image.file)
  writeFileSync(path, '<svg onload="bad"/>')
  reject(board(image), /immagine/i)
  const oversized = createCanvas(8, 8).toBuffer('image/png')
  oversized.writeUInt32BE(50000, 16)
  writeFileSync(path, oversized)
  reject(board(image), /pixel/)
  linkSync(path, join(dir, 'copy'))
  reject(board(image), /collegamento/)
})

test('rejects cumulative painting beyond the board workload', t => {
  const { reject } = fixture(t)
  reject(board(...Array(9).fill({ ...rect, width: 4000, height: 4000 })), /carico/)
})

test('only an explicit type range allows the compositor to fit text inside its assigned box', t => {
  const { dir, run } = fixture(t)
  const layer={...rect,type:'text',font:'proof.ttf',text:'Carta e inchiostro',width:200,height:28,size:40}
  copyFileSync('../../apps/desktop/public/fonts/IBMPlexSans_400Regular.ttf', join(dir, layer.font))
  assert.match(run(board(layer)).stderr,/BOARD_TEXT_HEIGHT/)
  assert.equal(run(board({...layer,minSize:16})).status,0)
  assert.match(run(board({...layer,minSize:36})).stderr,/BOARD_TEXT_HEIGHT/)
  assert.match(run(board({...layer,minSize:41})).stderr,/BOARD_STRUCTURE/)
  assert.match(run(board({...layer,minSize:16,text:'\u{10ffff}'})).stderr,/BOARD_GLYPH/)
})

test('diagnostics identify the one-based layer without disclosing material or text', t => {
  const { dir, run } = fixture(t)
  const label = { ...rect, type: 'text', font: 'private.ttf', text: 'Private\nCaffè', size: 32 }
  copyFileSync('../../apps/desktop/public/fonts/IBMPlexSans_400Regular.ttf', join(dir, label.font))
  function diagnostic(layer) {
    const { status, stderr, stdout } = run(board(rect, rect, layer))
    assert.equal(status, 1)
    assert.equal(stdout, '')
    assert.doesNotMatch(stderr, /private|Caffè/i)
    return stderr.trim().split('\n').at(-1)
  }
  assert.equal(diagnostic({ ...label, height: 20 }), 'BOARD_TEXT_HEIGHT_LAYER_3_NEEDS_78')
  const width = diagnostic({ ...label, width: 10 })
  assert.match(width, /^BOARD_TEXT_WIDTH_LAYER_3_NEEDS_[1-9]\d+$/)
  assert.equal(diagnostic({ ...label, width: 10, text: 'Caffè\nPrivate' }), width)
  assert.match(diagnostic({ ...label, lineHeight: 1 }), /^BOARD_TEXT_LINE_HEIGHT_LAYER_3_NEEDS_[1-9]\d+$/)
  assert.equal(diagnostic({ ...label, y: 1 }), 'BOARD_TEXT_BOUNDS_LAYER_3')
  assert.equal(diagnostic({ ...label, text: '\u{10ffff}' }), 'BOARD_GLYPH_LAYER_3')
  assert.equal(diagnostic({ type: 'path', d: 'Private', fill: rect.fill }), 'BOARD_PATH_LAYER_3')
  assert.equal(diagnostic({ ...label, private: 'Private' }), 'BOARD_STRUCTURE_LAYER_3')
})

test('applies the declared text language per layer without changing the legacy next layer', async t => {
  const { dir, render } = fixture(t)
  const font = 'IBMPlexSans_400Regular.ttf'
  copyFileSync('../../apps/desktop/public/fonts/' + font, join(dir, font))
  // This shipped Plex face exposes different Cyrillic local forms for Bulgarian.
  const label = { type:'text', text:'София', font, size:32, x:0, y:0, width:200, height:50, fill:'#111111' }
  const { ctx } = await render({width:200,height:200,layers:[
    label, {...label, y:50, lang:'bg'}, {...label, y:100}, {...label, y:150, lang:'it-IT'}
  ]})
  const row = y => Buffer.from(ctx.getImageData(0,y,200,50).data)
  assert(row(0).some(x => x)) // not two identical blank crops
  assert.notDeepEqual(row(0),row(50))
  assert.deepEqual(row(0),row(100)) // no carry-over from the Bulgarian layer
  assert.deepEqual(row(0),row(150))
})

test('accepts a bounded language/script/region on text only, not a host override or free-form value', async t => {
  const { dir, render, reject } = fixture(t)
  const font = 'IBMPlexSans_400Regular.ttf'
  copyFileSync('../../apps/desktop/public/fonts/' + font, join(dir, font))
  const label = { ...rect, type:'text', font, text:'Abc', size:20 }
  for(const lang of ['inherit','en_US','bg-x-private','en-US\n','bg-Latn-1234',{},null]){
    reject(board({...label,lang}), /BOARD_STRUCTURE_LAYER_1/)
  }
  reject(board({...rect,lang:'it'}), /BOARD_STRUCTURE_LAYER_1/)
  const { report } = await render(board({...label,lang:'sr-Latn-RS'},{...label,lang:'es-419'}))
  assert.deepEqual(report.files,[font])
})
