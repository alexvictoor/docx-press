/** Reads the part of a CFF table that a PDF depends on: https://adobe-type-tools.github.io/font-tech-notes/pdfs/5176.CFF.pdf */
import { invalidFont } from './errors.ts'

const CHARSET = 15
const ESCAPE = 12
const NUMBERED = 0x100 + 30

/** The number of each glyph, when the font numbers them itself. Large fonts for Chinese or Japanese do. */
export function readCids(table: Uint8Array, glyphCount: number): Uint16Array | undefined {
  const cff = new DataView(table.buffer, table.byteOffset, table.byteLength)
  const names = cff.getUint8(2)
  const dictionary = readDictionary(cff, endOfIndex(cff, names))
  if (!dictionary.has(NUMBERED)) return undefined
  const cids = new Uint16Array(glyphCount)
  let at = dictionary.get(CHARSET) ?? 0
  // The predefined charsets are for fonts without numbers.
  if (at <= 2) throw invalidFont()
  const format = cff.getUint8(at++)
  for (let glyph = 1; glyph < glyphCount; ) {
    const first = cff.getUint16(at)
    const more = format === 0 ? 0 : format === 1 ? cff.getUint8(at + 2) : cff.getUint16(at + 2)
    at += 2 + format
    for (let index = 0; index <= more && glyph < glyphCount; index++) cids[glyph++] = first + index
  }
  return cids
}

/** An index is a count, the size of an offset, the offsets, then the data. */
function endOfIndex(cff: DataView, at: number): number {
  const count = cff.getUint16(at)
  return count === 0 ? at + 2 : dataOf(cff, at, count)
}

function dataOf(cff: DataView, at: number, index: number): number {
  const count = cff.getUint16(at)
  const size = cff.getUint8(at + 2)
  let offset = 0
  for (let byte = 0; byte < size; byte++) offset = offset * 256 + cff.getUint8(at + 3 + index * size + byte)
  return at + 2 + (count + 1) * size + offset
}

/** The last operand of each operator in the first dictionary of an index. */
function readDictionary(cff: DataView, index: number): Map<number, number> {
  const values = new Map<number, number>()
  const end = dataOf(cff, index, 1)
  let operand = 0
  for (let at = dataOf(cff, index, 0); at < end; ) {
    const byte = cff.getUint8(at++)
    if (byte === ESCAPE) {
      values.set(0x100 + cff.getUint8(at++), operand)
    } else if (byte < 22) {
      values.set(byte, operand)
    } else if (byte === 28) {
      operand = cff.getInt16(at)
      at += 2
    } else if (byte === 29) {
      operand = cff.getInt32(at)
      at += 4
    } else if (byte === 30) {
      // A real number ends with a half byte of 15.
      while ((cff.getUint8(at++) & 0xf) !== 0xf);
    } else if (byte < 247) {
      operand = byte - 139
    } else {
      operand = byte < 251 ? (byte - 247) * 256 + cff.getUint8(at++) + 108 : -(byte - 251) * 256 - cff.getUint8(at++) - 108
    }
  }
  return values
}
