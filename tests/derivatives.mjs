import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

process.env.DISABLE_SYSTEM_FONTS_LOAD = '1'
const {createCanvas, loadImage} = createRequire(new URL('../workers/boards/package.json', import.meta.url))('@napi-rs/canvas')
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'harness-derive-'))
  t.after(() => rmSync(dir, {recursive: true, force: true}))
  function rpc(op, input, error) {
    const result = spawnSync(process.env.DESIGN_HARNESS_BIN, ['ui'], {
      env: {...process.env, DESIGN_HARNESS_HOME: join(dir, 'home')},
      input: JSON.stringify({v:1, id:'check', op, input}), encoding:'utf8', timeout:30000
    })
    assert.ifError(result.error)
    assert.equal(result.status, 0, result.stderr)
    const response = JSON.parse(result.stdout)
    if (error) {
      assert.equal(response.error?.code, error, result.stdout)
      return
    }
    assert.equal(response.ok, true, result.stdout)
    return response.output
  }
  const project = rpc('project.create', {name:'Materiali'})
  const library = (command, error) => rpc('library', {...project, command}, error)
  const canvas = createCanvas(32, 16)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#804020'
  ctx.fillRect(0, 0, 16, 16)
  ctx.fillStyle = '#204080'
  ctx.fillRect(16, 0, 16, 16)
  const png = canvas.toBuffer('image/png')
  const file = join(dir, 'original.png')
  writeFileSync(file, png)
  const source = {
    id:'original', image_id:'original.png', sha256:sha(png), role:'asset',
    origin:'Archivio privato', criterion:'Conservare il soggetto', task:'ritaglio', limits:'Solo sito locale',
    permissions:{local:true, index:true, vision:true, external:false},
    material:{kind:'photo', identification:'Prova sintetica', license:'Autorizzazione privata',
      metadata_url:'https://example.invalid/photo', modify:true, website:true, distribute:false}
  }
  const derive = {action:'derive', parent_id:'original', id:'preview', width:64, height:64}
  const vaults = join(dir, 'home', 'vaults')
  const blob = digest => readFileSync(join(vaults, readdirSync(vaults)[0], 'blobs', digest))
  return {library, source, derive, file, png, canvas, blob}
}

test('Un file locale non può attribuirsi la prova di una ricerca web', t => {
  const {library, source, file} = setup(t)
  source.material.report_sha256 = 'a'.repeat(64)
  library({action:'import', file, source}, 'UNVERIFIED_REPORT')
})

test('Due ritagli dall’originale archiviato, provenienza e permessi alla riapertura', async t => {
  const {library, source, derive, file, png} = setup(t)
  library({action:'import', file, source})
  writeFileSync(file, 'changed')
  const picture = id => Buffer.from(library({action:'picture', id}).png, 'base64')
  const first = library({...derive, focus_x:0, brightness:125})
  assert.equal(first.source.image_id, 'preview.png')
  assert.equal(first.source.derivation.parent_sha256, source.sha256)
  assert.deepEqual(first.source.derivation, {
    parent_id:'original', parent_sha256:source.sha256, width:64, height:64,
    focus_x:0, focus_y:0.5, brightness:125, interpolation:'canvas-high'
  })
  assert.deepEqual(first.source.permissions, source.permissions)
  assert.deepEqual(first.source.material, source.material)
  const second = library({...derive, id:'thumb', width:8, height:8, focus_x:1})
  assert.deepEqual(picture('original'), png)
  const list = library({action:'list'}).sources
  for (const [result, side, expected] of [[first,64,[160,80,40,255]], [second,8,[32,64,128,255]]]) {
    const bytes = picture(result.source.id)
    assert.equal(sha(bytes), result.sha256)
    assert.deepEqual(list.find(s => s.id === result.source.id), result.source)
    const image = await loadImage(bytes)
    assert.deepEqual([image.width,image.height], [side,side])
    const ctx = createCanvas(side,side).getContext('2d')
    ctx.drawImage(image, 0, 0)
    assert.deepEqual([...ctx.getImageData(side/2,side/2,1,1).data], expected)
  }
  const search = {action:'search', query:{task:'ritaglio'}}
  assert.deepEqual(library({...search, external:true}).matches, [])
  const match = library(search).matches.find(m => m.id === 'preview')
  assert.deepEqual(match.material, {kind:'photo', modify:true, website:true, distribute:false})
  assert.equal(JSON.stringify(match).includes('privata'), false)
  library({...derive, parent_id:'preview', id:'again'}, 'DERIVATION_DENIED')
  library({...derive, id:'invalid', focus_x:1.5}, 'INVALID_DERIVATION')
  library({...derive, id:'large', width:5000, height:5000}, 'INVALID_DERIVATION')
  library(derive, 'DUPLICATE_SOURCE')
  writeFileSync(file, png)
  const {material, ...legacy} = source
  library({action:'import', file, source:{...legacy, id:'alias', image_id:'alias.png'}}, 'MATERIAL_CONFLICT')
  library({action:'import', file, source:first.source}, 'DERIVATION_DENIED')
  library({action:'import', file, source:{...legacy, id:'hidden', image_id:'hidden.png', role:'holdout'}})
  library({...derive, id:'hidden-copy'}, 'UNKNOWN_SOURCE')
  library({action:'picture', id:'preview'}, 'UNKNOWN_SOURCE')
  assert.equal(library(search).matches.some(m => m.id === 'thumb'), false)
})

