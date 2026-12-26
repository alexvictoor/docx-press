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

/** What is drawn: the fills first, then the images, then the text. */
export interface Drawing {
  readonly runs: Run[]
  readonly fills: Fill[]
  readonly images: PlacedImage[]
}

/** A strip as wide as its column that no page break may cut. Its own top is at 0 until it is placed. */
export interface Band extends Drawing {
  readonly height: number
}

export const emptyBand = (height: number): Band => ({ height, runs: [], fills: [], images: [] })

/** Hides the noise of adding fractions, in points. */
const TOLERANCE = 0.001
const isSame = (a: number, b: number) => Math.abs(a - b) < TOLERANCE

/** Extends the last fill when the new one goes on from it. Viewers show a pale line between two that only touch. */
export function addFill(fills: Fill[], fill: Fill): void {
  const last = fills.at(-1)
  if (last?.colour === fill.colour) {
    if (isSame(last.x, fill.x) && isSame(last.width, fill.width) && isSame(last.y + last.height, fill.y)) {
      last.height += fill.height
      return
    }
    if (isSame(last.y, fill.y) && isSame(last.height, fill.height) && isSame(last.x + last.width, fill.x)) {
      last.width += fill.width
      return
    }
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

  abstract add(band: Band): void

  /** The height that is left for the next band. */
  abstract get room(): number

  /** Whether nothing stands above, up to the top of the page. */
  abstract get isEmpty(): boolean

  /** Opens a page because the last one is full. Word drops the space above the text there. */
  abstract continueOnNextPage(): void
}

const spaceAfter = ({ automaticAfter, after }: ParagraphStyle) => (automaticAfter ? AUTOMATIC_SPACE : after)

export interface Page extends Drawing {
  readonly width: number
  readonly height: number
}

/** Stacks bands down the pages, and opens a page when the current one is full. */
export class Pages extends Column {
  readonly pages: Page[] = []
  readonly #setup: PageSetup
  #page: Page
  #top = 0
  #isEmpty = true

  constructor(setup: PageSetup, addsSpacing: boolean) {
    super(addsSpacing)
    this.#setup = setup
    this.#page = this.#open()
  }

  get room(): number {
    return this.#setup.height - this.#setup.bottom - this.#top - this.gap
  }

  get isEmpty(): boolean {
    return this.#isEmpty
  }

  /** A band taller than a page gets its own page. */
  add(band: Band): void {
    if (band.height > this.room && !this.#isEmpty) this.continueOnNextPage()
    this.#top += this.gap
    this.gap = 0
    place(band, this.#top, this.#page)
    this.#top += band.height
    if (band.height > 0) this.#isEmpty = false
  }

  override breakPage(paragraph: ParagraphStyle, hasText: boolean): void {
    super.breakPage(paragraph, hasText)
    this.#open()
  }

  continueOnNextPage(): void {
    this.#open()
    this.gap = 0
  }

  #open(): Page {
    this.#page = { width: this.#setup.width, height: this.#setup.height, runs: [], fills: [], images: [] }
    this.pages.push(this.#page)
    this.#top = this.#setup.top
    this.#isEmpty = true
    return this.#page
  }
}
