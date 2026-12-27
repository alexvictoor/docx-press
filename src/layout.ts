import { NO_BORDERS, type ParagraphBorder } from './borders.ts'
import { NO_FILL } from './colours.ts'
import { type Band, type Column, type Link, type Page, Pages, Stack, emptyBand, place } from './columns.ts'
import type { Picture } from './drawings.ts'
import type { ImageFile } from './images.ts'
import type { Block, DocxDocument, Inline, Paragraph } from './document.ts'
import { noFont } from './errors.ts'
import type { PageField } from './fields.ts'
import { Face, Glyphs, Run } from './faces.ts'
import type { Font } from './font.ts'
import { type FontSet, describeRequest } from './fonts.ts'
import { formatNumber } from './numbering.ts'
import type { Settings } from './settings.ts'
import type { ParagraphStyle, TextStyle } from './styles.ts'
import { type Span, drawTable } from './table-layout.ts'

export type { Box, Page } from './columns.ts'
export type { Face, Run } from './faces.ts'

/** Lengths are in points, from the top left corner of the page. */
export interface Layout {
  readonly pages: readonly Page[]
  readonly faces: readonly Face[]
  readonly images: ReadonlyMap<string, ImageFile>
  readonly warnings: readonly string[]
}

const SPACE = 32
const TAB = 9
/** Stands for an image among the glyphs. */
const OBJECT = 0xfffc
/** Hides the noise of adding fractions, in points. */
const TOLERANCE = 0.001
/** How much of a line of a fixed height stands above the baseline. */
const ABOVE_BASELINE = 0.8

/** Glyphs that follow each other in one face and one style, one tab or one image. */
interface Segment {
  readonly face: Face
  readonly style: TextStyle
  readonly to: number
  readonly isTab?: boolean
  readonly picture?: Picture
  readonly link?: string | undefined
}

interface Line {
  readonly from: number
  readonly to: number
  /** From the left edge of the column. */
  readonly indent: number
  /** The width that text may take. */
  readonly limit: number
  readonly isFirst: boolean
  readonly isLast: boolean
}

/** Whether a paragraph shares its box with the one above and the one below. */
interface Joins {
  readonly above: boolean
  readonly below: boolean
}

export function layOut(document: DocxDocument, fonts: FontSet): Layout {
  if (fonts.isEmpty && document.blocks.length > 0) throw noFont()
  const { page } = document
  const composer = new Composer(fonts, document)
  const span = { left: page.left, width: page.width - page.left - page.right }
  const pages = composePages(document, composer, span)
  const replaced = document.fontsInUse().flatMap(({ family, bold, italic }) => {
    // A document that names no family gets the default font, which is not a replacement.
    if (family === undefined) return []
    const request = { family, bold, italic }
    const used = fonts.replacement(request)
    return used === undefined ? [] : [`font replaced: ${describeRequest(request)} by ${used}`]
  })
  const missing = [...composer.missing].sort((a, b) => a - b).map((c) => String.fromCodePoint(c))
  return {
    pages,
    faces: composer.faces,
    images: document.images,
    warnings: [
      ...document.warnings,
      ...new Set(replaced),
      ...(missing.length > 0 ? [`characters missing from the font: ${missing.join('')}`] : []),
    ],
  }
}

