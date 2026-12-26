import type { Codec } from './codec.ts'
import { BLACK, type Colour } from './colours.ts'
import { pdfNotWritten } from './errors.ts'
import type { ImageFile } from './images.ts'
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

export async function writePdf({ pages, faces, images }: Layout, codec: Codec): Promise<Uint8Array> {
  for (const { width, height } of pages) {
    if (!(width > 0 && height > 0 && width < Infinity && height < Infinity)) {
      throw pdfNotWritten('the page has no area')
    }
  }
  const faceNames = new Map(faces.map((face, index) => [face, `/F${index}`]))
  // Each stream starts to compress while the next one is written.
  const used = [...new Set(pages.flatMap((page) => page.images.map(({ part }) => part)))]
  const imageNames = new Map(used.map((part, index) => [part, `/I${index}`]))
  const contents = pages.map((page) => codec.deflate(contentOf(page, faceNames, imageNames)))
  const fontObjects = faces.map((face, index) => fontObject(face, index, pageObject(pages.length) + index * OBJECTS_PER_FACE, codec))

  const file = new PdfFile()
  file.object(CATALOG, `<</Type/Catalog/Pages ${PAGES} 0 R>>`)
  const kids = pages.map((_, index) => `${pageObject(index)} 0 R`)
  file.object(PAGES, `<</Type/Pages/Count ${pages.length}/Kids[${kids.join(' ')}]>>`)
  const fonts = faces.map((_, index) => `/F${index} ${pageObject(pages.length) + index * OBJECTS_PER_FACE} 0 R`)
  const firstImage = pageObject(pages.length) + faces.length * OBJECTS_PER_FACE
  const imageObjects = objectsOf(used, images, firstImage)
  const objects = used.length > 0 ? `/XObject<<${used.map((part) => `${imageNames.get(part)} ${imageObjects.ids.get(part)} 0 R`).join('')}>>` : ''
  file.object(RESOURCES, `<</Font<<${fonts.join('')}>>${objects}>>`)
  for (const [index, { width, height, links }] of pages.entries()) {
    const id = pageObject(index)
    const box = `[0 0 ${decimal(width)} ${decimal(height)}]`
    file.object(id, `<</Type/Page/Parent ${PAGES} 0 R/MediaBox${box}/Resources ${RESOURCES} 0 R/Contents ${id + 1} 0 R${linksOf(links, height)}>>`)
    file.stream(id + 1, '', (await contents[index]) ?? new Uint8Array())
  }
  for (const objects of fontObjects) for (const { id, entries, data } of await objects) {
    if (data) file.stream(id, entries, data)
    else file.object(id, `<<${entries}>>`)
  }
  for (const { id, entries, data, filter } of imageObjects.objects) file.stream(id, entries, data, filter)
  return file.finish()
}

function linksOf(links: Page['links'], height: number): string {
  if (links.length === 0) return ''
  const entries = links.map(({ x, y, width, height: tall, address }) => {
    const box = [x, height - y - tall, x + width, height - y].map(decimal).join(' ')
    // The address is a URL, which has no character beyond ASCII.
    return `<</Type/Annot/Subtype/Link/Rect[${box}]/Border[0 0 0]/A<</S/URI/URI(${address.replace(/[\\()]/g, '\\$&')})>>>>`
  })
  return `/Annots[${entries.join('')}]`
}

interface ImageObject {
  readonly id: number
  readonly entries: string
  readonly data: Uint8Array
  readonly filter: string
}

/** The objects of the images, each one after its mask. */
function objectsOf(parts: readonly string[], images: ReadonlyMap<string, ImageFile>, first: number) {
  const objects: ImageObject[] = []
  const ids = new Map<string, number>()
  const add = (entries: string, data: Uint8Array, filter: string) => {
    const id = first + objects.length
    objects.push({ id, entries: `/Type/XObject/Subtype/Image${entries}`, data, filter })
    return id
  }
  for (const part of parts) {
    const image = images.get(part)
    if (!image) continue
    const mask = image.mask && `/SMask ${add(image.mask.entries, image.mask.data, 'FlateDecode')} 0 R`
    ids.set(part, add(image.entries + (mask ?? ''), image.data, image.filter))
  }
  return { objects, ids }
}

