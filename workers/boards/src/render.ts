import { basename } from 'node:path'
import type { Image, SKRSContext2D } from '@napi-rs/canvas'
import { Blob, Face, Font } from 'harfbuzzjs'
import { z } from 'zod'
import { BoardError, localDirectory, publish, rasterPixels, readLocal } from './files.ts'

delete process.env.NAPI_RS_NATIVE_LIBRARY_PATH
process.env.DISABLE_SYSTEM_FONTS_LOAD = '1'
const { createCanvas, GlobalFonts, loadImage, Path2D } = await import('@napi-rs/canvas')

const side = z.int().min(1).max(8192)
const coord = z.number().min(-8192).max(8192)
const box = { x: coord, y: coord, width: side, height: side }
const fill = z.string().regex(/^#[0-9a-f]{6}([0-9a-f]{2})?$/i)
const filename = z.string().max(128).regex(/^(?!(?:con|nul|aux|prn|com\d|lpt\d)\.)[a-z0-9_-]+\.[a-z]+$/i)
const textLayer = z.strictObject({
  type: z.literal('text'), ...box, fill,
  font: filename.regex(/\.(ttf|otf)$/i),
  size: z.number().min(1).max(512),
  // Deliberately bounded BCP 47 subset: language, optional script and region.
  // Never inherit a host locale or carry a private-use/extension payload.
  lang: z.string().max(12).regex(/^[A-Za-z]{2,3}(?:-[A-Za-z]{4})?(?:-(?:[A-Za-z]{2}|[0-9]{3}))?$/u).optional(),
  minSize: z.int().min(1).max(512).optional(),
  lineHeight: side.optional(),
  align: z.enum(['left', 'center', 'right']).default('left'),
  text: z.string().min(1).max(4096).regex(/^[^\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029]+$/u)
})
const focus = z.number().min(0).max(1).default(0.5)
const imageLayer = z.strictObject({
  type: z.literal('image'), ...box, file: filename.regex(/\.(png|jpe?g)$/i),
  focusX: focus, focusY: focus, fit: z.enum(['cover','contain']).optional()
})
const derivative = z.strictObject({
  operation: z.literal('derive'), width: side, height: side,
  focusX: focus, focusY: focus, brightness: z.int().min(50).max(150)
})
const normalization = z.strictObject({ operation: z.literal('normalize'), format: z.enum(['jpeg', 'webp', 'png']) })
const board = z.strictObject({
  width: side,
  height: side,
  layers: z.array(z.discriminatedUnion('type', [
    textLayer, imageLayer,
    z.strictObject({ type: z.literal('rect'), ...box, fill }),
    z.strictObject({ type: z.literal('path'), d: z.string().max(8192), fill })
  ])).min(1).max(512)
})

const arity = new Map([['M', 2], ['L', 2], ['Q', 4], ['C', 6], ['Z', 0]])
function pathData(d: string, index: number) {
  const commands = d.trim().split(/(?=[MLQCZ])/)
  if (!d.trim().startsWith('M') || commands.length > 256) throw new BoardError(`BOARD_PATH_LAYER_${index}`)
  for (const command of commands) {
    const count = arity.get(command[0])
    const args = command.slice(1).trim()
    const values = args ? args.split(/,|[ \t\n\r]+/).map(v => v.trim()) : []
    if (values.length !== count || values.some(v => !/^-?\d+(?:\.\d+)?$/.test(v) || Math.abs(Number(v)) > 8192)) {
      throw new BoardError(`BOARD_PATH_LAYER_${index}`)
    }
  }
  return new Path2D(d)
}

function placeText(ctx: SKRSContext2D, layer: z.infer<typeof textLayer>, font: Font, index: number, paint: boolean) {
  const { x, y, width, height, size, lineHeight = Math.ceil(size * 1.2) } = layer
  const lines = layer.text.normalize('NFC').split('\n')
  if (x < 0 || y < 0 || x + width > ctx.canvas.width || y + height > ctx.canvas.height) {
    throw new BoardError(`BOARD_TEXT_BOUNDS_LAYER_${index}`)
  }
  const needs = (dimension: 'HEIGHT' | 'LINE_HEIGHT' | 'WIDTH', value: number) =>
    new BoardError(`BOARD_TEXT_${dimension}_LAYER_${index}_NEEDS_${Math.ceil(value)}`)
  if (lines.length * lineHeight > height) throw needs('HEIGHT', lines.length * lineHeight)

  // Reset for every layer, including the untagged one after a tagged passage.
  ctx.lang = layer.lang ?? 'it'
  ctx.font = `${size}px "${layer.font}"`
  let requiredWidth = 0
  for (const [i, line] of lines.entries()) {
    if (!line) continue
    for (const character of line) {
      if (!font.nominalGlyph(character.codePointAt(0)!)) throw new BoardError(`BOARD_GLYPH_LAYER_${index}`)
    }
    const m = ctx.measureText(line)
    const inset = Math.max(0, m.actualBoundingBoxLeft)
    const span = inset + Math.max(m.width, m.actualBoundingBoxRight)
    const baseline = i * lineHeight + (lineHeight + m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2
    requiredWidth = Math.max(requiredWidth, span)
    if (span > width) continue
    if (baseline < m.actualBoundingBoxAscent) {
      throw needs('LINE_HEIGHT', (2 * m.actualBoundingBoxAscent - m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) / (2 * i + 1))
    }
    if (baseline + m.actualBoundingBoxDescent > height) throw needs('HEIGHT', baseline + m.actualBoundingBoxDescent)
    const align = { left: 0, center: 0.5, right: 1 }[layer.align]
    if (paint) ctx.fillText(line, x + inset + align * (width - span), y + baseline)
  }
  if (requiredWidth > width) throw needs('WIDTH', requiredWidth)
}

function drawText(ctx: SKRSContext2D, layer: z.infer<typeof textLayer>, font: Font, index: number) {
  if (layer.minSize === undefined) return placeText(ctx, layer, font, index, true)
  if (layer.minSize > layer.size || !Number.isInteger(layer.size)) throw new BoardError('BOARD_STRUCTURE_LAYER_' + index)
  // Only an author-specified range permits resizing. Measure without painting
  // so a failed multi-line pass leaves no fragments in the final composition.
  let low = layer.minSize, high = layer.size
  while (low < high) {
    const size = Math.ceil((low + high) / 2)
    try {
      placeText(ctx, { ...layer, size }, font, index, false)
      low = size
    } catch (error) {
      if (!(error instanceof BoardError && /^BOARD_TEXT_(?:WIDTH|HEIGHT|LINE_HEIGHT)_LAYER_/.test(error.message))) throw error
      high = size - 1
    }
  }
  placeText(ctx, { ...layer, size: low }, font, index, true)
}

function drawImage(ctx: SKRSContext2D, layer: z.infer<typeof imageLayer>, image: Image) {
  const { x, y, width, height, focusX, focusY } = layer
  if (layer.fit === 'contain') {
    const ratio = Math.min(width / image.width, height / image.height)
    const w = image.width * ratio, h = image.height * ratio
    ctx.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h)
    return
  }
  const scale = Math.min(image.width / width, image.height / height)
  const sw = width * scale
  const sh = height * scale
  const sx = Math.max(0, Math.min(image.width - sw, focusX * image.width - sw / 2))
  const sy = Math.max(0, Math.min(image.height - sh, focusY * image.height - sh / 2))
  ctx.drawImage(image, sx, sy, sw, sh, x, y, width, height)
}

async function render(input: string, output: string) {
  const dir = localDirectory(input)
  const bytes = readLocal(dir, 'board.json', 524288)
  const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  if (raw?.operation === 'normalize') {
    const request = normalization.safeParse(raw)
    if (!request.success) throw new BoardError('BOARD_STRUCTURE')
    const file = 'original.' + request.data.format
    const data = readLocal(dir, file, 16 * 1024 * 1024)
    if (request.data.format === 'jpeg' && (data.length < 4 || data.readUInt16BE(data.length - 2) !== 0xffd9)) {
      throw new BoardError('JPEG incompleto')
    }
    const pixels = rasterPixels(file, data)
    const image = await loadImage(data)
    const { width, height } = image
    if (width * height !== pixels || width > 8192 || height > 8192) throw new BoardError('Dimensioni immagine incoerenti')
    const canvas = createCanvas(width, height)
    canvas.getContext('2d').drawImage(image, 0, 0)
    publish(output, canvas.toBuffer('image/png'))
    return { width, height, files: [file], operation: 'normalize' }
  }
  if (raw?.operation === 'derive') {
    const request = derivative.safeParse(raw)
    if (!request.success) throw new BoardError('BOARD_STRUCTURE')
    const { width, height, focusX, focusY, brightness } = request.data
    if (width * height > 16_000_000) throw new BoardError('Troppi pixel')
    const file = 'original.png'
    const data = readLocal(dir, file, 16 * 1024 * 1024)
    const pixels = rasterPixels(file, data)
    const image = await loadImage(data)
    if (image.width * image.height !== pixels) throw new BoardError('Dimensioni immagine incoerenti')
    const canvas = createCanvas(width, height)
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    drawImage(ctx, { type: 'image', file, x: 0, y: 0, width, height, focusX, focusY }, image)
    if (brightness !== 100) {
      const rgba = ctx.getImageData(0, 0, width, height)
      const gain = brightness / 100
      for (let i = 0; i < rgba.data.length; i += 4) {
        rgba.data[i] *= gain
        rgba.data[i + 1] *= gain
        rgba.data[i + 2] *= gain
      }
      ctx.putImageData(rgba, 0, 0)
    }
    publish(output, canvas.toBuffer('image/png'))
    return { width, height, files: [file], operation: 'derive' }
  }
  if (Array.isArray(raw?.layers) && raw.layers.length > 512) throw new BoardError('BOARD_STRUCTURE')
  const result = board.safeParse(raw)
  if (!result.success) {
    const [field, i] = result.error.issues[0].path
    throw new BoardError(field === 'layers' && typeof i === 'number' ? `BOARD_STRUCTURE_LAYER_${i + 1}` : 'BOARD_STRUCTURE')
  }
  const { width, height, layers } = result.data
  if (width * height > 16_000_000) throw new BoardError('Troppi pixel')
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  const fonts = new Map<string, Font>()
  const images = new Map<string, Image>()
  let remainingPixels = 32_000_000
  let remainingBytes = 64 * 1024 * 1024
  let characters = 0
  let paintArea = 0
  for (const [i, layer] of layers.entries()) {
    if (layer.type === 'path') {
      const path = pathData(layer.d, i + 1)
      const [x0, y0, x1, y1] = path.getBounds()
      paintArea += (x1 - x0) * (y1 - y0)
      if (paintArea > 128_000_000) throw new BoardError('Limite di carico superato')
      ctx.fillStyle = layer.fill
      ctx.fill(path)
      continue
    }
    paintArea += layer.width * layer.height
    if (paintArea > 128_000_000) throw new BoardError('Limite di carico superato')
    if (layer.type === 'image') {
      let image = images.get(layer.file)
      if (!image) {
        const data = readLocal(dir, layer.file, Math.min(16 * 1024 * 1024, remainingBytes))
        remainingBytes -= data.length
        const pixels = rasterPixels(layer.file, data)
        remainingPixels -= pixels
        if (images.size >= 64 || remainingPixels < 0) throw new BoardError('Limite immagini superato')
        image = await loadImage(data)
        if (image.width * image.height !== pixels) throw new BoardError('Dimensioni immagine incoerenti')
        images.set(layer.file, image)
      }
      drawImage(ctx, layer, image)
      continue
    }
    ctx.fillStyle = layer.fill
    if (layer.type === 'text') {
      characters += layer.text.length
      if (characters > 32768) throw new BoardError('Troppi caratteri')
      let font = fonts.get(layer.font)
      if (!font) {
        const data = readLocal(dir, layer.font, Math.min(8 * 1024 * 1024, remainingBytes))
        remainingBytes -= data.length
        if (fonts.size >= 16 || data.length < 12 ||
            ![0x00010000, 0x4f54544f].includes(data.readUInt32BE()) || !GlobalFonts.register(data, layer.font)) {
          throw new BoardError('Font non valido o limite font raggiunto')
        }
        font = new Font(new Face(new Blob(data)))
        fonts.set(layer.font, font)
      }
      drawText(ctx, layer, font, i + 1)
    } else ctx.fillRect(layer.x, layer.y, layer.width, layer.height)
  }
  publish(output, canvas.toBuffer('image/png'))
  return { width, height, layers: layers.length, files: [...fonts.keys(), ...images.keys()] }
}

try {
  const [, , input, output] = process.argv
  if (process.argv.length !== 4 || !input || !/^[^:]+\.png$/i.test(basename(output))) {
    throw new BoardError('Uso: node src/render.ts <cartella-ingresso> <output.png>')
  }
  console.log(JSON.stringify(await render(input, output)))
} catch (error) {
  console.error(error instanceof BoardError ? error.message : error instanceof SyntaxError ? 'JSON non valido' : 'Errore di lettura o rendering')
  process.exitCode = 1
}