/** Lays out the text, then what repeats on each page: the number of pages is known only then. */
function composePages(document: DocxDocument, composer: Composer, span: Span): Page[] {
  const { page, settings, pageNumbers, headers, footers } = document
  const isEven = (index: number) => settings.hasEvenHeaders && (pageNumbers.start + index) % 2 === 0
  const kindOf = (index: number) => (document.hasTitlePage && index === 0 ? 'first' : isEven(index) ? 'even' : 'default')
  const stack = (blocks: readonly Block[]) => {
    const stack = new Stack(settings.addsSpacing)
    composer.add(blocks, stack, span)
    return { pieces: stack.pieces, height: stack.finish() }
  }
  // Measured first: a page may open in the middle of a paragraph.
  const heights = new Map(
    [headers, footers].flatMap(({ first, even, default: other }) =>
      [first, even, other].flatMap((blocks) => (blocks ? [[blocks, stack(blocks).height] as const] : [])),
    ),
  )
  const marginOf = (margin: number, distance: number, blocks: readonly Block[] | undefined) =>
    margin < 0 ? -margin : blocks ? Math.max(margin, distance + (heights.get(blocks) ?? 0)) : margin
  const pages = new Pages(page, settings.addsSpacing, (index) => ({
    top: marginOf(page.top, page.header, headers[kindOf(index)]),
    bottom: page.height - marginOf(page.bottom, page.footer, footers[kindOf(index)]),
  }))
  composer.add(document.blocks, pages, span)
  const all = pages.finish()
  for (const [index, onto] of all.entries()) {
    composer.pageField = ({ value, format }) => {
      const [number, usual] = value === 'page' ? [pageNumbers.start + index, pageNumbers.format] : [all.length, 'decimal']
      return formatNumber(number, format ?? usual) ?? String(number)
    }
    const header = headers[kindOf(index)]
    if (header) for (const { top, band } of stack(header).pieces) place(band, page.header + top, onto)
    const footer = footers[kindOf(index)]
    if (!footer) continue
    const { pieces, height } = stack(footer)
    for (const { top, band } of pieces) place(band, page.height - page.footer - height + top, onto)
  }
  return all
}

/** Turns paragraphs into lines, and tables into rows. */
class Composer {
  readonly missing = new Set<number>()
  /** What a field shows on the page that is composed. */
  pageField: (field: PageField) => string = () => '1'
  readonly #fonts: FontSet
  readonly #settings: Settings
  readonly #images: ReadonlyMap<string, ImageFile>
  readonly #faces = new Map<Font, Face>()
  readonly #glyphs = new Glyphs()

  constructor(fonts: FontSet, { settings, images }: DocxDocument) {
    this.#fonts = fonts
    this.#images = images
    this.#settings = settings
  }

