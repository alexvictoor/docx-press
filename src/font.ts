import { readCids } from './cff.ts'
import type { Codec } from './codec.ts'
import { invalidFont } from './errors.ts'
import { readWoff2 } from './woff2.ts'

export type Tables = ReadonlyMap<string, Uint8Array>

const WOFF2 = 0x774f4632
const TRUETYPE = 0x00010000
const APPLE_TRUETYPE = 0x74727565
const OPENTYPE_CFF = 0x4f54544f
const SEMI_BOLD = 600
const US_ENGLISH = 0x409

/** In fractions of an em, upwards for the ascent and downwards for the rest. */
export interface LineMetrics {
  readonly ascent: number
  readonly descent: number
  readonly gap: number
}

/** One face, read from a font file. */
export class Font {
  readonly tables: Tables
  readonly name: string
  readonly family: string
  readonly postScriptName: string
  readonly bold: boolean
  readonly italic: boolean
  readonly line: LineMetrics
  readonly unitsPerEm: number
  readonly glyphCount: number
  /** Whether the outlines are in the CFF format rather than TrueType. */
  readonly isCff: boolean
  readonly #cids: Uint16Array | undefined
  readonly #glyphOf: (codePoint: number) => number
  readonly #metrics: DataView
  readonly #metricCount: number

  constructor(tables: Tables) {
    const head = viewOf(tables, 'head')
    const hhea = viewOf(tables, 'hhea')
    this.tables = tables
    this.isCff = tables.has('CFF ')
    if (!this.isCff && !(tables.has('glyf') && tables.has('loca'))) throw invalidFont()
    this.unitsPerEm = head.getUint16(18)
    if (this.unitsPerEm === 0) throw invalidFont()
    this.glyphCount = viewOf(tables, 'maxp').getUint16(4)
    const cff = tables.get('CFF ')
    this.#cids = cff && readCids(cff, this.glyphCount)
    this.#metrics = viewOf(tables, 'hmtx')
    this.#metricCount = hhea.getUint16(34)
    if (this.#metricCount === 0 || this.#metrics.byteLength < this.#metricCount * 4) throw invalidFont()
    const os2 = tables.has('OS/2') ? viewOf(tables, 'OS/2') : undefined
    const style = os2 ? os2.getUint16(62) : 0
    const macStyle = head.getUint16(44)
    this.bold = os2 ? os2.getUint16(4) >= SEMI_BOLD : (macStyle & 1) !== 0
    this.italic = os2 ? (style & 0x201) !== 0 : (macStyle & 2) !== 0
    this.line = lineMetrics(hhea, os2, this.unitsPerEm)
    this.family = readName(tables, 1)
    this.name = readName(tables, 4)
    this.postScriptName = readName(tables, 6) || this.name
    this.#glyphOf = tables.has('cmap') ? readCharacterMap(viewOf(tables, 'cmap')) : () => 0
  }

  /** Returns 0 when the font does not have the character. */
  glyphOf(codePoint: number): number {
    const glyph = this.#glyphOf(codePoint)
    return glyph < this.glyphCount ? glyph : 0
  }

  /** The code of a glyph in the PDF, for a font with CFF outlines. */
  cidOf(glyph: number): number {
    return this.#cids?.[glyph] ?? glyph
  }

  /** In font units. */
  advanceOf(glyph: number): number {
    return this.#metrics.getUint16(Math.min(glyph, this.#metricCount - 1) * 4)
  }

  sideBearingOf(glyph: number): number {
    const count = this.#metricCount
    const at = glyph < count ? glyph * 4 + 2 : count * 4 + (glyph - count) * 2
    return at + 2 <= this.#metrics.byteLength ? this.#metrics.getInt16(at) : 0
  }
}

export async function readFont(file: Uint8Array, codec: Codec): Promise<Font> {
  try {
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
    return new Font(view.getUint32(0) === WOFF2 ? await readWoff2(file, codec) : readTables(file, view))
  } catch {
    throw invalidFont()
  }
}

function readTables(file: Uint8Array, view: DataView): Tables {
  if (![TRUETYPE, APPLE_TRUETYPE, OPENTYPE_CFF].includes(view.getUint32(0))) throw invalidFont()
  const tables = new Map<string, Uint8Array>()
  const count = view.getUint16(4)
  for (let at = 12; at < 12 + count * 16; at += 16) {
    const tag = String.fromCharCode(...file.subarray(at, at + 4))
    const offset = view.getUint32(at + 8)
    const length = view.getUint32(at + 12)
    if (offset + length <= file.length) tables.set(tag, file.subarray(offset, offset + length))
  }
  return tables
}

export function viewOf(tables: Tables, tag: string): DataView {
  const table = tables.get(tag)
  if (!table) throw invalidFont()
  return new DataView(table.buffer, table.byteOffset, table.byteLength)
}

/** Chooses between the tables as FreeType does. */
function lineMetrics(hhea: DataView, os2: DataView | undefined, unitsPerEm: number): LineMetrics {
  const metrics = (ascent: number, descent: number, gap: number) => ({
    ascent: ascent / unitsPerEm,
    descent: -descent / unitsPerEm,
    gap: gap / unitsPerEm,
  })
  const typographic = () => os2 && metrics(os2.getInt16(68), os2.getInt16(70), os2.getInt16(72))
  const usesTypographic = os2 !== undefined && (os2.getUint16(62) & 0x80) !== 0
  const main = metrics(hhea.getInt16(4), hhea.getInt16(6), hhea.getInt16(8))
  if (usesTypographic) return typographic() ?? main
  if (!os2 || main.ascent !== 0 || main.descent !== 0) return main
  const fallback = typographic()
  if (fallback && (fallback.ascent !== 0 || fallback.descent !== 0)) return fallback
  return { ...metrics(os2.getUint16(74), -os2.getUint16(76), 0), gap: main.gap }
}

/** The English name, else one without a language, else the first. */
function readName(tables: Tables, id: number): string {
  const table = tables.get('name')
  if (!table) return ''
  const view = viewOf(tables, 'name')
  const strings = view.getUint16(4)
  let best = ''
  let bestRank = -1
  let index = 0
  for (let at = 6; at < 6 + view.getUint16(2) * 12; at += 12) {
    if (view.getUint16(at + 6) !== id) continue
    const platform = view.getUint16(at)
    const language = view.getUint16(at + 4)
    const isMac = platform === 1
    const isUsEnglish = platform === 3 && language === US_ENGLISH
    const rank = isUsEnglish ? 3 : isMac && language === 0 ? 2 : platform === 0 ? 1 : index === 0 ? 0 : -1
    index++
    if (rank <= bestRank) continue
    const start = strings + view.getUint16(at + 10)
    const bytes = table.subarray(start, start + view.getUint16(at + 8))
    best = new TextDecoder(isMac ? 'macintosh' : 'utf-16be').decode(bytes)
    bestRank = rank
    if (isUsEnglish) return best
  }
  return best
}

/** Prefers a symbol table, then the one that covers the most of Unicode. */
function readCharacterMap(cmap: DataView): (codePoint: number) => number {
  let best = { rank: 0, offset: 0, format: 0 }
  for (let at = 4; at < 4 + cmap.getUint16(2) * 8; at += 8) {
    const platform = cmap.getUint16(at)
    const encoding = cmap.getUint16(at + 2)
    const offset = cmap.getUint32(at + 4)
    const format = cmap.getUint16(offset)
    if (format !== 4 && format !== 12) continue
    const isUnicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))
    const isSymbol = platform === 3 && encoding === 0
    const rank = isSymbol ? 3 : isUnicode ? (format === 12 ? 2 : 1) : 0
    if (rank >= best.rank && rank > 0) best = { rank, offset, format }
  }
  if (best.rank === 0) return () => 0
  const lookUp = best.format === 12 ? lookUpFormat12 : lookUpFormat4
  if (best.rank < 3) return (codePoint) => lookUp(cmap, best.offset, codePoint)
  // Windows gives the codes of a symbol font a second time, from 0xF000.
  return (codePoint) =>
    lookUp(cmap, best.offset, codePoint) || (codePoint <= 0xff ? lookUp(cmap, best.offset, codePoint + 0xf000) : 0)
}

