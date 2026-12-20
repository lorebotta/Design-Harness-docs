import { linkSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

export class BoardError extends Error {}

export function localDirectory(path: string) {
  const full = resolve(path)
  if (process.platform === 'win32' && !/^[a-z]:\\/i.test(full)) throw new BoardError('Percorso locale richiesto')
  if (!lstatSync(full).isDirectory() || relative(full, realpathSync.native(full))) {
    throw new BoardError('Cartella assente o collegamento')
  }
  return full
}

export function readLocal(dir: string, name: string, limit: number) {
  const path = join(dir, name)
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) throw new BoardError('File assente o non autorizzato')
  if (!stat.isFile() || stat.nlink !== 1) throw new BoardError('File non regolare o collegamento')
  if (stat.size < 1 || stat.size > limit) throw new BoardError('File di dimensione non ammessa')
  return readFileSync(path)
}

export function publish(output: string, png: Buffer) {
  // Linking the finished file on the same volume fails atomically if the destination exists.
  const temp = mkdtempSync(join(localDirectory(dirname(output)), '.board-'))
  try {
    const file = join(temp, 'board.png')
    writeFileSync(file, png, { mode: 0o600, flag: 'wx' })
    linkSync(file, output)
  } catch {
    throw new BoardError('Creazione output fallita o destinazione già presente')
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

// Check both container and frame dimensions before decoding a still WebP (RFC 9649).
function webpDimensions(data: Buffer) {
  const invalid = () => new BoardError('WebP statico non valido')
  if (data.length < 20 || data.toString('latin1', 0, 4) !== 'RIFF' ||
      data.readUInt32LE(4) !== data.length - 8 || data.toString('latin1', 8, 12) !== 'WEBP') throw invalid()
  let canvasWidth = 0, canvasHeight = 0, width = 0, height = 0
  for (let pos = 12; pos < data.length;) {
    if (pos + 8 > data.length) throw invalid()
    const tag = data.toString('latin1', pos, pos + 4)
    const size = data.readUInt32LE(pos + 4)
    const start = pos + 8
    const end = start + size
    if (end > data.length || (size % 2 && data[end] !== 0)) throw invalid()
    if (tag === 'ANIM' || tag === 'ANMF') throw invalid()
    if (tag === 'VP8X') {
      if (pos !== 12 || size !== 10 || (data[start] & 2)) throw invalid()
      canvasWidth = data.readUIntLE(start + 4, 3) + 1
      canvasHeight = data.readUIntLE(start + 7, 3) + 1
    } else if (tag === 'VP8 ' || tag === 'VP8L') {
      if (width || (pos !== 12 && !canvasWidth)) throw invalid()
      if (tag === 'VP8L') {
        if (size < 5 || data[start] !== 0x2f) throw invalid()
        const bits = data.readUInt32LE(start + 1)
        width = (bits & 0x3fff) + 1
        height = ((bits >>> 14) & 0x3fff) + 1
      } else {
        if (size < 10 || (data[start] & 1) || data.readUIntBE(start + 3, 3) !== 0x9d012a) throw invalid()
        width = data.readUInt16LE(start + 6) & 0x3fff
        height = data.readUInt16LE(start + 8) & 0x3fff
      }
      if (!width || !height || (canvasWidth && (canvasWidth !== width || canvasHeight !== height))) throw invalid()
    }
    pos = end + size % 2
  }
  if (!width) throw invalid()
  return { width, height }
}

// Read dimensions before allocating the decoded bitmap.
export function rasterPixels(name: string, data: Buffer) {
  function area(width: number, height: number) {
    if (!width || !height || width > 8192 || height > 8192 || width * height > 16_000_000) {
      throw new BoardError('Dimensioni in pixel non ammesse')
    }
    return width * height
  }

  if (/\.png$/i.test(name)) {
    if (data.length >= 24 && data.subarray(0, 16).toString('hex') === '89504e470d0a1a0a0000000d49484452') {
      return area(data.readUInt32BE(16), data.readUInt32BE(20))
    }
  } else if (name === 'original.webp') {
    const { width, height } = webpDimensions(data)
    return area(width, height)
  } else if (data[0] === 0xff && data[1] === 0xd8) {
    let pos = 2
    while (pos + 9 <= data.length && data[pos] === 0xff) {
      const marker = data[pos + 1]
      const length = data.readUInt16BE(pos + 2)
      if (length < 2 || pos + length + 2 > data.length) break
      if ([0xc0, 0xc1, 0xc2].includes(marker)) {
        if (length < 8) break
        return area(data.readUInt16BE(pos + 7), data.readUInt16BE(pos + 5))
      }
      if (marker === 0xda || marker === 0xd9) break
      pos += 2 + length
    }
  }
  throw new BoardError('Immagine PNG o JPEG non valida')
}