  get faces(): Face[] {
    return [...this.#faces.values()]
  }

  add(blocks: readonly Block[], column: Column, span: Span, isInCell = false): void {
    for (const [index, block] of blocks.entries()) {
      if (block.type === 'paragraph') {
        const joins = { above: areJoined(blocks[index - 1], block), below: areJoined(block, blocks[index + 1]) }
        this.#addParagraph(block, column, span, joins)
      } else {
        const alignsText = this.#settings.alignsTableText && !isInCell
        const compose = (content: readonly Block[], cell: Column, inside: Span) => this.add(content, cell, inside, true)
        drawTable(block, column, span, compose, { alignsText, addsSpacing: this.#settings.addsSpacing })
      }
    }
  }

  #addParagraph(paragraph: Paragraph, column: Column, span: Span, joins: Joins): void {
    const { style } = paragraph
    column.startParagraph(style)
    let segments: Segment[] = []
    let from = this.#glyphs.length
    let isFirst = true
    const flush = (isLast = false) => {
      this.#breakLines(paragraph, segments, from, column, span, isFirst, isLast, joins)
      segments = []
      from = this.#glyphs.length
      isFirst = false
    }
    let isEmpty = true
    for (const inline of paragraph.inlines) {
      switch (inline.type) {
        case 'text':
          this.#pushText(inline, segments)
          break
        case 'field':
          this.#pushText({ text: this.pageField(inline.field), style: inline.style }, segments)
          break
        case 'tab':
          this.#glyphs.push(TAB, 0)
          segments.push({ face: this.#mainFace(inline.style), style: inline.style, to: this.#glyphs.length, isTab: true })
          break
        case 'image': {
          const { picture, link } = inline
          const { mark } = paragraph
          this.#glyphs.push(OBJECT, picture.width)
          segments.push({ face: this.#mainFace(mark), style: mark, to: this.#glyphs.length, picture, link })
          break
        }
        case 'lineBreak':
          flush()
          break
        case 'pageBreak': {
          const hasText = !isEmpty
          flush()
          column.breakPage(style, hasText)
          break
        }
      }
      isEmpty = false
    }
    flush(true)
    column.endParagraph(style)
  }

  #faceOf(font: Font): Face {
    let face = this.#faces.get(font)
    if (!face) {
      face = new Face(font)
      this.#faces.set(font, face)
    }
    return face
  }

  #mainFace(style: TextStyle): Face {
    const font = this.#fonts.select(style.family, style)
    if (!font) throw noFont()
    return this.#faceOf(font)
  }

  #pushText({ text, style, link }: Omit<Extract<Inline, { type: 'text' }>, 'type'>, segments: Segment[]): void {
    if (text === '') return
    const { size, spacing } = style
    const main = this.#mainFace(style)
    const glyphs = this.#glyphs
    glyphs.reserve(text.length)
    const { codes, characters, widths } = glyphs
    let others: Face[] | undefined
    let current = main
    let { advances } = main
    let at = glyphs.length
    const start = at
    for (let index = 0; index < text.length; index++) {
      let character = text.charCodeAt(index)
      if (character >= 0xd800 && character < 0xdc00) {
        character = text.codePointAt(index) ?? character
        if (character > 0xffff) index++
      }
      // A line end inside the text of a run is a space.
      if (character < SPACE) character = SPACE
      let face = main
      let code = main.codeOf(character)
      if (code === 0) {
        others ??= this.#fonts.filesOf(main.font).map((font) => this.#faceOf(font))
        const other = others.find((face) => face.codeOf(character) !== 0)
        if (other) {
          face = other
          code = other.codeOf(character)
        } else {
          this.missing.add(character)
        }
      }
      if (face !== current) {
        if (at > start) segments.push({ face: current, style, to: at, link })
        current = face
        advances = face.advances
      }
      codes[at] = code
      characters[at] = character
      widths[at] = (advances[code] ?? 0) * size + spacing
      at++
    }
    segments.push({ face: current, style, to: at, link })
    glyphs.length = at
  }

  /** Fills each line with as many words as fit, and lets trailing spaces overflow. A paragraph without a
   * glyph is one empty line. */
  #breakLines(
    paragraph: Paragraph,
    segments: readonly Segment[],
    from: number,
    column: Column,
    span: Span,
    isFirst: boolean,
    isLast: boolean,
    joins: Joins,
  ): void {
    const { widths, characters, length: to } = this.#glyphs
    const { style, labelAlignment } = paragraph
    let indent = style.left + (isFirst ? style.firstLine : 0)
    if (isFirst && labelAlignment !== 'left') {
      const label = this.#glyphs.width(from, segments[0]?.to ?? from)
      indent -= labelAlignment === 'right' ? label : label / 2
    }
    let limit = span.width - style.right - indent
    let segment = 0
    let lineStart = from
    let wordStart = from
    let used = 0
    let word = 0
    const endLine = (end: number) => {
      const line = { from: lineStart, to: end, indent, limit, isFirst: isFirst && lineStart === from, isLast: isLast && end === to }
      segment = this.#addLine(paragraph, segments, segment, line, column, span, joins)
      lineStart = end
      indent = style.left
      limit = span.width - style.right - indent
    }
    for (let index = from; index < to; index++) {
      const character = characters[index]
      if (character === TAB || character === OBJECT) {
        const isTab = character === TAB
        used += word
        word = 0
        let width = isTab ? this.#tabWidthAt(style, indent + used, index, to) : (widths[index] ?? 0)
        if (used + width > limit + TOLERANCE && index > lineStart) {
          endLine(index)
          used = 0
          if (isTab) width = this.#tabWidthAt(style, indent, index, to)
        }
        widths[index] = width
        used += width
        wordStart = index + 1
        continue
      }
      const width = widths[index] ?? 0
      word += width
      if (character === SPACE) {
        used += word
        word = 0
        wordStart = index + 1
        continue
      }
      if (used + word > limit + TOLERANCE && wordStart > lineStart) {
        endLine(wordStart)
        used = 0
      }
      if (word > limit + TOLERANCE && index > lineStart) {
        endLine(index)
        wordStart = index
        word = width
      }
    }
    endLine(to)
  }

  /** The width of a tab that starts at this distance from the left edge of the column. */
  #tabWidthAt({ tabs, left }: ParagraphStyle, position: number, index: number, to: number): number {
    const isAhead = (at: number) => at > position + TOLERANCE
    const stop = tabs.find(({ at }) => isAhead(at))
    // The left indent is a stop for the text of a hanging first line.
    if (isAhead(left) && (!stop || stop.at > left)) return left - position
    const { tabWidth } = this.#settings
    if (!stop) return (Math.floor((position + TOLERANCE) / tabWidth) + 1) * tabWidth - position
    const room = stop.at - position
    if (stop.kind === 'left') return room
    const width = this.#widthAfterTab(index + 1, to, stop.kind === 'decimal')
    return Math.max(0, room - (stop.kind === 'centre' ? width / 2 : width))
  }

  /** The width of the text up to the next tab or, on demand, up to its decimal separator. */
  #widthAfterTab(from: number, to: number, isDecimal: boolean): number {
    const { characters } = this.#glyphs
    let end = from
    while (end < to && characters[end] !== TAB && !(isDecimal && (characters[end] === 46 || characters[end] === 44))) end++
    return this.#glyphs.width(from, end)
  }