function lookUpFormat4(cmap: DataView, table: number, codePoint: number): number {
  if (codePoint > 0xffff) return 0
  const size = cmap.getUint16(table + 6)
  const ends = table + 14
  let low = 0
  let high = size / 2
  while (low < high) {
    const middle = (low + high) >> 1
    if (cmap.getUint16(ends + middle * 2) < codePoint) low = middle + 1
    else high = middle
  }
  if (low >= size / 2) return 0
  const starts = ends + size + 2
  const start = cmap.getUint16(starts + low * 2)
  if (start > codePoint) return 0
  const delta = cmap.getUint16(starts + size + low * 2)
  const rangeAt = starts + size * 2 + low * 2
  const range = cmap.getUint16(rangeAt)
  if (range === 0) return (codePoint + delta) & 0xffff
  const at = rangeAt + range + (codePoint - start) * 2
  const glyph = at + 2 <= cmap.byteLength ? cmap.getUint16(at) : 0
  return glyph === 0 ? 0 : (glyph + delta) & 0xffff
}

function lookUpFormat12(cmap: DataView, table: number, codePoint: number): number {
  let low = 0
  let high = cmap.getUint32(table + 12)
  while (low < high) {
    const middle = (low + high) >> 1
    const group = table + 16 + middle * 12
    if (cmap.getUint32(group + 4) < codePoint) low = middle + 1
    else if (cmap.getUint32(group) > codePoint) high = middle
    else return cmap.getUint32(group + 8) + codePoint - cmap.getUint32(group)
  }
  return 0
}
