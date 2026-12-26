import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { inflateSync } from 'node:zlib'
import { docx } from './docx.ts'
import { type Font, readFont, viewOf } from '../src/font.ts'
import { codec } from '../src/node-codec.ts'
import { createRenderer } from '../src/node.ts'

const fixture = (name: string) => readFile(new URL(`fonts/${name}`, import.meta.url))

/** Renders one paragraph. */
async function render(text: string, font: Uint8Array): Promise<Buffer> {
  const file = docx(`<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`)
  return Buffer.from((await (await createRenderer({ fonts: [font] })).render(file)).pdf)
}

/** Renders one paragraph, and returns the inflated streams of the PDF. */
async function streamsOf(text: string, font: Uint8Array): Promise<Buffer[]> {
  const file = await render(text, font)
  return [...file.toString('latin1').matchAll(/\/Length (\d+)>>stream\n/g)].map(({ 0: head, 1: length, index }) => {
    const start = index + head.length
    return inflateSync(file.subarray(start, start + Number(length)))
  })
}

async function embeddedFont(text: string, font: Uint8Array): Promise<Font> {
  const file = (await streamsOf(text, font)).find((stream) => stream.readUInt32BE(0) === 0x00010000)
  assert.ok(file)
  return readFont(file, codec)
}

function outline(font: Font, glyph: number): Buffer {
  const loca = viewOf(font.tables, 'loca')
  const isLong = viewOf(font.tables, 'head').getInt16(50) !== 0
  const offset = (index: number) => (isLong ? loca.getUint32(index * 4) : loca.getUint16(index * 2) * 2)
  return Buffer.from(font.tables.get('glyf') ?? []).subarray(offset(glyph), offset(glyph + 1))
}

test('embeds the glyphs an accented letter is made of', async () => {
  const file = await fixture('LiberationSerif-Regular.ttf')
  const original = await readFont(new Uint8Array(file), codec)

  const embedded = await embeddedFont('é', file)

  // The notdef glyph, the letter with its accent, then its two parts.
  assert.equal(embedded.glyphCount, 4)
  assert.equal(outline(embedded, 1).readInt16BE(0), -1)
  assert.equal(outline(embedded, 1).readUInt16BE(12), 2)
  assert.deepEqual(outline(embedded, 2), outline(original, original.glyphOf(0x65)))
})

test('keeps the widths of the glyphs', async () => {
  const file = await fixture('LiberationSerif-Regular.ttf')

  const embedded = await embeddedFont('W', file)
  const pdf = (await render('W', file)).toString('latin1')

  // 1933 units of 2048, which is 943.848 thousandths of an em.
  assert.equal(embedded.advanceOf(1), 1933)
  assert.match(pdf, /\/W\[0\[[\d.]+ 943\.848\]\]/)
})

test('draws the first line under the top margin', async () => {
  const streams = await streamsOf('a', await fixture('LiberationSerif-Regular.ttf'))

  // The ascent is 1825 units of 2048, so 10 points give 792 - 72 - 8.911.
  assert.match(streams[0]?.toString('latin1') ?? '', /^BT\n\/F0 10 Tf\n1 0 0 1 72 711\.089 Tm\(/)
})

test('says which characters the glyphs stand for', async () => {
  const font = await fixture('LiberationSerif-Regular.ttf')

  const streams = (await streamsOf('aé', font)).map((stream) => stream.toString('latin1'))
  const pdf = (await render('aé', font)).toString('latin1')

  const [, id] = /\/ToUnicode (\d+) 0 R/.exec(pdf) ?? []
  assert.match(pdf, new RegExp(`\n${id} 0 obj\n<<\/Filter`))
  assert.ok(streams.some((stream) => stream.includes('2 beginbfchar\n<0001><0061>\n<0002><00e9>\nendbfchar')))
})

test('writes a table of where the objects are', async () => {
  const pdf = (await render('a', await fixture('LiberationSerif-Regular.ttf'))).toString('latin1')

  const table = pdf.slice(Number(/startxref\n(\d+)/.exec(pdf)?.[1]))
  const entries = [...table.matchAll(/^(\d{10}) \d{5} [nf] $/gm)]
  assert.match(table, new RegExp(`^xref\n0 ${entries.length}\n`))
  entries.slice(1).forEach(([, offset], index) => {
    assert.ok(pdf.startsWith(`${index + 1} 0 obj\n`, Number(offset)))
  })
})

test('leaves the font it was given unchanged', async () => {
  const file = await fixture('LiberationSerif-Regular.ttf')
  const before = new Uint8Array(file)

  await streamsOf('é', file)

  assert.deepEqual(new Uint8Array(file), before)
})

test('writes bytes that mean something in a PDF string as text', async () => {
  // The codes follow the order of first use, so these letters reach 0x0D, 0x28, 0x29 and 0x5C.
  const text = Array.from({ length: 95 }, (_, index) => `&#${index + 32};`).join('')

  const content = (await streamsOf(text, await fixture('LiberationSerif-Regular.ttf')))
    .find((stream) => stream.toString('latin1', 0, 2) === 'BT')
    ?.toString('latin1')

  const strings = [...(content ?? '').matchAll(/Tm\(((?:\\[^]|[^\\)])*)\)Tj/g)].map(([, string = '']) => string)
  // A reader takes a bare carriage return for a line feed.
  const codes = strings
    .join('')
    .replaceAll('\r', '\n')
    .replace(/\\([^])/g, (_, c: string) => (c === 'r' ? '\r' : c))
  assert.deepEqual(
    Array.from({ length: codes.length / 2 }, (_, index) => codes.charCodeAt(index * 2 + 1)),
    Array.from({ length: 95 }, (_, index) => index + 1),
  )
})
