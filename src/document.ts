import type { Codec } from './codec.ts'
import { type FontRequest, UNNAMED, substitutesOf } from './fonts.ts'
import { type OpenField, type PageField, nameOf, pageFieldOf } from './fields.ts'
import { type Picture, readDrawing } from './drawings.ts'
import { type ImageFile, readImage } from './images.ts'
import { type Label, Numbering, formatNumber } from './numbering.ts'
import { Package } from './package.ts'
import { type Alignment, type ParagraphProperties, inherit, readParagraphProperties, readRunProperties, twips } from './properties.ts'
import { readLinks, readRelationships } from './relationships.ts'
import { type Settings, readSettings } from './settings.ts'
import { type ParagraphStyle, Styles, type Surroundings, type TextStyle, isSameStyle } from './styles.ts'
import { fromSymbolFont } from './symbols.ts'
import { type Table, readTable } from './tables.ts'
import { type Theme, readTheme } from './theme.ts'
import { END_OF_FILE, START, XmlReader } from './xml.ts'

/** Lengths are in points. */
export interface PageSetup {
  width: number
  height: number
  left: number
  right: number
  /** A negative margin holds even when the header, or the footer, is taller. */
  top: number
  bottom: number
  /** From the edge of the page to the header and to the footer. */
  header: number
  footer: number
}

/** What repeats on the pages. A page without its own kind has nothing there. */
export interface Repeated {
  first?: readonly Block[]
  even?: readonly Block[]
  default?: readonly Block[]
}

export interface PageNumbers {
  start: number
  format: string
}

export interface Paragraph {
  readonly type: 'paragraph'
  readonly style: ParagraphStyle
  /** The style of the paragraph mark, which gives an empty line its height. */
  readonly mark: TextStyle
  readonly inlines: readonly Inline[]
  /** How the number of a list item stands on its position. The number is the first inline. */
  readonly labelAlignment: Alignment
}

export type Block = Paragraph | Table

export type Inline =
  | { readonly type: 'text'; text: string; readonly style: TextStyle; readonly link?: string | undefined }
  | { readonly type: 'tab'; readonly style: TextStyle }
  | { readonly type: 'image'; readonly picture: Picture; readonly link?: string | undefined }
  | { readonly type: 'field'; readonly field: PageField; readonly style: TextStyle }
  | { readonly type: 'lineBreak' }
  | { readonly type: 'pageBreak' }

/** A font that a document needs. */
export interface FontNeed extends FontRequest {
  readonly substitutes: readonly string[]
  /** The distinct characters drawn in this font, sorted. */
  readonly characters: string
}

/** A docx, read and ready to lay out. */
export class DocxDocument {
  readonly page: PageSetup = { width: 612, height: 792, left: 72, right: 72, top: 72, bottom: 72, header: 36, footer: 36 }
  readonly pageNumbers: PageNumbers = { start: 1, format: 'decimal' }
  /** Whether the first page has a header and a footer of its own. */
  hasTitlePage = false
  readonly headers: Repeated = {}
  readonly footers: Repeated = {}
  readonly blocks: Block[] = []
  readonly settings: Settings
  /** The images that can be drawn, by the part that holds them. */
  readonly images = new Map<string, ImageFile>()
  warnings: string[] = []

  constructor(settings: Settings) {
    this.settings = settings
  }

  /** The distinct family, bold and italic in use, in the order of their first use. */
  fontsInUse(): TextStyle[] {
    const used = new Map<string, TextStyle>()
    for (const paragraph of this.#paragraphs()) {
      for (const style of stylesOf(paragraph)) {
        const key = keyOf(style.family, style)
        if (!used.has(key)) used.set(key, style)
      }
    }
    return [...used.values()]
  }

