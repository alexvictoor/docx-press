import type { Codec } from './codec.ts'
import { type FontRequest, UNNAMED, substitutesOf } from './fonts.ts'
import { Package } from './package.ts'
import { type Alignment, type ParagraphProperties, readParagraphProperties, readRunProperties } from './properties.ts'
import { Styles, type TextStyle } from './styles.ts'
import { type Theme, readTheme } from './theme.ts'
import { END_OF_FILE, START, XmlReader } from './xml.ts'

/** Lengths are in points. */
export interface PageSetup {
  width: number
  height: number
  left: number
  right: number
  top: number
  bottom: number
}

export interface Paragraph {
  readonly alignment: Alignment
  /** The style of the paragraph mark, which gives an empty line its height. */
  readonly mark: TextStyle
  readonly inlines: readonly Inline[]
}

export type Inline =
  | { readonly type: 'text'; text: string; readonly style: TextStyle }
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
  readonly page: PageSetup = { width: 612, height: 792, left: 72, right: 72, top: 72, bottom: 72 }
  readonly paragraphs: Paragraph[] = []
  warnings: string[] = []

  /** The distinct family, bold and italic in use, in the order of their first use. */
  fontsInUse(): TextStyle[] {
    const used = new Map<string, TextStyle>()
    for (const paragraph of this.paragraphs) {
      for (const style of stylesOf(paragraph)) {
        const key = keyOf(style.family, style)
        if (!used.has(key)) used.set(key, style)
      }
    }
    return [...used.values()]
  }

  requiredFonts(): FontNeed[] {
    const needs = new Map<string, { style: TextStyle; characters: Set<number> }>()
    for (const paragraph of this.paragraphs) {
      for (const style of stylesOf(paragraph)) {
        const key = keyOf(style.family ?? UNNAMED, style)
        if (!needs.has(key)) needs.set(key, { style, characters: new Set() })
      }
      for (const inline of paragraph.inlines) {
        if (inline.type !== 'text') continue
        const need = needs.get(keyOf(inline.style.family ?? UNNAMED, inline.style))
        if (need) collect(inline.text, need.characters)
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
  const reader = new XmlReader(await zip.read('word/document.xml'))
  reader.warnAll(styles.unsupportedDefaults())
  const document = new DocxDocument()
  readBody(reader, document, styles, theme)
  document.warnings = [
    ...[...reader.unsupported].sort().map((element) => `unsupported element: ${element}`),
    ...zip.unreadParts().map((part) => `part not read: ${part}`),
  ]
  return document
}

function readBody(reader: XmlReader, { page, paragraphs }: DocxDocument, styles: Styles, theme: Theme): void {
  for (;;) {
    const token = reader.next()
    if (token === END_OF_FILE) return
    if (token !== START) continue
    switch (reader.name) {
      case 'p':
        paragraphs.push(readParagraph(reader, styles, theme))
        break
      case 'pgSz':
        page.width = twips(reader, 'w:w') ?? page.width
        page.height = twips(reader, 'w:h') ?? page.height
        break
      case 'pgMar':
        page.left = twips(reader, 'w:left') ?? page.left
        page.right = twips(reader, 'w:right') ?? page.right
        page.top = twips(reader, 'w:top') ?? page.top
        page.bottom = twips(reader, 'w:bottom') ?? page.bottom
        break
      case 'document':
      case 'body':
      case 'sectPr':
      case 'sdt':
      case 'sdtContent':
      // The text of a table still shows, one cell below the other.
      case 'tr':
      case 'tc':
        break
      case 'tbl':
        reader.warn()
        break
      default:
        reader.skip()
    }
  }
}

function readParagraph(reader: XmlReader, styles: Styles, theme: Theme): Paragraph {
  let properties: ParagraphProperties = { mark: {} }
  const inlines: Inline[] = []
  reader.children('p', (name) => {
    switch (name) {
      case 'r':
        readRun(reader, styles, theme, properties, inlines)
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
      case 'hyperlink':
      case 'fldSimple':
      case 'oMath':
      case 'oMathPara':
        reader.warn()
        break
      default:
        reader.skip()
    }
  })
  reader.warnAll(styles.unsupportedInParagraph(properties))
  return {
    alignment: styles.alignment(properties),
    mark: styles.textStyle(properties, properties.mark),
    inlines,
  }
}

function readRun(
  reader: XmlReader,
  styles: Styles,
  theme: Theme,
  paragraph: ParagraphProperties,
  inlines: Inline[],
): void {
  let style = styles.textStyle(paragraph, {})
  reader.children('r', (name) => {
    if (name === 'rPr') {
      const direct = readRunProperties(reader, theme)
      reader.warnAll(styles.unsupportedInRun(direct))
      style = styles.textStyle(paragraph, direct)
    } else if (name === 't') {
      pushText(inlines, reader.readText(), style)
    } else if (name === 'br') {
      inlines.push({ type: reader.attribute('w:type') === 'page' ? 'pageBreak' : 'lineBreak' })
    } else {
      reader.skip()
    }
  })
}

/** Word splits a sentence into many runs of one style. They are laid out as one. */
function pushText(inlines: Inline[], text: string, style: TextStyle): void {
  const last = inlines.at(-1)
  if (last?.type === 'text' && isSame(last.style, style)) last.text += text
  else inlines.push({ type: 'text', text, style })
}

const isSame = (a: TextStyle, b: TextStyle) =>
  a.family === b.family && a.size === b.size && a.bold === b.bold && a.italic === b.italic

const keyOf = (family: string | undefined, { bold, italic }: TextStyle) =>
  `${Number(bold)}${Number(italic)}${family === undefined ? '' : `:${family}`}`

/** The styles of its text, or of its mark when it is empty. */
function stylesOf({ inlines, mark }: Paragraph): TextStyle[] {
  const styles = inlines.flatMap((inline) => (inline.type === 'text' && inline.text ? [inline.style] : []))
  return styles.length > 0 ? styles : [mark]
}

function collect(text: string, characters: Set<number>): void {
  for (let index = 0; index < text.length; index++) {
    const c = text.codePointAt(index) ?? 0
    if (c > 0xffff) index++
    characters.add(c)
  }
}

/** A twip is a twentieth of a point. */
function twips(reader: XmlReader, name: string): number | undefined {
  const value = reader.number(name)
  return value === undefined ? undefined : value / 20
}
