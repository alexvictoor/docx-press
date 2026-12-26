/** Rebuilds the tables of a font from the WOFF2 format: https://www.w3.org/TR/WOFF2/ */
import type { Codec } from './codec.ts'
import { invalidFont } from './errors.ts'
import type { Tables } from './font.ts'

const COLLECTION = 0x74746366
const MAX_SIZE = 128 * 1024 * 1024
const KNOWN_TAGS = (
  'cmap,head,hhea,hmtx,maxp,name,OS/2,post,cvt ,fpgm,glyf,loca,prep,CFF ,VORG,EBDT,EBLC,gasp,hdmx,kern,LTSH,PCLT,' +
  'VDMX,vhea,vmtx,BASE,GDEF,GPOS,GSUB,EBSC,JSTF,MATH,CBDT,CBLC,COLR,CPAL,SVG ,sbix,acnt,avar,bdat,bloc,bsln,cvar,' +
  'fdsc,feat,fmtx,fvar,gvar,hsty,just,lcar,mort,morx,opbd,prop,trak,Zapf,Silf,Glat,Gloc,Feat,Sill'
).split(',')

// Flags of a component of a composite glyph.
const WORD_ARGUMENTS = 0x1
const HAS_SCALE = 0x8
const MORE_COMPONENTS = 0x20
const HAS_TWO_SCALES = 0x40
const HAS_MATRIX = 0x80
const HAS_INSTRUCTIONS = 0x100

/** Reads bytes in order. Fails at the end instead of returning nothing. */
class Stream {
  readonly #data: Uint8Array
  #at = 0

  constructor(data: Uint8Array) {
    this.#data = data
  }

  u8(): number {
    const value = this.#data[this.#at++]
    if (value === undefined) throw invalidFont()
    return value
  }

  u16(): number {
    return (this.u8() << 8) | this.u8()
  }

  i16(): number {
    return (this.u16() << 16) >> 16
  }

  u32(): number {
    return this.u16() * 0x10000 + this.u16()
  }

  bytes(length: number): Uint8Array {
    const bytes = this.#data.subarray(this.#at, this.#at + length)
    if (bytes.length < length) throw invalidFont()
    this.#at += length
    return bytes
  }

  /** `UIntBase128` in the specification. */
  packed(): number {
    let value = 0
    for (let index = 0; index < 5; index++) {
      const byte = this.u8()
      value = value * 128 + (byte & 0x7f)
      if (byte < 0x80) return value
    }
    throw invalidFont()
  }

  /** `255UInt16` in the specification. */
  short(): number {
    const code = this.u8()
    if (code === 253) return this.u16()
    if (code === 254) return this.u8() + 506
    return code === 255 ? this.u8() + 253 : code
  }
}

export async function readWoff2(file: Uint8Array, codec: Codec): Promise<Tables> {
  const header = new Stream(file)
  header.u32()
  if (header.u32() === COLLECTION || header.u32() !== file.length) throw invalidFont()
  const count = header.u16()
  header.u16()
  header.u32()
  const compressedSize = header.u32()
  header.bytes(24)
  const entries = Array.from({ length: count }, () => readEntry(header))
  if (entries.reduce((sum, { size, storedSize }) => sum + Math.max(size, storedSize), 0) > MAX_SIZE) throw invalidFont()
  const data = new Stream(await codec.unbrotli(header.bytes(compressedSize)))
  const tables = new Map(entries.map(({ tag, storedSize }) => [tag, data.bytes(storedSize)]))
  const isTransformed = (tag: string) => entries.some((entry) => entry.tag === tag && entry.isTransformed)
  if (!isTransformed('glyf')) return tables
  const glyphs = rebuildGlyphs(new Stream(tables.get('glyf') ?? new Uint8Array()))
  tables.set('glyf', glyphs.glyf).set('loca', glyphs.loca)
  if (isTransformed('hmtx')) tables.set('hmtx', rebuildMetrics(tables, glyphs.xMins))
  const head = new Uint8Array(tables.get('head') ?? [])
  if (head.length < 52) throw invalidFont()
  // The rebuilt offsets are long ones.
  head[51] = 1
  return tables.set('head', head)
}

function readEntry(header: Stream) {
  const flags = header.u8()
  const index = flags & 0x3f
  const tag = index === 0x3f ? String.fromCharCode(...header.bytes(4)) : (KNOWN_TAGS[index] ?? '')
  const version = flags >> 6
  const isTransformed = tag === 'glyf' || tag === 'loca' ? version !== 3 : version !== 0
  const size = header.packed()
  return { tag, isTransformed, size, storedSize: isTransformed ? header.packed() : size }
}