  /** Every paragraph, wherever it stands. */
  *#paragraphs(): Generator<Paragraph> {
    yield* paragraphsIn(this.blocks)
    for (const { first, even, default: other } of [this.headers, this.footers]) {
      for (const blocks of [first, even, other]) if (blocks) yield* paragraphsIn(blocks)
    }
  }

  requiredFonts(): FontNeed[] {
    const needs = new Map<string, { style: TextStyle; characters: Set<number> }>()
    for (const paragraph of this.#paragraphs()) {
      for (const style of stylesOf(paragraph)) {
        const key = keyOf(style.family ?? UNNAMED, style)
        if (!needs.has(key)) needs.set(key, { style, characters: new Set() })
      }
      for (const inline of paragraph.inlines) {
        if (inline.type !== 'text' && inline.type !== 'field') continue
        const need = needs.get(keyOf(inline.style.family ?? UNNAMED, inline.style))
        if (need) collect(inline.type === 'text' ? inline.text : charactersOf(inline.field.format ?? this.pageNumbers.format), need.characters)
      }
    }
    return [...needs.values()].map(({ style: { family = UNNAMED, bold, italic }, characters }) => ({
      family,
      bold,
      italic,
      substitutes: substitutesOf(family),
      characters: [...characters]
        .sort((a, b) => a - b)
        .map((c) => String.fromCodePoint(c))
        .join(''),
    }))
  }
}

export async function openDocument(docx: Uint8Array, codec: Codec): Promise<DocxDocument> {
  const zip = new Package(docx, codec)
  const themeXml = await zip.readOptional('word/theme/theme1.xml')
  const theme = themeXml === undefined ? {} : readTheme(themeXml)
  const stylesXml = await zip.readOptional('word/styles.xml')
  const styles = stylesXml === undefined ? new Styles() : Styles.read(stylesXml, theme)
  const numberingXml = await zip.readOptional('word/numbering.xml')
  const numbering = numberingXml === undefined ? new Numbering() : Numbering.read(numberingXml, theme)
  const reader = new XmlReader(await zip.read('word/document.xml'))
  reader.warnAll(styles.unsupportedDefaults())
  const document = new DocxDocument(readSettings(await zip.readOptional('word/settings.xml')))
  const targets = await zip.readOptional('word/_rels/document.xml.rels')
  const relationships = readRelationships(targets)
  const links = readLinks(targets)
  const pictures = new Set<string>()
  const context = { styles, theme, numbering, relationships, links, pictures, fields: [], isRepeated: false }
  const references = readBody(reader, document, context)
  const known = new Set<string>()
  const unsupported = new Set(reader.unsupported)
  for (const { kind, type, id } of references) {
    const part = relationships.get(id)
    if (part === undefined) continue
    known.add(part)
    const isShown = type === 'default' || (type === 'first' ? document.hasTitlePage : document.settings.hasEvenHeaders)
    const xml = isShown ? await zip.readOptional(part) : undefined
    if (xml === undefined) continue
    const own = await zip.readOptional(part.replace(/[^/]*$/, '_rels/$&.rels'))
    const reader = new XmlReader(xml)
    const inside = { ...context, relationships: readRelationships(own), links: readLinks(own), fields: [], isRepeated: true }
    const blocks: Block[] = []
    reader.elements((name) => {
      if (name !== 'hdr' && name !== 'ftr') readBlock(reader, inside, blocks)
    })
    document[kind][type] = blocks
    for (const element of reader.unsupported) unsupported.add(element)
  }
  for (const part of ['word/footnotes.xml', 'word/endnotes.xml']) {
    if (!holdsNotes(await zip.readOptional(part))) known.add(part)
  }
  const notDrawn = await readImages(pictures, zip, codec, document.images)
  document.warnings = [
    ...[...unsupported].sort().map((element) => `unsupported element: ${element}`),
    ...notDrawn.map((part) => `image not drawn: ${part}`),
    ...zip.unreadParts(known).map((part) => `part not read: ${part}`),
  ]
  return document
}