const pageObject = (index: number) => FIRST_FREE + index * 2

/** At most three decimals, which is far below what a reader can show. */
const decimal = (value: number) => String(Math.round(value * 1000) / 1000)

/** The content of a page, in a buffer that grows. */
class Content {
  #bytes = new Uint8Array(4096)
  #at = 0

  write(text: string): void {
    this.#reserve(text.length)
    for (let index = 0; index < text.length; index++) this.#bytes[this.#at++] = text.charCodeAt(index)
  }

  /** Two bytes per glyph. */
  writeCodes(codes: Uint16Array, from: number, to: number): void {
    // A backslash may stand before each byte.
    this.#reserve((to - from) * 4)
    for (let index = from; index < to; index++) {
      const code = codes[index] ?? 0
      this.#writeByte(code >> 8)
      this.#writeByte(code & 0xff)
    }
  }

  finish(): Uint8Array {
    return this.#bytes.subarray(0, this.#at)
  }

  #writeByte(byte: number): void {
    const bytes = this.#bytes
    // A parenthesis, a backslash or a carriage return would be read as something else.
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) bytes[this.#at++] = 0x5c
    if (byte === 0x0d) {
      bytes[this.#at++] = 0x5c
      bytes[this.#at++] = 0x72
    } else {
      bytes[this.#at++] = byte
    }
  }

  #reserve(count: number): void {
    if (this.#at + count <= this.#bytes.length) return
    const grown = new Uint8Array(Math.max(this.#at + count, this.#bytes.length * 2))
    grown.set(this.#bytes)
    this.#bytes = grown
  }
}

function contentOf(
  { runs, fills, images, height }: Page,
  faceNames: ReadonlyMap<Face, string>,
  imageNames: ReadonlyMap<string, string>,
): Uint8Array {
  const content = new Content()
  let colour = BLACK
  const use = (wanted: Colour) => {
    if (wanted !== colour) content.write(`${operandsOf(wanted)} rg\n`)
    colour = wanted
  }
  for (const fill of fills) {
    use(fill.colour)
    const bottom = height - fill.y - fill.height
    content.write(`${decimal(fill.x)} ${decimal(bottom)} ${decimal(fill.width)} ${decimal(fill.height)} re f\n`)
  }
  for (const { x, y, width, height: tall, part } of images) {
    const matrix = [width, 0, 0, tall, x, height - y - tall].map(decimal).join(' ')
    content.write(`q ${matrix} cm ${imageNames.get(part)} Do Q\n`)
  }
  content.write('BT\n')
  let font = ''
  let spacing = 0
  for (const { face, style, x, baseline, codes, from, to } of runs) {
    const wanted = `${faceNames.get(face)} ${decimal(style.size)} Tf\n`
    if (wanted !== font) content.write(wanted)
    font = wanted
    use(style.colour)
    if (style.spacing !== spacing) content.write(`${decimal(style.spacing)} Tc\n`)
    spacing = style.spacing
    content.write(`1 0 0 1 ${decimal(x)} ${decimal(height - baseline)} Tm(`)
    content.writeCodes(codes, from, to)
    content.write(')Tj\n')
  }
  content.write('ET')
  return content.finish()
}

/** From 0 to 1 for red, green and blue. */
const operandsOf = (colour: Colour) =>
  [0, 2, 4].map((at) => decimal(Number.parseInt(colour.slice(at, at + 2), 16) / 255)).join(' ')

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

  stream(id: number, entries: string, compressed: Uint8Array, filter = 'FlateDecode'): void {
    this.#offsets[id] = this.#length
    this.#write(`${id} 0 obj\n<<${entries}/Filter/${filter}/Length ${compressed.length}>>stream\n`)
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
