import type { Codec } from './codec.ts'
import { viewAt } from './bytes.ts'

interface Samples {
  /** The entries of the PDF object, without its type and its filter. */
  readonly entries: string
  readonly data: Uint8Array
}

/** An image file, in a form that a PDF holds. */
export interface ImageFile extends Samples {
  readonly filter: 'DCTDecode' | 'FlateDecode'
  /** How much each pixel hides what is behind it. */
  readonly mask?: Samples
}

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
/** A small file may claim to be huge. */
const MAX_PIXELS = 100_000_000

/** Returns nothing for a format that is not supported and for a damaged file. */
export async function readImage(file: Uint8Array, codec: Codec): Promise<ImageFile | undefined> {
  try {
    if (PNG_SIGNATURE.every((byte, index) => file[index] === byte)) return await readPng(file, codec)
    if (file[0] === 0xff && file[1] === 0xd8) return readJpeg(file)
  } catch {
    // The file ends too early, or its data does not decompress.
  }
  return undefined
}

const describe = (width: number, height: number, colours: string, bits: number) =>
  `/Width ${width}/Height ${height}/ColorSpace${colours}/BitsPerComponent ${bits}`

const JPEG_COLOURS: Readonly<Record<number, string>> = { 1: '/DeviceGray', 3: '/DeviceRGB', 4: '/DeviceCMYK' }

/** A PDF holds a JPEG file as it is. Only its size and its colours have to be known. */
function readJpeg(file: Uint8Array): ImageFile | undefined {
  const view = viewAt(file)
  let isAdobe = false
  for (let at = 2; ; ) {
    if (view.getUint8(at) !== 0xff) return undefined
    const marker = view.getUint8(at + 1)
    if (marker === 0xff) {
      at++
      continue
    }
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)
    if (isFrame) {
      const colours = JPEG_COLOURS[view.getUint8(at + 9)]
      const [height, width] = [view.getUint16(at + 5), view.getUint16(at + 7)]
      if (!colours || width === 0 || height === 0) return undefined
      const inverted = isAdobe && colours === '/DeviceCMYK' ? '/Decode[1 0 1 0 1 0 1 0]' : ''
      return { entries: describe(width, height, colours, view.getUint8(at + 4)) + inverted, data: file, filter: 'DCTDecode' }
    }
    if (marker === 0xee) isAdobe = String.fromCharCode(...file.subarray(at + 4, at + 9)) === 'Adobe'
    at += 2 + view.getUint16(at + 2)
  }
}

interface Png {
  readonly width: number
  readonly height: number
  readonly bits: number
  readonly colourType: number
  readonly palette: Uint8Array
  readonly transparency: Uint8Array | undefined
  /** In the zlib format, as the filter of a PDF expects it. */
  readonly data: Uint8Array
}

const GREY = 0
const PALETTE = 3
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

async function readPng(file: Uint8Array, codec: Codec): Promise<ImageFile | undefined> {
  const png = readChunks(file)
  const channels = png && CHANNELS[png.colourType]
  if (!png || !channels) return undefined
  const { width, height, bits, colourType, palette, transparency, data } = png
  const isGrey = colourType === GREY || colourType === 4
  const colours =
    colourType === PALETTE
      ? `[/Indexed/DeviceRGB ${palette.length / 3 - 1}<${Array.from(palette, (byte) => byte.toString(16).padStart(2, '0')).join('')}>]`
      : isGrey ? '/DeviceGray' : '/DeviceRGB'
  if (colourType <= PALETTE) {
    const predictor = `/DecodeParms<</Predictor 15/Colors ${channels}/BitsPerComponent ${bits}/Columns ${width}>>`
    const plain: ImageFile = { entries: describe(width, height, colours, bits) + predictor, data, filter: 'FlateDecode' }
    if (!transparency) return plain
    if (colourType === PALETTE) return { ...plain, mask: await paletteMask(png, transparency, codec) }
    const view = viewAt(transparency)
    const key = Array.from({ length: channels }, (_, index) => view.getUint16(index * 2)).flatMap((value) => [value, value])
    return { ...plain, entries: `${plain.entries}/Mask[${key.join(' ')}]` }
  }
  const rows = await decode(png, channels, codec)
  const [shown, step] = [channels - 1, bits / 8]
  const pixels = new Uint8Array(width * height * shown)
  const alpha = new Uint8Array(width * height)
  for (let pixel = 0, from = 0, to = 0; pixel < alpha.length; pixel++) {
    for (let channel = 0; channel < shown; channel++, from += step) pixels[to++] = rows[from] ?? 0
    alpha[pixel] = rows[from] ?? 0
    from += step
  }
  const [compressed, mask] = await Promise.all([codec.deflate(pixels), codec.deflate(alpha)])
  return {
    entries: describe(width, height, colours, 8),
    data: compressed,
    filter: 'FlateDecode',
    mask: { entries: describe(width, height, '/DeviceGray', 8), data: mask },
  }
}