/** Whether there is a note, beside the lines that separate notes from the text. */
function holdsNotes(xml: string | undefined): boolean {
  const reader = new XmlReader(xml ?? '')
  let holds = false
  reader.elements((name) => {
    if (name !== 'footnote' && name !== 'endnote') return
    if ((reader.attribute('w:type') ?? 'normal') === 'normal') holds = true
  })
  return holds
}

/** Returns the parts that hold no image that can be drawn. */
async function readImages(
  parts: Iterable<string>,
  zip: Package,
  codec: Codec,
  images: Map<string, ImageFile>,
): Promise<string[]> {
  const notDrawn: string[] = []
  await Promise.all(
    Array.from(parts, async (part) => {
      const file = await zip.readBytes(part)
      const image = file && (await readImage(file, codec))
      if (image) images.set(part, image)
      else notDrawn.push(part)
    }),
  )
  return [...parts].filter((part) => notDrawn.includes(part))
}

/** What the text refers to. */
interface Context {
  readonly styles: Styles
  readonly theme: Theme
  readonly numbering: Numbering
  readonly relationships: ReadonlyMap<string, string>
  /** The addresses that the text may link to. */
  readonly links: ReadonlyMap<string, string>
  /** The address that the text links to. */
  readonly link?: string | undefined
  /** Collects the parts of the images in use. */
  readonly pictures: Set<string>
  /** What the table around the text sets. */
  readonly surroundings?: Surroundings
  /** The fields around the text, the innermost last. */
  readonly fields: OpenField[]
  /** Whether the text repeats on each page. */
  readonly isRepeated: boolean
}

/** What the section shows on its pages. */
interface Reference {
  readonly kind: 'headers' | 'footers'
  readonly type: keyof Repeated
  readonly id: string
}

function readBody(reader: XmlReader, document: DocxDocument, context: Context): Reference[] {
  const { page, blocks, pageNumbers } = document
  const references: Reference[] = []
  for (;;) {
    const token = reader.next()
    if (token === END_OF_FILE) return references
    if (token !== START) continue
    switch (reader.name) {
      case 'pgSz':
        page.width = twips(reader, 'w:w') ?? page.width
        page.height = twips(reader, 'w:h') ?? page.height
        break
      case 'pgMar':
        page.left = twips(reader, 'w:left') ?? page.left
        page.right = twips(reader, 'w:right') ?? page.right
        page.top = twips(reader, 'w:top') ?? page.top
        page.bottom = twips(reader, 'w:bottom') ?? page.bottom
        page.header = twips(reader, 'w:header') ?? page.header
        page.footer = twips(reader, 'w:footer') ?? page.footer
        break
      case 'headerReference':
      case 'footerReference': {
        const type = reader.attribute('w:type') ?? 'default'
        const id = reader.attribute('r:id')
        if (id === undefined || (type !== 'first' && type !== 'even' && type !== 'default')) reader.warn()
        else references.push({ kind: reader.name === 'headerReference' ? 'headers' : 'footers', type, id })
        break
      }
      case 'titlePg':
        document.hasTitlePage = reader.isOn()
        break
      case 'pgNumType': {
        pageNumbers.start = reader.number('w:start') ?? pageNumbers.start
        const format = reader.attribute('w:fmt') ?? pageNumbers.format
        if (formatNumber(1, format) === undefined || reader.attribute('w:chapStyle') !== undefined) reader.warn()
        else pageNumbers.format = format
        break
      }
      case 'cols':
        if ((reader.number('w:num') ?? 1) > 1) reader.skip()
        else reader.skipSilently()
        break
      case 'docGrid':
        // Without a type, the grid moves nothing.
        if ((reader.attribute('w:type') ?? 'default') !== 'default') reader.warn()
        break
      case 'document':
      case 'body':
      case 'sectPr':
        break
      default:
        readBlock(reader, context, blocks)
    }
  }
}

