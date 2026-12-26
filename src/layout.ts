import type { DocxDocument, PageSetup, Paragraph } from './document.ts'
import { noFont } from './errors.ts'
import type { Font } from './font.ts'
import { type FontSet, describeRequest } from './fonts.ts'
import type { TextStyle } from './styles.ts'

/** Lengths are in points, from the top left corner of the page. */
export interface Layout {
  readonly pages: readonly Page[]
  readonly faces: readonly Face[]
  readonly warnings: readonly string[]
}

export interface Page {
  readonly width: number
  readonly height: number
  readonly runs: Run[]
}

const ABSENT = 0xffff
const SPACE = 32

/** A font as one document uses it. Characters get short codes, in the order of their first use. */
export class Face {
  readonly font: Font
  /** By code. Code 0 is the mark of a missing glyph. A CFF font sets its own codes. */
  readonly glyphs: number[] = [0]
  readonly characters: number[] = [0]
  /** By code, in fractions of an em. */
  readonly advances: number[]
  readonly #codes = new Uint16Array(0x10000)
  readonly #astral = new Map<number, number>()

  constructor(font: Font) {
    this.font = font
    this.advances = [font.advanceOf(0) / font.unitsPerEm]
  }

  /** Returns 0 when the font does not have the character. */
  codeOf(character: number): number {
    const known = character < 0x10000 ? this.#codes[character] : this.#astral.get(character)
    if (known) return known === ABSENT ? 0 : known
    const glyph = this.font.glyphOf(character)
    const code = glyph === 0 ? ABSENT : this.font.isCff ? this.font.cidOf(glyph) : this.glyphs.length
    if (character < 0x10000) this.#codes[character] = code
    else this.#astral.set(character, code)
    if (code === ABSENT) return 0
    this.glyphs[code] = glyph
    this.characters[code] ??= character
    this.advances[code] = this.font.advanceOf(glyph) / this.font.unitsPerEm
    return code
  }
}

/** The glyphs of a document, in columns: there are too many for one object each. */
class Glyphs {
  codes = new Uint16Array(4096)
  characters = new Uint32Array(4096)
  /** In points. */
  widths = new Float64Array(4096)
  length = 0

  reserve(count: number): void {
    const needed = this.length + count
    if (needed <= this.codes.length) return
    const size = Math.max(needed, this.codes.length * 2)
    this.codes = grown(this.codes, new Uint16Array(size))
    this.characters = grown(this.characters, new Uint32Array(size))
    this.widths = grown(this.widths, new Float64Array(size))
  }
}

function grown<T extends Uint16Array | Uint32Array | Float64Array>(from: T, to: T): T {
  to.set(from)
  return to
}

/** Text drawn from one point, in one face and one size. */
export class Run {
  readonly x: number
  readonly baseline: number
  readonly face: Face
  readonly size: number
  readonly from: number
  readonly to: number
  readonly #glyphs: Glyphs

  constructor(glyphs: Glyphs, segment: Segment, from: number, to: number, x: number, baseline: number) {
    this.#glyphs = glyphs
    this.face = segment.face
    this.size = segment.size
    this.from = from
    this.to = to
    this.x = x
    this.baseline = baseline
  }

  get codes(): Uint16Array {
    return this.#glyphs.codes
  }

  text(): string {
    return Array.from(this.#glyphs.characters.subarray(this.from, this.to), (c) => String.fromCodePoint(c)).join('')
  }

  width(): number {
    return this.#glyphs.widths.subarray(this.from, this.to).reduce((sum, width) => sum + width, 0)
  }
}

/** Glyphs that follow each other in one face and one style. */
interface Segment {
  readonly face: Face
  readonly size: number
  readonly to: number
}

export function layOut(document: DocxDocument, fonts: FontSet): Layout {
  if (fonts.isEmpty && document.paragraphs.length > 0) throw noFont()
  const flow = new Flow(document.page, fonts)
  for (const paragraph of document.paragraphs) flow.add(paragraph)
  const replaced = document.fontsInUse().flatMap(({ family, bold, italic }) => {
    // A document that names no family gets the default font, which is not a replacement.
    if (family === undefined) return []
    const request = { family, bold, italic }
    const used = fonts.replacement(request)
    return used === undefined ? [] : [`font replaced: ${describeRequest(request)} by ${used}`]
  })
  const missing = [...flow.missing].sort((a, b) => a - b).map((c) => String.fromCodePoint(c))
  return {
    pages: flow.pages,
    faces: flow.faces,
    warnings: [
      ...document.warnings,
      ...replaced,
      ...(missing.length > 0 ? [`characters missing from the font: ${missing.join('')}`] : []),
    ],
  }
}

/** Stacks lines down the pages, and opens a page when the current one is full. */
class Flow {
  readonly pages: Page[] = []
  readonly missing = new Set<number>()
  readonly #setup: PageSetup
  readonly #fonts: FontSet
  readonly #faces = new Map<Font, Face>()
  readonly #glyphs = new Glyphs()
  readonly #width: number
  #page: Page
  #top: number