  /** Returns the segment that the next line starts in. */
  #addLine(
    { style, mark }: Paragraph,
    segments: readonly Segment[],
    first: number,
    { from, to, indent, limit, isFirst, isLast }: Line,
    column: Column,
    { left, width }: Span,
    joins: Joins,
  ): number {
    let above = 0
    let below = 0
    const extend = ({ ascent, descent, gap }: Font['line'], size: number, isFirst: boolean) => {
      above = isFirst ? ascent * size : Math.max(above, ascent * size)
      below = isFirst ? (descent + gap) * size : Math.max(below, (descent + gap) * size)
    }
    let last = first
    if (from === to) {
      extend(this.#mainFace(mark).font.line, mark.lineSize, true)
    } else {
      for (let index = first; index < segments.length; index++) {
        const segment = segments[index]
        if (!segment) break
        extend(segment.face.font.line, segment.style.lineSize, index === first)
        if (segment.picture) above = Math.max(above, segment.picture.height)
        last = index
        if (segment.to >= to) break
      }
    }
    const box = lineBox(style, above, below)
    const { borders } = style
    const top = isFirst && !joins.above ? borders.top : undefined
    const bottom = isLast ? (joins.below ? borders.between : borders.bottom) : undefined
    const baseline = box.baseline + sizeOf(top)
    const band = emptyBand(box.height + sizeOf(top) + sizeOf(bottom))
    if (style.shade !== NO_FILL || borders !== NO_BORDERS) {
      const start = left + style.left + Math.min(0, style.firstLine) - sizeOf(borders.left)
      const end = left + width - style.right + sizeOf(borders.right)
      this.#frame(band, style, { start, end, top, bottom }, isFirst && joins.above)
    }
    let x = left + indent
    if (style.alignment !== 'left') {
      const free = limit - this.#visibleWidth(from, to)
      x += style.alignment === 'right' ? free : free / 2
    }
    let at = from
    for (let index = first; index <= last && at < to; index++) {
      const segment = segments[index]
      if (!segment) break
      const next = Math.min(segment.to, to)
      x = this.#draw(segment, at, next, x, baseline, band, index === last)
      at = next
    }
    column.add(band, isLast)
    return segments[last]?.to === to ? last + 1 : last
  }

  /** Draws the shading and the borders behind a line. */
  #frame(band: Band, { shade, borders }: ParagraphStyle, { start, end, top, bottom }: Frame, isJoined: boolean): void {
    const { fills, height } = band
    if (shade !== NO_FILL) fills.push({ x: start, y: 0, width: end - start, height, colour: shade })
    const sides = [
      ...(borders.left?.width ? [{ x: start, y: 0, width: borders.left.width, height, colour: borders.left.colour }] : []),
      ...(borders.right?.width ? [{ x: end - borders.right.width, y: 0, width: borders.right.width, height, colour: borders.right.colour }] : []),
    ]
    if (top?.width) fills.push({ x: start, y: 0, width: end - start, height: top.width, colour: top.colour })
    if (isJoined) band.joined = [...fills, ...sides]
    fills.push(...sides)
    if (bottom?.width) {
      fills.push({ x: start, y: height - bottom.width, width: end - start, height: bottom.width, colour: bottom.colour })
    }
  }

  /** Returns where the next segment starts. The last one of a line needs no measure. */
  #draw(segment: Segment, from: number, to: number, x: number, baseline: number, band: Band, isLast: boolean): number {
    const { face, style, isTab, picture, link } = segment
    if (picture) {
      const { part, width, height } = picture
      if (this.#images.has(part)) band.images.push({ x, y: baseline - height, width, height, part })
      if (link !== undefined) band.links.push({ x, y: baseline - height, width, height, address: link })
      return x + width
    }
    if (!isTab) band.runs.push(new Run(this.#glyphs, face, style, from, to, x, baseline - style.rise))
    if (isLast && style.shade === NO_FILL && link === undefined) return x
    const width = this.#glyphs.width(from, to)
    const { ascent, descent, gap } = face.font.line
    const y = baseline - ascent * style.lineSize
    if (style.shade !== NO_FILL) {
      band.fills.push({ x, y, width, height: (ascent + descent + gap) * style.lineSize, colour: style.shade })
    }
    if (link !== undefined) addLink(band.links, { x, y, width, height: (ascent + descent) * style.lineSize, address: link })
    return x + width
  }

  /** Leaves the trailing spaces out. */
  #visibleWidth(from: number, to: number): number {
    const { characters } = this.#glyphs
    let end = to
    while (end > from && characters[end - 1] === SPACE) end--
    return this.#glyphs.width(from, end)
  }
}