function readChunks(file: Uint8Array): Png | undefined {
  const view = viewAt(file)
  const [width, height] = [view.getUint32(16), view.getUint32(20)]
  const isInterlaced = file[28] !== 0
  if (isInterlaced || width === 0 || height === 0 || width * height > MAX_PIXELS) return undefined
  let palette = new Uint8Array()
  let transparency: Uint8Array | undefined
  const parts: Uint8Array[] = []
  for (let at = 8; ; ) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...file.subarray(at + 4, at + 8))
    if (type === 'IEND') break
    const data = file.subarray(at + 8, at + 8 + length)
    if (type === 'PLTE') palette = new Uint8Array(data)
    else if (type === 'tRNS') transparency = data
    else if (type === 'IDAT') parts.push(data)
    at += 12 + length
  }
  const data = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    data.set(part, at)
    at += part.length
  }
  if (data.length === 0) return undefined
  return { width, height, bits: view.getUint8(24), colourType: view.getUint8(25), palette, transparency, data }
}

async function paletteMask(png: Png, transparency: Uint8Array, codec: Codec): Promise<Samples> {
  const { width, height, bits } = png
  const rows = await decode(png, 1, codec)
  const stride = rows.length / height
  const alpha = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const byte = rows[y * stride + ((x * bits) >> 3)] ?? 0
      const entry = (byte >> (8 - bits - ((x * bits) & 7))) & ((1 << bits) - 1)
      alpha[y * width + x] = transparency[entry] ?? 255
    }
  }
  return { entries: describe(width, height, '/DeviceGray', 8), data: await codec.deflate(alpha) }
}

/** Inflates the rows and undoes their filters. */
async function decode({ width, height, bits, data }: Png, channels: number, codec: Codec): Promise<Uint8Array> {
  // The zlib format is the raw one between two bytes and a checksum of four.
  const filtered = await codec.inflateRaw(data.subarray(2, -4))
  const stride = Math.ceil((width * channels * bits) / 8)
  const step = Math.max(1, (channels * bits) / 8)
  if (filtered.length < (stride + 1) * height) throw new Error('the image is truncated')
  const rows = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const start = y * stride
    const filter = filtered[y * (stride + 1)] ?? 0
    for (let x = 0; x < stride; x++) {
      const at = start + x
      const left = x >= step ? (rows[at - step] ?? 0) : 0
      const up = y > 0 ? (rows[at - stride] ?? 0) : 0
      const corner = x >= step && y > 0 ? (rows[at - stride - step] ?? 0) : 0
      rows[at] = (filtered[y * (stride + 1) + 1 + x] ?? 0) + predict(filter, left, up, corner)
    }
  }
  return rows
}

function predict(filter: number, left: number, up: number, corner: number): number {
  if (filter === 1) return left
  if (filter === 2) return up
  if (filter === 3) return (left + up) >> 1
  if (filter !== 4) return 0
  const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)]
  return a <= b && a <= c ? left : b <= c ? up : corner
}