function rebuildGlyphs(table: Stream): { glyf: Uint8Array; loca: Uint8Array; xMins: Int16Array } {
  table.u16()
  const hasOverlaps = (table.u16() & 1) !== 0
  const count = table.u16()
  table.u16()
  const sizes = Array.from({ length: 7 }, () => table.u32())
  const next = () => new Stream(table.bytes(sizes.shift() ?? 0))
  const contourCounts = next()
  const pointCounts = next()
  const flags = next()
  const coordinates = next()
  const composites = next()
  const bitmapSize = ((count + 31) >> 5) << 2
  const boxes = next()
  const boxBitmap = boxes.bytes(bitmapSize)
  const instructions = next()
  const overlaps = hasOverlaps ? table.bytes((count + 7) >> 3) : new Uint8Array()
  const isSet = (bitmap: Uint8Array, index: number) => (((bitmap[index >> 3] ?? 0) >> (7 - (index & 7))) & 1) === 1

  const out = new Output()
  const loca = new DataView(new ArrayBuffer((count + 1) * 4))
  const xMins = new Int16Array(count)
  for (let glyph = 0; glyph < count; glyph++) {
    loca.setUint32(glyph * 4, out.length)
    const contours = contourCounts.i16()
    const box = isSet(boxBitmap, glyph) ? boxes.bytes(8) : undefined
    if (contours === 0) {
      if (box) throw invalidFont()
      continue
    }
    if (contours < 0) {
      if (!box) throw invalidFont()
      xMins[glyph] = ((box[0] ?? 0) << 8) | (box[1] ?? 0)
      out.u16(0xffff)
      out.bytes(box)
      if (copyComponents(composites, out)) {
        const length = coordinates.short()
        out.u16(length)
        out.bytes(instructions.bytes(length))
      }
    } else {
      const ends: number[] = []
      let points = 0
      for (let contour = 0; contour < contours; contour++) {
        points += pointCounts.short()
        ends.push(points - 1)
      }
      const shape = readPoints(points, flags, coordinates)
      const length = coordinates.short()
      xMins[glyph] = box ? ((box[0] ?? 0) << 8) | (box[1] ?? 0) : shape.xMin
      out.u16(contours)
      if (box) out.bytes(box)
      else for (const edge of [shape.xMin, shape.yMin, shape.xMax, shape.yMax]) out.u16(edge)
      for (const end of ends) out.u16(end)
      out.u16(length)
      out.bytes(instructions.bytes(length))
      writePoints(shape, isSet(overlaps, glyph), out)
    }
    out.align()
  }
  loca.setUint32(count * 4, out.length)
  return { glyf: out.finish(), loca: new Uint8Array(loca.buffer), xMins }
}

interface Shape {
  readonly dx: Int32Array
  readonly dy: Int32Array
  readonly onCurve: Uint8Array
  readonly xMin: number
  readonly xMax: number
  readonly yMin: number
  readonly yMax: number
}

/** Each point is a flag, and one to four bytes that hold both of its moves. */
function readPoints(count: number, flags: Stream, coordinates: Stream): Shape {
  if (count > 0xffff) throw invalidFont()
  const dx = new Int32Array(count)
  const dy = new Int32Array(count)
  const onCurve = new Uint8Array(count)
  const signed = (flag: number, value: number) => (flag & 1 ? value : -value)
  let x = 0
  let y = 0
  let [xMin, xMax, yMin, yMax] = count > 0 ? [Infinity, -Infinity, Infinity, -Infinity] : [0, 0, 0, 0]
  for (let point = 0; point < count; point++) {
    const byte = flags.u8()
    const flag = byte & 0x7f
    let moveX = 0
    let moveY = 0
    if (flag < 10) {
      moveY = signed(flag, ((flag & 14) << 7) + coordinates.u8())
    } else if (flag < 20) {
      moveX = signed(flag, (((flag - 10) & 14) << 7) + coordinates.u8())
    } else if (flag < 84) {
      const base = flag - 20
      const both = coordinates.u8()
      moveX = signed(flag, 1 + (base & 0x30) + (both >> 4))
      moveY = signed(flag >> 1, 1 + ((base & 0x0c) << 2) + (both & 0x0f))
    } else if (flag < 120) {
      const base = flag - 84
      moveX = signed(flag, 1 + (Math.trunc(base / 12) << 8) + coordinates.u8())
      moveY = signed(flag >> 1, 1 + (((base % 12) >> 2) << 8) + coordinates.u8())
    } else if (flag < 124) {
      const first = coordinates.u8()
      const second = coordinates.u8()
      moveX = signed(flag, (first << 4) + (second >> 4))
      moveY = signed(flag >> 1, ((second & 0x0f) << 8) + coordinates.u8())
    } else {
      moveX = signed(flag, coordinates.u16())
      moveY = signed(flag >> 1, coordinates.u16())
    }
    x += moveX
    y += moveY
    dx[point] = moveX
    dy[point] = moveY
    onCurve[point] = byte < 0x80 ? 1 : 0
    xMin = Math.min(xMin, x)
    xMax = Math.max(xMax, x)
    yMin = Math.min(yMin, y)
    yMax = Math.max(yMax, y)
  }
  return { dx, dy, onCurve, xMin, xMax, yMin, yMax }
}