  constructor(setup: PageSetup, fonts: FontSet) {
    this.#setup = setup
    this.#fonts = fonts
    this.#width = setup.width - setup.left - setup.right
    this.#top = setup.top
    this.#page = this.#breakPage()
  }

  get faces(): Face[] {
    return [...this.#faces.values()]
  }

  add(paragraph: Paragraph): void {
    let segments: Segment[] = []
    let from = this.#glyphs.length
    const flush = () => {
      this.#drawLines(paragraph, segments, from)
      segments = []
      from = this.#glyphs.length
    }
    for (const inline of paragraph.inlines) {
      if (inline.type === 'text') {
        this.#pushText(inline.text, inline.style, segments)
      } else {
        flush()
        if (inline.type === 'pageBreak') this.#breakPage()
      }
    }
    flush()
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

  #pushText(text: string, style: TextStyle, segments: Segment[]): void {
    if (text === '') return
    const { size } = style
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
        if (at > start) segments.push({ face: current, size, to: at })
        current = face
        advances = face.advances
      }
      codes[at] = code
      characters[at] = character
      widths[at] = (advances[code] ?? 0) * size
      at++
    }
    segments.push({ face: current, size, to: at })
    glyphs.length = at
  }

  /** Fills each line with as many words as fit, and lets trailing spaces overflow. A paragraph without a
   * glyph is one empty line. */
  #drawLines(paragraph: Paragraph, segments: readonly Segment[], from: number): void {
    const { widths, characters, length: to } = this.#glyphs
    const limit = this.#width
    let segment = 0
    let lineStart = from
    let wordStart = from
    let used = 0
    let word = 0
    for (let index = from; index < to; index++) {
      const width = widths[index] ?? 0
      word += width
      if (characters[index] === SPACE) {
        used += word
        word = 0
        wordStart = index + 1
        continue
      }
      if (used + word > limit && wordStart > lineStart) {
        segment = this.#drawLine(paragraph, segments, segment, lineStart, wordStart)
        lineStart = wordStart
        used = 0
      }
      if (word > limit && index > lineStart) {
        segment = this.#drawLine(paragraph, segments, segment, lineStart, index)
        lineStart = index
        wordStart = index
        word = width
      }
    }
    this.#drawLine(paragraph, segments, segment, lineStart, to)
  }

  /** Returns the segment that the next line starts in. */
  #drawLine(paragraph: Paragraph, segments: readonly Segment[], first: number, from: number, to: number): number {
    let above = 0
    let below = 0
    const extend = ({ ascent, descent, gap }: Font['line'], size: number, isFirst: boolean) => {
      above = isFirst ? ascent * size : Math.max(above, ascent * size)
      below = isFirst ? (descent + gap) * size : Math.max(below, (descent + gap) * size)
    }
    let last = first
    if (from === to) {
      extend(this.#mainFace(paragraph.mark).font.line, paragraph.mark.size, true)
    } else {
      for (let index = first; index < segments.length; index++) {
        const segment = segments[index]
        if (!segment) break
        extend(segment.face.font.line, segment.size, index === first)
        last = index
        if (segment.to >= to) break
      }
    }
    const baseline = this.#reserve(above + below) + above
    let x = this.#setup.left
    if (paragraph.alignment !== 'left') {
      const free = this.#width - this.#visibleWidth(from, to)
      x += paragraph.alignment === 'right' ? free : free / 2
    }
    let start = from
    for (let index = first; index <= last && start < to; index++) {
      const segment = segments[index]
      if (!segment) break
      const end = Math.min(segment.to, to)
      const run = new Run(this.#glyphs, segment, start, end, x, baseline)
      this.#page.runs.push(run)
      if (index < last) x += run.width()
      start = end
    }
    return segments[last]?.to === to ? last + 1 : last
  }

  /** Leaves the trailing spaces out. */
  #visibleWidth(from: number, to: number): number {
    const { widths, characters } = this.#glyphs
    let end = to
    while (end > from && characters[end - 1] === SPACE) end--
    let width = 0
    for (let index = from; index < end; index++) width += widths[index] ?? 0
    return width
  }

  /** Returns the top of a free band of this height. A band taller than a page gets its own page. */
  #reserve(height: number): number {
    const bottom = this.#setup.height - this.#setup.bottom
    if (this.#top + height > bottom && this.#top > this.#setup.top) this.#breakPage()
    const top = this.#top
    this.#top += height
    return top
  }

  #breakPage(): Page {
    this.#page = { width: this.#setup.width, height: this.#setup.height, runs: [] }
    this.pages.push(this.#page)
    this.#top = this.#setup.top
    return this.#page
  }
}
