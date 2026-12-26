import { type Font, type Tables, viewOf } from './font.ts'
import { renumberComponents } from './woff2.ts'

/** Tables that TrueType instructions need. */
const HINTING = ['cvt ', 'fpgm', 'prep']
const CHECKSUM_OF_FILE = 0xb1b0afba

/** A TrueType file with only these glyphs, renumbered in this order. */
export function subset(font: Font, glyphs: readonly number[]): Uint8Array {
  const outlineOf = readOutlines(font)
  const kept = [...glyphs]
  const numbers = new Map(kept.map((glyph, index) => [glyph, index]))
  const numberOf = (glyph: number) => {
    const known = numbers.get(glyph)
    if (known !== undefined) return known
    numbers.set(glyph, kept.length)
    return kept.push(glyph) - 1
  }
  const outlines: Uint8Array[] = []
  // A composite glyph adds the ones it is made of at the end of the list.
  for (let index = 0; index < kept.length; index++) {
    // Not `slice`, which shares the memory of a Node buffer.
    const outline = new Uint8Array(outlineOf(kept[index] ?? 0))
    renumberComponents(new DataView(outline.buffer), numberOf)
    outlines.push(outline)
  }
  const metrics = new DataView(new ArrayBuffer(kept.length * 4))
  kept.forEach((glyph, index) => {
    metrics.setUint16(index * 4, font.advanceOf(glyph))
    metrics.setInt16(index * 4 + 2, font.sideBearingOf(glyph))
  })
  const tables = new Map([
    ...HINTING.flatMap((tag) => copyOf(font.tables, tag)),
    ['glyf', joined(outlines)] as const,
    ['head', patched(font.tables, 'head', [[8, 0], [10, 0], [50, 1]])] as const,
    ['hhea', patched(font.tables, 'hhea', [[34, kept.length]])] as const,
    ['hmtx', new Uint8Array(metrics.buffer)] as const,
    ['loca', offsetsOf(outlines)] as const,
    ['maxp', patched(font.tables, 'maxp', [[4, kept.length]])] as const,
  ])
  return writeFile(tables)
}

function readOutlines(font: Font): (glyph: number) => Uint8Array {
  const glyf = font.tables.get('glyf') ?? new Uint8Array()
  const loca = viewOf(font.tables, 'loca')
  const isLong = viewOf(font.tables, 'head').getInt16(50) !== 0
  const offset = (glyph: number) => (isLong ? loca.getUint32(glyph * 4) : loca.getUint16(glyph * 2) * 2)
  const count = Math.min(font.glyphCount, loca.byteLength / (isLong ? 4 : 2) - 1)
  return (glyph) => (glyph < count ? glyf.subarray(offset(glyph), offset(glyph + 1)) : new Uint8Array())
}

const padded = (length: number) => (length + 3) & ~3

function joined(outlines: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(outlines.reduce((sum, { length }) => sum + padded(length), 0))
  let at = 0
  for (const outline of outlines) {
    all.set(outline, at)
    at += padded(outline.length)
  }
  return all
}

function offsetsOf(outlines: readonly Uint8Array[]): Uint8Array {
  const offsets = new DataView(new ArrayBuffer((outlines.length + 1) * 4))
  let at = 0
  outlines.forEach(({ length }, index) => {
    at += padded(length)
    offsets.setUint32((index + 1) * 4, at)
  })
  return new Uint8Array(offsets.buffer)
}

function copyOf(tables: Tables, tag: string): (readonly [string, Uint8Array])[] {
  const table = tables.get(tag)
  return table ? [[tag, table]] : []
}

function patched(tables: Tables, tag: string, values: readonly (readonly [number, number])[]): Uint8Array {
  const { buffer, byteOffset, byteLength } = viewOf(tables, tag)
  const copy = new Uint8Array(buffer, byteOffset, byteLength).slice()
  const view = new DataView(copy.buffer)
  for (const [at, value] of values) view.setUint16(at, value)
  return copy
}

function writeFile(tables: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const sorted = [...tables].sort(([a], [b]) => (a < b ? -1 : 1))
  const directory = 12 + sorted.length * 16
  const file = new Uint8Array(sorted.reduce((sum, [, { length }]) => sum + padded(length), directory))
  const view = new DataView(file.buffer)
  const power = Math.floor(Math.log2(sorted.length))
  view.setUint32(0, 0x00010000)
  view.setUint16(4, sorted.length)
  view.setUint16(6, 16 << power)
  view.setUint16(8, power)
  view.setUint16(10, sorted.length * 16 - (16 << power))
  let at = directory
  let head = 0
  sorted.forEach(([tag, table], index) => {
    const entry = 12 + index * 16
    file.set(table, at)
    for (let letter = 0; letter < 4; letter++) view.setUint8(entry + letter, tag.charCodeAt(letter))
    view.setUint32(entry + 4, checksum(view, at, at + padded(table.length)))
    view.setUint32(entry + 8, at)
    view.setUint32(entry + 12, table.length)
    if (tag === 'head') head = at
    at += padded(table.length)
  })
  view.setUint32(head + 8, (CHECKSUM_OF_FILE - checksum(view, 0, file.length)) >>> 0)
  return file
}

function checksum(view: DataView, from: number, to: number): number {
  let sum = 0
  for (let at = from; at < to; at += 4) sum = (sum + view.getUint32(at)) | 0
  return sum >>> 0
}
