import type { Codec } from './codec.ts'
import { pdfNotWritten } from './errors.ts'
import type { Face, Layout, Page } from './layout.ts'
import { viewOf } from './font.ts'
import { subset } from './subset.ts'

const CATALOG = 1
const PAGES = 2
const RESOURCES = 3
const FIRST_FREE = 4
const OBJECTS_PER_FACE = 5
/** The most entries one block of a character map may hold. */
const MAX_ENTRIES = 100

export async function writePdf({ pages, faces }: Layout, codec: Codec): Promise<Uint8Array> {
  for (const { width, height } of pages) {
    if (!(width > 0 && height > 0 && width < Infinity && height < Infinity)) {
      throw pdfNotWritten('the page has no area')
    }
  }
  const faceNames = new Map(faces.map((face, index) => [face, `/F${index}`]))
  // Each stream starts to compress while the next one is written.
  const contents = pages.map((page) => codec.deflate(contentOf(page, faceNames)))
  const fontObjects = faces.map((face, index) => fontObject(face, index, pageObject(pages.length) + index * OBJECTS_PER_FACE, codec))

  const file = new PdfFile()
  file.object(CATALOG, `<</Type/Catalog/Pages ${PAGES} 0 R>>`)
  const kids = pages.map((_, index) => `${pageObject(index)} 0 R`)
  file.object(PAGES, `<</Type/Pages/Count ${pages.length}/Kids[${kids.join(' ')}]>>`)
  const fonts = faces.map((_, index) => `/F${index} ${pageObject(pages.length) + index * OBJECTS_PER_FACE} 0 R`)
  file.object(RESOURCES, `<</Font<<${fonts.join('')}>>>>`)
  for (const [index, { width, height }] of pages.entries()) {
    const id = pageObject(index)
    const box = `[0 0 ${decimal(width)} ${decimal(height)}]`
    file.object(id, `<</Type/Page/Parent ${PAGES} 0 R/MediaBox${box}/Resources ${RESOURCES} 0 R/Contents ${id + 1} 0 R>>`)
    file.stream(id + 1, '', (await contents[index]) ?? new Uint8Array())
  }
  for (const objects of fontObjects) for (const { id, entries, data } of await objects) {
    if (data) file.stream(id, entries, data)
    else file.object(id, `<<${entries}>>`)
  }
  return file.finish()
}

const pageObject = (index: number) => FIRST_FREE + index * 2

/** At most three decimals, which is far below what a reader can show. */
const decimal = (value: number) => String(Math.round(value * 1000) / 1000)

function contentOf({ runs, height }: Page, faceNames: ReadonlyMap<Face, string>): Uint8Array {
  // Each glyph is two bytes, and a backslash may stand before each of them.
  const size = runs.reduce((sum, { from, to }) => sum + (to - from) * 4 + 80, 16)
  const content = new Uint8Array(size)
  let at = 0
  const write = (text: string) => {
    for (let index = 0; index < text.length; index++) content[at++] = text.charCodeAt(index)
  }
  const writeByte = (byte: number) => {
    // A parenthesis, a backslash or a carriage return would be read as something else.
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) content[at++] = 0x5c
    if (byte === 0x0d) {
      content[at++] = 0x5c
      content[at++] = 0x72
    } else {
      content[at++] = byte
    }
  }
  write('BT\n')
  let font = ''
  for (const { face, size, x, baseline, codes, from, to } of runs) {
    const wanted = `${faceNames.get(face)} ${decimal(size)} Tf\n`
    if (wanted !== font) write(wanted)
    font = wanted
    write(`1 0 0 1 ${decimal(x)} ${decimal(height - baseline)} Tm(`)
    for (let index = from; index < to; index++) {
      const code = codes[index] ?? 0
      writeByte(code >> 8)
      writeByte(code & 0xff)
    }
    write(')Tj\n')
  }
  write('ET')
  return content.subarray(0, at)
}

interface PdfObject {
  readonly id: number
  readonly entries: string
  readonly data?: Uint8Array
}