function readBlock(reader: XmlReader, context: Context, blocks: Block[]): void {
  switch (reader.name) {
    case 'p':
      blocks.push(readParagraph(reader, context))
      break
    case 'tbl':
      blocks.push(readTable(reader, context.styles, (surroundings, onProperties) => {
        const content: Block[] = []
        const inside = { ...context, surroundings }
        reader.children('tc', (name) => (name === 'tcPr' ? onProperties() : readBlock(reader, inside, content)))
        return content
      }))
      break
    case 'sdt':
    case 'sdtContent':
      break
    default:
      reader.skip()
  }
}

function readParagraph(reader: XmlReader, context: Context): Paragraph {
  const { styles, theme, numbering, surroundings } = context
  let properties: ParagraphProperties = {}
  let inlines: Inline[] = []
  let link: string | undefined
  const visit = (name: string) => {
    switch (name) {
      case 'r':
        readRun(reader, link === undefined ? context : { ...context, link }, properties, inlines)
        break
      case 'pPr':
        properties = readParagraphProperties(reader, theme)
        break
      case 'del':
      case 'moveFrom':
        reader.skipSilently()
        break
      case 'ins':
      case 'moveTo':
      case 'smartTag':
      case 'sdt':
      case 'sdtContent':
        break
      case 'hyperlink': {
        const around = link
        link = context.links.get(reader.attribute('r:id') ?? '')
        if (link === undefined) reader.warn()
        reader.children('hyperlink', visit)
        link = around
        break
      }
      case 'fldSimple': {
        const field = context.isRepeated ? pageFieldOf(reader.attribute('w:instr') ?? '') : undefined
        if (!field) {
          reader.warn()
          break
        }
        const around = inlines
        inlines = []
        reader.children('fldSimple', visit)
        // The number looks like the result that it replaces.
        const result = inlines.find((inline) => inline.type === 'text')
        inlines = around
        inlines.push({ type: 'field', field, style: result?.style ?? styles.textStyle(properties, {}, surroundings) })
        break
      }
      case 'oMath':
      case 'oMathPara':
        reader.warn()
        break
      default:
        reader.skip()
    }
  }
  reader.children('p', visit)
  reader.warnAll(styles.unsupportedInParagraph(properties))
  const { list, level } = styles.listOf(properties)
  const label = list === undefined ? undefined : numbering.next(list, level, styles.idOf(properties))
  if (label) {
    reader.warnAll(label.unsupported)
    inlines.unshift(...labelInlines(label, context, properties))
  }
  return {
    type: 'paragraph',
    style: styles.paragraphStyle(properties, { ...surroundings, level: label?.paragraph }),
    mark: styles.textStyle(properties, properties.mark ?? {}, surroundings),
    inlines,
    labelAlignment: label?.alignment ?? 'left',
  }
}

/** The number looks like the paragraph mark, except where its level says otherwise. */
function labelInlines(
  { text, suffix, run }: Label,
  { styles, surroundings }: Context,
  paragraph: ParagraphProperties,
): Inline[] {
  const symbols = fromSymbolFont(run.family, text)
  const own = symbols === undefined ? { ...run } : { ...run, family: undefined }
  const style = styles.textStyle(paragraph, inherit(own, paragraph.mark), surroundings)
  const shown = (symbols ?? text) + (suffix === 'space' ? ' ' : '')
  return [{ type: 'text', text: shown, style }, ...(suffix === 'tab' ? [{ type: 'tab', style } as const] : [])]
}

