import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { decompress } from 'brotli/decompress.js'
import { Font, readFont, viewOf } from '../src/font.ts'
import { codec as nodeCodec } from '../src/node-codec.ts'

const read = async (path: string) => readFont(await readFile(new URL(path, import.meta.url)), nodeCodec)
const fixture = (name: string) => read(`./fonts/${name}`)
const serif = await fixture('LiberationSerif-Regular.ttf')

const u16 = (...values: number[]) => values.flatMap((value) => [(value >> 8) & 0xff, value & 0xff])
const u32 = (...values: number[]) => values.flatMap((value) => u16(value >>> 16, value & 0xffff))

const withTable = (tag: string, bytes: Uint8Array) => new Font(new Map(serif.tables).set(tag, bytes))

/** A character map with one subtable. */
const withMap = (platform: number, encoding: number, subtable: number[]) =>
  withTable('cmap', new Uint8Array([...u16(0, 1, platform, encoding), ...u32(12), ...subtable]))

/** Maps the characters from `first` to `last` to the glyphs that start at `glyph`. */
const format4 = (first: number, last: number, glyph: number) =>
  u16(4, 32, 0, 4, 0, 0, 0, last, 0xffff, 0, first, 0xffff, glyph - first, 1, 0, 0)

/** The points of a simple glyph: whether each is on the curve, and its place. */
function pointsOf(font: Font, character: string): [boolean, number, number][] {
  const loca = viewOf(font.tables, 'loca')
  const isLong = viewOf(font.tables, 'head').getInt16(50) !== 0
  const glyph = font.glyphOf(character.codePointAt(0) ?? 0)
  const glyf = viewOf(font.tables, 'glyf')
  let at = isLong ? loca.getUint32(glyph * 4) : loca.getUint16(glyph * 2) * 2
  const contours = glyf.getInt16(at)
  const count = glyf.getUint16(at + 8 + contours * 2) + 1
  at += 10 + contours * 2
  at += 2 + glyf.getUint16(at)
  const flags: number[] = []
  while (flags.length < count) {
    const flag = glyf.getUint8(at++)
    const repeats = flag & 8 ? glyf.getUint8(at++) : 0
    for (let index = 0; index <= repeats; index++) flags.push(flag)
  }
  const places = (short: number, same: number) => {
    let place = 0
    return flags.map((flag) => {
      if (flag & short) {
        place += flag & same ? glyf.getUint8(at) : -glyf.getUint8(at)
        at++
      } else if (!(flag & same)) {
        place += glyf.getInt16(at)
        at += 2
      }
      return place
    })
  }
  const xs = places(2, 16)
  const ys = places(4, 32)
  return flags.map((flag, index) => [(flag & 1) === 1, xs[index] ?? 0, ys[index] ?? 0])
}

test('reads the outlines of a WOFF2 font', async () => {
  const [original, compressed] = await Promise.all([
    fixture('LiberationSans-Regular.ttf'),
    fixture('LiberationSans-latin.woff2'),
  ])

  for (const letter of 'aQWgi.@&8') assert.deepEqual(pointsOf(compressed, letter), pointsOf(original, letter), letter)
})

test('finds the side bearings that a WOFF2 font leaves out', async () => {
  const compressed = await read('./fonts/LiberationSerif-side-bearings.woff2')

  for (const letter of 'aéW') {
    const character = letter.codePointAt(0) ?? 0
    const [glyph, original] = [compressed.glyphOf(character), serif.glyphOf(character)]
    assert.equal(compressed.sideBearingOf(glyph), serif.sideBearingOf(original), letter)
    assert.equal(compressed.advanceOf(glyph), serif.advanceOf(original), letter)
  }
})

test('finds a character above the first 65536', () => {
  const font = withMap(3, 10, [...u16(12, 0), ...u32(28, 0, 1, 0x1f600, 0x1f60f, 40)])

  assert.equal(font.glyphOf(0x1f602), 42)
  assert.equal(font.glyphOf(0x1f610), 0)
})

test('finds the letters of a symbol font', () => {
  const font = withMap(3, 0, format4(0xf041, 0xf05a, 7))

  assert.equal(font.glyphOf(0x42), 8)
  assert.equal(font.glyphOf(0xf042), 8)
})

test('takes the typographic metrics when the font asks for them', () => {
  const os2 = new Uint8Array(serif.tables.get('OS/2') ?? [])
  const view = new DataView(os2.buffer)
  view.setUint16(62, 0x80)
  view.setInt16(68, 1024)
  view.setInt16(70, -512)
  view.setInt16(72, 256)

  assert.deepEqual(withTable('OS/2', os2).line, { ascent: 0.5, descent: 0.25, gap: 0.125 })
})

/** A CFF table whose glyphs 1 to 3 have the numbers 500, 501 and 900, in an array of charset ranges. */
const cidKeyed = new Uint8Array([
  ...[1, 0, 4, 1],
  // The names: one, `A`.
  ...[0, 1, 1, 1, 2, 65],
  // The top dictionary: the operator that marks numbered glyphs, then the offset of the charset, 27.
  ...[0, 1, 1, 1, 10, 139, 139, 139, 12, 30, 28, 0, 27, 15],
  ...[0, 0, 0],
  // The charset, in format 1.
  ...[1, ...u16(500), 1, ...u16(900), 0],
])

test('gives the numbers of the glyphs that a CFF font numbers itself', () => {
  // The version, then a count of four glyphs.
  const maxp = new Uint8Array([...u16(0, 0x5000), ...u16(4)])

  const font = new Font(new Map(serif.tables).set('CFF ', cidKeyed).set('maxp', maxp))

  assert.deepEqual([0, 1, 2, 3].map((glyph) => font.cidOf(glyph)), [0, 500, 501, 900])
})

test('uses the glyph as its number in a CFF font without numbers', () => {
  const named = cidKeyed.slice()
  // The operator 12 7 sets the font matrix.
  named[19] = 7

  assert.equal(new Font(new Map(serif.tables).set('CFF ', named)).cidOf(3), 3)
})

const browserCodec = { ...nodeCodec, unbrotli: (data: Uint8Array) => decompress(data) }

for (const [host, codec] of Object.entries({ Node: nodeCodec, browser: browserCodec })) {
  test(`refuses a damaged WOFF2 font with the decompressor of the ${host}`, async () => {
    const file = new Uint8Array(await readFile(new URL('fonts/tiny.woff2', import.meta.url)))
    await readFont(file, codec)

    for (let length = 4; length < file.length; length++) {
      await assert.rejects(readFont(file.slice(0, length), codec), /^Error: the font could not be read$/)
    }
    for (let index = 4; index < file.length; index++) {
      const damaged = file.slice()
      damaged[index] = (damaged[index] ?? 0) ^ 0xff
      // Some bytes change only a value, and the font stays readable.
      await readFont(damaged, codec).catch(({ message }: Error) => assert.equal(message, 'the font could not be read'))
    }
  })
}