async function fontObject(face: Face, index: number, id: number, codec: Codec): Promise<PdfObject[]> {
  const { font } = face
  const name = `/${tagOf(face, index)}+${font.postScriptName.replace(/[^\w-]/g, '') || 'Font'}`
  const file = font.isCff ? (font.tables.get('CFF ') ?? new Uint8Array()) : subset(font, face.glyphs)
  const [data, characterMap] = await Promise.all([
    codec.deflate(file),
    codec.deflate(new TextEncoder().encode(characterMapOf(face))),
  ])
  const scale = 1000 / font.unitsPerEm
  const head = viewOf(font.tables, 'head')
  const box = [36, 38, 40, 42].map((at) => Math.round(head.getInt16(at) * scale))
  const { ascent, descent } = font.line
  const system = '/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>'
  const [kind, embedded, format] = font.isCff
    ? ['CIDFontType0', 'FontFile3', '/Subtype/CIDFontType0C']
    : ['CIDFontType2/CIDToGIDMap/Identity', 'FontFile2', `/Length1 ${file.length}`]
  const metrics = `/Ascent ${Math.round(ascent * 1000)}/Descent ${Math.round(-descent * 1000)}/CapHeight ${Math.round(ascent * 1000)}`
  const style = `/Flags ${font.italic ? 68 : 4}/ItalicAngle ${font.italic ? -12 : 0}/StemV ${font.bold ? 140 : 80}`
  return [
    {
      id,
      entries: `/Type/Font/Subtype/Type0/BaseFont${name}/Encoding/Identity-H/DescendantFonts[${id + 1} 0 R]/ToUnicode ${id + 3} 0 R`,
    },
    {
      id: id + 1,
      entries: `/Type/Font/Subtype/${kind}/BaseFont${name}${system}/FontDescriptor ${id + 2} 0 R/DW 0/W[${widthsOf(face)}]`,
    },
    {
      id: id + 2,
      entries: `/Type/FontDescriptor/FontName${name}${style}/FontBBox[${box.join(' ')}]${metrics}/${embedded} ${id + 4} 0 R`,
    },
    { id: id + 3, entries: '', data: characterMap },
    { id: id + 4, entries: format, data },
  ]
}

const widthsOf = ({ advances }: Face) => {
  let widths = ''
  let expected = -1
  advances.forEach((advance, code) => {
    widths += `${code === expected ? ' ' : `${expected < 0 ? '' : ']'}${code}[`}${decimal(advance * 1000)}`
    expected = code + 1
  })
  return `${widths}]`
}

/** Six letters that tell the subsets of one font apart. */
function tagOf({ characters }: Face, index: number): string {
  let hash = index + 1
  characters.forEach((character) => (hash = (Math.imul(hash, 31) + character) >>> 0))
  return Array.from({ length: 6 }, (_, place) => String.fromCharCode(65 + (Math.floor(hash / 26 ** place) % 26))).join('')
}

/** Lets a reader copy and search the text. */
function characterMapOf({ characters }: Face): string {
  const entries: string[] = []
  characters.forEach((character, code) => {
    if (code > 0) entries.push(`<${hex(code)}><${Array.from(utf16(character), hex).join('')}>`)
  })
  const blocks: string[] = []
  for (let from = 0; from < entries.length; from += MAX_ENTRIES) {
    const block = entries.slice(from, from + MAX_ENTRIES)
    blocks.push(`${block.length} beginbfchar\n${block.join('\n')}\nendbfchar\n`)
  }
  return `/CIDInit/ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo<</Registry(Adobe)/Ordering(UCS)/Supplement 0>>def
/CMapName/Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000><FFFF>
endcodespacerange
${blocks.join('')}endcmap
CMapName currentdict/CMap defineresource pop
end
end`
}

const hex = (value: number) => value.toString(16).padStart(4, '0')

function utf16(character: number): number[] {
  const text = String.fromCodePoint(character)
  return Array.from({ length: text.length }, (_, index) => text.charCodeAt(index))
}

/** Writes the objects, and remembers where each one starts. */
class PdfFile {
  readonly #chunks: Uint8Array[] = []
  readonly #offsets: number[] = []
  #length = 0

  constructor() {
    this.#write('%PDF-1.7\n%')
    // Bytes above 127 tell tools that the file is not text.
    this.#append(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))
  }

  object(id: number, body: string): void {
    this.#offsets[id] = this.#length
    this.#write(`${id} 0 obj\n${body}\nendobj\n`)
  }

  stream(id: number, entries: string, compressed: Uint8Array): void {
    this.#offsets[id] = this.#length
    this.#write(`${id} 0 obj\n<<${entries}/Filter/FlateDecode/Length ${compressed.length}>>stream\n`)
    this.#append(compressed)
    this.#write('\nendstream\nendobj\n')
  }

  finish(): Uint8Array {
    const start = this.#length
    const entries = this.#offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    const size = entries.length + 1
    this.#write(`xref\n0 ${size}\n0000000000 65535 f \n${entries.join('')}`)
    this.#write(`trailer\n<</Size ${size}/Root ${CATALOG} 0 R>>\nstartxref\n${start}\n%%EOF\n`)
    const file = new Uint8Array(this.#length)
    let at = 0
    for (const chunk of this.#chunks) {
      file.set(chunk, at)
      at += chunk.length
    }
    return file
  }

  #write(text: string): void {
    this.#append(new TextEncoder().encode(text))
  }

  #append(bytes: Uint8Array): void {
    this.#chunks.push(bytes)
    this.#length += bytes.length
  }
}
