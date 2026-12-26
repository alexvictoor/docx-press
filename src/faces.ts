import type { Font } from './font.ts'
import type { TextStyle } from './styles.ts'

const ABSENT = 0xffff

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
export class Glyphs {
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

  /** A place in the text that no font draws. */
  push(character: number, width: number): void {
    this.reserve(1)
    this.codes[this.length] = 0
    this.characters[this.length] = character
    this.widths[this.length++] = width
  }

  width(from: number, to: number): number {
    const { widths } = this
    let width = 0
    for (let index = from; index < to; index++) width += widths[index] ?? 0
    return width
  }
}

function grown<T extends Uint16Array | Uint32Array | Float64Array>(from: T, to: T): T {
  to.set(from)
  return to
}

/** Text drawn from one point, in one face and one style. */
export class Run {
  readonly x: number
  /** From the top of the band, then from the top of the page once the band is placed. */
  baseline: number
  readonly face: Face
  readonly style: TextStyle
  readonly from: number
  readonly to: number
  readonly #glyphs: Glyphs

  constructor(glyphs: Glyphs, face: Face, style: TextStyle, from: number, to: number, x: number, baseline: number) {
    this.#glyphs = glyphs
    this.face = face
    this.style = style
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
}