test('Il formato storico rimane leggibile senza guadagnare il permesso di modifica', t => {
  const {library, source, derive, file} = setup(t)
  delete source.material
  library({action:'import', file, source})
  const original = library({action:'search', query:{task:'ritaglio'}}).matches.find(m => m.id === source.id)
  assert.equal('material' in original, false)
  library(derive, 'DERIVATION_DENIED')
})

test('Il logo resta intatto anche se si tenta di autorizzare il ritocco o di riclassificarlo', t => {
  const {library, source, derive, file} = setup(t)
  source.material.kind = 'logo'
  library({action:'import', file, source}, 'INVALID_MATERIAL')
  source.material.modify = false
  library({action:'import', file, source})
  library(derive, 'DERIVATION_DENIED')
  Object.assign(source.material, {kind:'photo', modify:true})
  library({action:'import', file, source:{...source, id:'alias', image_id:'alias.png'}}, 'MATERIAL_CONFLICT')
})

test('Una foto modificabile solo in locale resta fuori dai materiali per il sito', t => {
  const {library, source, derive, file} = setup(t)
  const original = {action:'import', file, source}
  const invalid = material => library({...original, source:{...source, material:{...source.material,...material}}}, 'INVALID_MATERIAL')
  invalid({metadata_url:'file:///home'})
  invalid({identification:'  '})
  invalid({license:''})
  source.material.website = false
  library(original)
  assert.equal(library(derive).source.material.website, false)
  assert.deepEqual(library({action:'search', query:{task:'ritaglio'}}).matches, [])
})

test('Un originale malformato o privo di diritti espliciti non crea una scheda', t => {
  const {library, source, canvas, file} = setup(t)
  const jpeg = canvas.toBuffer('image/jpeg')
  const webp = canvas.toBuffer('image/webp')
  for (const full of [jpeg, webp]) {
    const bytes = full.subarray(0, -2)
    writeFileSync(file, bytes)
    library({action:'import', file, source:{...source, sha256:sha(bytes)}}, 'BOARD_RENDER_REJECTED')
  }
  writeFileSync(file, jpeg)
  source.sha256 = sha(jpeg)
  const {material, ...legacy} = source
  library({action:'import', file, source:legacy}, 'INVALID_VISUAL_CAPTURE')
  library({action:'import', file, source:{...source, image_id:'wrong.jpg'}}, 'PNG_WORKING_NAME_REQUIRED')
  library({action:'import', file, source:{...source, original:{format:'jpeg', sha256:source.sha256}}}, 'DERIVATION_DENIED')
  assert.equal(library({action:'list'}).sources.some(s => s.id === source.id), false)
})

for (const [format,kind] of [['jpeg','photo'], ['webp','logo']]) {
  test(format + ' conserva i byte originali e i pixel della copia di lavoro', async t => {
    const {library, source, derive, file, canvas, blob} = setup(t)
    if (kind === 'logo') {
      canvas.getContext('2d').clearRect(1, 1, 4, 4)
      Object.assign(source.material, {kind, modify:false})
    }
    const original = canvas.toBuffer('image/' + format, 90)
    const path = file + '.' + format
    writeFileSync(path, original)
    const request = {action:'import', file:path, source}
    library(request, 'SOURCE_CHANGED')
    source.sha256 = sha(original)
    const result = library(request)
    assert.deepEqual(result.original, {format, sha256:source.sha256})
    const item = library({action:'list'}).sources.find(s => s.id === source.id)
    assert.deepEqual(item.original, result.original)
    assert.deepEqual(item.material, source.material)
    assert.notEqual(result.sha256, source.sha256)
    writeFileSync(path, 'changed')
    assert.deepEqual(blob(source.sha256), original)
    const working = Buffer.from(library({action:'picture',id:source.id}).png, 'base64')
    assert.equal(sha(working), result.sha256)
    assert.equal(working.subarray(0,8).toString('hex'), '89504e470d0a1a0a')
    async function pixels(bytes) {
      const image = await loadImage(bytes)
      assert.deepEqual([image.width,image.height], [32,16])
      const ctx = createCanvas(32,16).getContext('2d')
      ctx.drawImage(image, 0, 0)
      return ctx.getImageData(0,0,32,16).data
    }
    assert.deepEqual(await pixels(working), await pixels(original))
    if (kind === 'photo') assert.equal(library(derive).source.derivation.parent_sha256, result.sha256)
    else library(derive, 'DERIVATION_DENIED')
    writeFileSync(file, working)
    const alias = {...source, id:'copy', image_id:'copy.png'}
    library({action:'import',file,source:{...alias,sha256:result.sha256}}, 'MATERIAL_CONFLICT')
    writeFileSync(path, original)
    library({...request,source:alias}, 'MATERIAL_CONFLICT')
    library({...request,source:{...alias,role:'holdout'}})
    library({action:'picture',id:source.id}, 'UNKNOWN_SOURCE')
    library({action:'picture',id:derive.id}, 'UNKNOWN_SOURCE')
  })
}
