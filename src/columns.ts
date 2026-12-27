import type { Colour } from './colours.ts'
import type { PageSetup } from './document.ts'
import type { Run } from './faces.ts'
import type { ParagraphStyle } from './styles.ts'

/** A rectangle. Lengths are in points, from the top left corner of the page. */
export interface Box {
  readonly x: number
  y: number
  width: number
  height: number
}

export interface Fill extends Box {
  readonly colour: Colour
}

export interface PlacedImage extends Box {
  /** The part of the docx that holds the file. */
  readonly part: string
}

export interface Link extends Box {
  readonly address: string
}

/** What is drawn: the fills first, then the images, then the text. */
export interface Drawing {
  readonly runs: Run[]
  readonly fills: Fill[]
  readonly images: PlacedImage[]
  readonly links: Link[]
}

/** A strip as wide as its column that no page break may cut. Its own top is at 0 until it is placed. */
export interface Band extends Drawing {
  readonly height: number
  /** The fills that go on through the space above, from the band before. */
  joined?: readonly Fill[]
}

export const emptyBand = (height: number): Band => ({ height, runs: [], fills: [], images: [], links: [] })

/** Hides the noise of adding fractions, in points. */
const TOLERANCE = 0.001
const isSame = (a: number, b: number) => Math.abs(a - b) < TOLERANCE

const LOOK_BACK = 8
const isOver = (a: Box, b: Box) =>
  a.x < b.x + b.width - TOLERANCE && b.x < a.x + a.width - TOLERANCE && a.y < b.y + b.height - TOLERANCE && b.y < a.y + a.height - TOLERANCE

/** Extends one of the last fills when the new one goes on from it. Viewers show a pale line between two that only touch. */
export function addFill(fills: Fill[], fill: Fill): void {
  // The lines on both sides of a box take turns. A fill never moves behind one that it covers.
  for (let index = fills.length - 1; index >= Math.max(0, fills.length - LOOK_BACK); index--) {
    const last = fills[index]
    if (!last) break
    if (last.colour === fill.colour) {
      if (isSame(last.x, fill.x) && isSame(last.width, fill.width) && isSame(last.y + last.height, fill.y)) {
        last.height += fill.height
        return
      }
      if (isSame(last.y, fill.y) && isSame(last.height, fill.height) && isSame(last.x + last.width, fill.x)) {
        last.width += fill.width
        return
      }
    } else if (isOver(last, fill)) break
  }
  fills.push(fill)
}

/** Moves the content of a band down, into another drawing. */
export function place(band: Drawing, top: number, onto: Drawing): void {
  for (const run of band.runs) {
    run.baseline += top
    onto.runs.push(run)
  }
  for (const fill of band.fills) {
    fill.y += top
    addFill(onto.fills, fill)
  }
  for (const image of band.images) {
    image.y += top
    onto.images.push(image)
  }
  for (const link of band.links) {
    link.y += top
    onto.links.push(link)
  }
}

/** Fills the space above a band with what goes on through it. */
export function closeGap({ joined = [] }: Band, gap: number): void {
  for (const fill of joined) {
    fill.y -= gap
    fill.height += gap
  }
}

/** The space of a paragraph with automatic spacing, as browsers do for `<p>`. */
const AUTOMATIC_SPACE = 14

/** A place where bands are stacked: the pages, or a cell of a table. */
export abstract class Column {
  readonly #addsSpacing: boolean
  /** The paragraph above, when nothing else stands between. */
  #above: ParagraphStyle | undefined
  #isFirst = true
  /** The space that the next band leaves above it. */
  protected gap = 0

  constructor(addsSpacing: boolean) {
    this.#addsSpacing = addsSpacing
  }

  startParagraph(style: ParagraphStyle): void {
    const above = this.#above
    const after = above ? spaceAfter(above) : 0
    const before = style.automaticBefore ? (this.#isFirst ? 0 : AUTOMATIC_SPACE) : style.before
    const isSameStyle = above !== undefined && above.id === style.id
    const space = this.#addsSpacing ? after + before : Math.max(after, before)
    const dropped = isSameStyle ? (above.contextual ? after : 0) + (style.contextual ? before : 0) : 0
    this.gap = Math.max(0, space - dropped)
    this.#isFirst = false
  }

  endParagraph(style: ParagraphStyle): void {
    this.#above = style
  }

  /** Closes the last paragraph, for what is not a paragraph. */
  startOther(): void {
    this.gap = this.#above ? spaceAfter(this.#above) : 0
    this.#above = undefined
    this.#isFirst = false
  }

  /** Starts a page where the text asks for one. A paragraph that has no text yet keeps its space for the new page. */
  breakPage(paragraph: ParagraphStyle, hasText: boolean): void {
    this.gap = hasText ? 0 : paragraph.before
  }

  /** Takes a line, and whether it is the last of its paragraph, or another strip. */
  abstract add(band: Band, isLastLine?: boolean): void

  /** The height that is left for the next band. */
  abstract get room(): number

  /** Whether nothing stands above, up to the top of the page. */
  abstract get isEmpty(): boolean

  /** Opens a page because the last one is full. Word drops the space above the text there. */
  abstract continueOnNextPage(): void
}

const spaceAfter = ({ automaticAfter, after }: ParagraphStyle) => (automaticAfter ? AUTOMATIC_SPACE : after)

/** A band, from the top of its stack. */
export interface Piece {
  readonly top: number
  readonly band: Band
}

/** Bands without a page: the content of a cell, a header or a footer. */
export class Stack extends Column {
  readonly pieces: Piece[] = []
  #height = 0