function readRun(
  reader: XmlReader,
  { styles, theme, relationships, pictures, surroundings, link, fields, isRepeated }: Context,
  paragraph: ParagraphProperties,
  inlines: Inline[],
): void {
  let style = styles.textStyle(paragraph, {}, surroundings)
  /** Ends the instruction of the innermost field. */
  const startResult = () => {
    const field = fields.at(-1)
    if (!field || field.isResult) return
    field.isResult = true
    const isShown = !fields.some(isHiding)
    const value = isRepeated ? pageFieldOf(field.instruction) : undefined
    field.isReplaced = value !== undefined
    if (value && isShown) inlines.push({ type: 'field', field: value, style })
    else if (!value) reader.warnAll([field.instruction.trim() ? `field ${nameOf(field.instruction)}` : 'fldChar'])
  }
  reader.children('r', (name) => {
    if (name === 'rPr') {
      const direct = readRunProperties(reader, theme)
      reader.warnAll(styles.unsupportedInRun(direct))
      style = styles.textStyle(paragraph, direct, surroundings)
    } else if (name === 'fldChar') {
      const type = reader.attribute('w:fldCharType')
      if (type === 'begin') fields.push({ instruction: '', isResult: false, isReplaced: false })
      else startResult()
      if (type === 'end') fields.pop()
    } else if (name === 'instrText') {
      const field = fields.at(-1)
      const text = reader.readText()
      if (field) field.instruction += text
    } else if (fields.some(isHiding)) {
      reader.skipSilently()
    } else if (name === 't') {
      // Some programs write the character where Word writes `w:tab`.
      for (const [index, text] of reader.readText().split('\t').entries()) {
        if (index > 0) inlines.push({ type: 'tab', style })
        if (text !== '' || index === 0) pushText(inlines, text, style, link)
      }
    } else if (name === 'tab') {
      inlines.push({ type: 'tab', style })
    } else if (name === 'drawing') {
      const picture = readDrawing(reader, relationships)
      if (!picture) return
      pictures.add(picture.part)
      inlines.push({ type: 'image', picture, link })
    } else if (name === 'Fallback') {
      // The other form of content that was just read.
      reader.skipSilently()
    } else if (name === 'br') {
      inlines.push({ type: reader.attribute('w:type') === 'page' ? 'pageBreak' : 'lineBreak' })
    } else if (name !== 'AlternateContent' && name !== 'Choice') {
      reader.skip()
    }
  })
}

/** The text of an instruction, and a result that is replaced, do not show. */
const isHiding = ({ isResult, isReplaced }: OpenField) => !isResult || isReplaced

/** Word splits a sentence into many runs of one style. They are laid out as one. */
function pushText(inlines: Inline[], text: string, style: TextStyle, link: string | undefined): void {
  const last = inlines.at(-1)
  if (last?.type === 'text' && last.link === link && isSameStyle(last.style, style)) last.text += text
  else inlines.push({ type: 'text', text, style, link })
}

const keyOf = (family: string | undefined, { bold, italic }: TextStyle) =>
  `${Number(bold)}${Number(italic)}${family === undefined ? '' : `:${family}`}`

/** Every paragraph, also those inside tables. */
function* paragraphsIn(blocks: readonly Block[]): Generator<Paragraph> {
  for (const block of blocks) {
    if (block.type === 'paragraph') yield block
    else for (const { cells } of block.rows) for (const cell of cells) yield* paragraphsIn(cell.blocks)
  }
}

/** The styles of its text, or of its mark when it is empty. */
function stylesOf({ inlines, mark }: Paragraph): TextStyle[] {
  const styles = inlines.flatMap((inline) => ((inline.type === 'text' && inline.text) || inline.type === 'field' ? [inline.style] : []))
  return styles.length > 0 ? styles : [mark]
}

/** What a number in this format may be made of. */
const charactersOf = (format: string) =>
  format.endsWith('Roman') ? cased('IVXLCDM', format) : format.endsWith('Letter') ? cased('ABCDEFGHIJKLMNOPQRSTUVWXYZ', format) : '0123456789'
const cased = (letters: string, format: string) => (format.startsWith('lower') ? letters.toLowerCase() : letters)

function collect(text: string, characters: Set<number>): void {
  for (let index = 0; index < text.length; index++) {
    const c = text.codePointAt(index) ?? 0
    if (c > 0xffff) index++
    characters.add(c)
  }
}