/** The lines around one line of text. */
interface Frame {
  readonly start: number
  readonly end: number
  readonly top: ParagraphBorder | undefined
  readonly bottom: ParagraphBorder | undefined
}

/** What a border takes, with its distance from the text. */
const sizeOf = (border: ParagraphBorder | undefined) => (border ? border.width + border.space : 0)

/** Paragraphs with the same borders and the same indents share one box. */
function areJoined(above: Block | undefined, below: Block | undefined): boolean {
  if (above?.type !== 'paragraph' || below?.type !== 'paragraph') return false
  const [one, other] = [above.style, below.style]
  if (one.borders === NO_BORDERS) return false
  const [keys, others] = [Object.keys(one.borders), Object.keys(other.borders)]
  return (
    keys.length > 0 &&
    keys.length === others.length &&
    one.left === other.left &&
    one.right === other.right &&
    Math.min(0, one.firstLine) === Math.min(0, other.firstLine) &&
    (keys as (keyof typeof one.borders)[]).every((side) => {
      const [a, b] = [one.borders[side], other.borders[side]]
      return a?.width === b?.width && a?.space === b?.space && a?.colour === b?.colour
    })
  )
}

/** Runs of one link that touch are one link. */
function addLink(links: Link[], link: Link): void {
  const last = links.at(-1)
  const goesOn = last?.address === link.address && last.y === link.y && last.height === link.height
  if (goesOn && Math.abs(last.x + last.width - link.x) < TOLERANCE) last.width += link.width
  else links.push(link)
}

/** Applies the line spacing to a line of this natural size. */
function lineBox({ line, lineRule }: ParagraphStyle, above: number, below: number) {
  const natural = above + below
  if (lineRule === 'exact') return { height: line, baseline: line * ABOVE_BASELINE }
  if (lineRule === 'atLeast') {
    const height = Math.max(line, natural)
    return { height, baseline: above + height - natural }
  }
  const height = natural * line
  // A wider line grows below the text, and a tighter one loses space above it.
  return { height, baseline: above + Math.min(0, height - natural) }
}