  get room(): number {
    return Infinity
  }

  get isEmpty(): boolean {
    return false
  }

  add(band: Band): void {
    const top = this.#height + this.gap
    closeGap(band, this.gap)
    this.gap = 0
    this.pieces.push({ top, band })
    this.#height = top + band.height
  }

  continueOnNextPage(): void {}

  /** Returns its height. */
  finish(): number {
    this.startOther()
    return this.#height + this.gap
  }
}

export interface Page extends Drawing {
  readonly width: number
  readonly height: number
}

/** Where the text of a page starts and ends, from the top of the page. */
export interface Edges {
  readonly top: number
  readonly bottom: number
}

/** Stacks bands down the pages, and opens a page when the current one is full. */
export class Pages extends Column {
  readonly #pages: Page[] = []
  readonly #setup: PageSetup
  readonly #edgesOf: (index: number) => Edges
  #bottom = 0
  #page: Page
  #top = 0
  #isEmpty = true
  /** The last bands, which no page break may separate, and whether they stand at the top of the page. */
  #held: { readonly band: Band; top: number; gap: number }[] = []
  #isHeldOnTop = false
  /** The paragraph that is added, and how many bands came since it started. */
  #paragraph: ParagraphStyle | undefined
  #count = 0
  /** Whether what stands above must stay with the first band. */
  #isKeptAbove = false

  constructor(setup: PageSetup, addsSpacing: boolean, edgesOf: (index: number) => Edges) {
    super(addsSpacing)
    this.#edgesOf = edgesOf
    this.#setup = setup
    this.#page = this.#open()
  }

  get room(): number {
    return this.#bottom - this.#top - this.gap
  }

  get isEmpty(): boolean {
    return this.#isEmpty
  }

  /** A band taller than a page gets its own page. */
  add(band: Band, isLastLine = false): void {
    const isTied = this.#isTied(isLastLine)
    while (band.height > this.room && !this.#isEmpty) this.#turnPage(isTied)
    if (!isTied) this.#release()
    if (this.#held.length === 0) this.#isHeldOnTop = this.#isEmpty
    this.#top += this.gap
    this.#held.push({ band, top: this.#top, gap: this.gap })
    this.gap = 0
    this.#top += band.height
    if (band.height > 0) this.#isEmpty = false
    this.#count++
  }

  override startParagraph(style: ParagraphStyle): void {
    super.startParagraph(style)
    this.#start(style)
  }

  override startOther(): void {
    super.startOther()
    this.#start(undefined)
  }

  override breakPage(paragraph: ParagraphStyle, hasText: boolean): void {
    super.breakPage(paragraph, hasText)
    this.#release()
    this.#open()
  }

  continueOnNextPage(): void {
    this.#turnPage(this.#isTied(false))
  }

  #start(paragraph: ParagraphStyle | undefined): void {
    this.#isKeptAbove = this.#paragraph?.keepsNext ?? false
    this.#paragraph = paragraph
    this.#count = 0
  }

  /** Whether the next band must stand on the page of the one above. */
  #isTied(isLastLine: boolean): boolean {
    if (this.#count === 0) return this.#isKeptAbove
    if (!this.#paragraph) return false
    const { keepsNext, allowsLoneLines } = this.#paragraph
    return keepsNext || (!allowsLoneLines && (this.#count === 1 || isLastLine))
  }

  /** What is tied to the next band moves too, unless it already starts the page. */
  #turnPage(isTied: boolean): void {
    const [first] = this.#held
    if (!isTied || !first || this.#isHeldOnTop) {
      this.#release()
      this.#open()
      this.gap = 0
      return
    }
    const height = this.#top - first.top
    this.#open()
    const shift = this.#top - first.top
    for (const held of this.#held) held.top += shift
    first.gap = 0
    this.#top += height
    this.#isEmpty = false
    this.#isHeldOnTop = true
  }

  /** The pages, once nothing more follows. */
  finish(): Page[] {
    this.#release()
    return this.#pages
  }

  #release(): void {
    for (const { band, top, gap } of this.#held) {
      closeGap(band, gap)
      place(band, top, this.#page)
    }
    this.#held.length = 0
  }

  #open(): Page {
    this.#page = { width: this.#setup.width, height: this.#setup.height, runs: [], fills: [], images: [], links: [] }
    this.#pages.push(this.#page)
    const { top, bottom } = this.#edgesOf(this.#pages.length - 1)
    this.#top = top
    this.#bottom = bottom
    this.#isEmpty = true
    return this.#page
  }
}
