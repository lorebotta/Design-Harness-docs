import { basename } from 'node:path'
import { z } from 'zod'
import { BoardError, localDirectory, publish, rasterPixels, readLocal } from './files.ts'

delete process.env.NAPI_RS_NATIVE_LIBRARY_PATH
process.env.DISABLE_SYSTEM_FONTS_LOAD = '1'
const { createCanvas, loadImage } = await import('@napi-rs/canvas')

const side = z.int().min(1).max(8192)
const focus = z.number().min(0).max(1).default(0.5)
const derivative = z.strictObject({
  operation: z.literal('derive'), width: side, height: side,
  focusX: focus, focusY: focus, brightness: z.int().min(50).max(150)
})
const normalization = z.strictObject({ operation: z.literal('normalize'), format: z.enum(['jpeg', 'webp', 'png']) })

async function render(input: string, output: string) {
  const dir = localDirectory(input)
  const bytes = readLocal(dir, 'board.json', 4096)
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
    const scale = Math.min(image.width / width, image.height / height)
    const sw = width * scale
    const sh = height * scale
    const sx = Math.max(0, Math.min(image.width - sw, focusX * image.width - sw / 2))
    const sy = Math.max(0, Math.min(image.height - sh, focusY * image.height - sh / 2))
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, width, height)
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
  throw new BoardError('BOARD_STRUCTURE')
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