function writePoints({ dx, dy, onCurve }: Shape, overlaps: boolean, out: Output): void {
  const flagOf = (move: number, short: number, same: number) =>
    move === 0 ? same : Math.abs(move) > 255 ? 0 : move > 0 ? short | same : short
  onCurve.forEach((on, point) => {
    const overlap = overlaps && point === 0 ? 0x40 : 0
    out.u8(on | overlap | flagOf(dx[point] ?? 0, 0x2, 0x10) | flagOf(dy[point] ?? 0, 0x4, 0x20))
  })
  for (const moves of [dx, dy]) {
    for (const move of moves) {
      if (move === 0) continue
      if (Math.abs(move) > 255) out.u16(move)
      else out.u8(Math.abs(move))
    }
  }
}

/** Returns whether instructions follow. */
function copyComponents(from: Stream, out: Output): boolean {
  let hasInstructions = false
  for (;;) {
    const flags = from.u16()
    out.u16(flags)
    out.bytes(from.bytes(componentSize(flags) - 2))
    if (flags & HAS_INSTRUCTIONS) hasInstructions = true
    if (!(flags & MORE_COMPONENTS)) return hasInstructions
  }
}

/** The size of a component, flags and glyph included. */
function componentSize(flags: number): number {
  const scale = flags & HAS_SCALE ? 2 : flags & HAS_TWO_SCALES ? 4 : flags & HAS_MATRIX ? 8 : 0
  return 4 + (flags & WORD_ARGUMENTS ? 4 : 2) + scale
}

/** Replaces the glyph numbers of a composite glyph, in place. */
export function renumberComponents(glyph: DataView, newNumber: (glyph: number) => number): void {
  if (glyph.byteLength < 10 || glyph.getInt16(0) >= 0) return
  for (let at = 10; ; ) {
    const flags = glyph.getUint16(at)
    glyph.setUint16(at + 2, newNumber(glyph.getUint16(at + 2)))
    if (!(flags & MORE_COMPONENTS)) return
    at += componentSize(flags)
  }
}

/** The side bearings of the transformed table are left out where they equal the left edge of the glyph. */
function rebuildMetrics(tables: Tables, xMins: Int16Array): Uint8Array {
  const table = new Stream(tables.get('hmtx') ?? new Uint8Array())
  const hhea = tables.get('hhea')
  if (!hhea || hhea.length < 36) throw invalidFont()
  const count = ((hhea[34] ?? 0) << 8) | (hhea[35] ?? 0)
  if (count > xMins.length) throw invalidFont()
  const flags = table.u8()
  const advances = Array.from({ length: count }, () => table.u16())
  const bearings = Array.from(xMins, (xMin, glyph) => {
    const isOmitted = (flags & (glyph < count ? 1 : 2)) !== 0
    return isOmitted ? xMin : table.i16()
  })
  const out = new Output()
  bearings.forEach((bearing, glyph) => {
    const advance = advances[glyph]
    if (advance !== undefined) out.u16(advance)
    out.u16(bearing)
  })
  return out.finish()
}

/** Bytes that grow. */
class Output {
  #data = new Uint8Array(1 << 14)
  length = 0

  u8(value: number): void {
    if (this.length === this.#data.length) this.#grow(1)
    this.#data[this.length++] = value
  }

  u16(value: number): void {
    this.u8(value >> 8)
    this.u8(value)
  }

  bytes(bytes: Uint8Array): void {
    if (this.length + bytes.length > this.#data.length) this.#grow(bytes.length)
    this.#data.set(bytes, this.length)
    this.length += bytes.length
  }

  align(): void {
    while (this.length % 4 !== 0) this.u8(0)
  }

  finish(): Uint8Array {
    return this.#data.subarray(0, this.length)
  }

  #grow(by: number): void {
    const grown = new Uint8Array(Math.max(this.#data.length * 2, this.length + by))
    grown.set(this.#data)
    this.#data = grown
  }
}
