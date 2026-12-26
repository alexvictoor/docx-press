import type { Font } from './font.ts'

export interface FontRequest {
  readonly family: string
  readonly bold: boolean
  readonly italic: boolean
}

type Style = Omit<FontRequest, 'family'>

/** The family of text that names none. */
export const UNNAMED = 'Times New Roman'

/** Free families with the character widths of a proprietary one, so that lines still break at the same place. */
const SAME_WIDTHS: ReadonlyMap<string, readonly string[]> = new Map([
  ['arial', ['Liberation Sans', 'Arimo']],
  ['helvetica', ['Liberation Sans', 'Arimo']],
  ['arial narrow', ['Liberation Sans Narrow']],
  ['calibri', ['Carlito']],
  ['cambria', ['Caladea']],
  ['courier new', ['Liberation Mono', 'Cousine']],
  ['georgia', ['Gelasio']],
  ['times new roman', ['Liberation Serif', 'Tinos']],
  ['times', ['Liberation Serif', 'Tinos']],
])

export const substitutesOf = (family: string): readonly string[] => SAME_WIDTHS.get(family.toLowerCase()) ?? []

export const describeRequest = ({ family, bold, italic }: FontRequest) =>
  family + (bold ? ' Bold' : '') + (italic ? ' Italic' : '')

interface Supplied {
  readonly font: Font
  /** The family it was given for, whatever name the file gives itself. */
  readonly family: string | undefined
}

/** The fonts supplied for one document. */
export class FontSet {
  readonly #supplied: Supplied[] = []

  get isEmpty(): boolean {
    return this.#supplied.length === 0
  }

  add(font: Font, family?: string): void {
    this.#supplied.push({ font, family })
  }

  /** The closest font of this family, else of a substitute, else of any family. The first supplied wins a tie. */
  select(family: string | undefined, style: Style): Font | undefined {
    return this.#select(family ?? UNNAMED, style)?.font
  }

  /** The name of the font that `select` returns, when it is not the one requested. */
  replacement(request: FontRequest): string | undefined {
    const used = this.#select(request.family, request)
    const isExact = !used || (isOf(used, request.family) && distance(used.font, request) === 0)
    return isExact ? undefined : used.font.name
  }

  /** The files that hold the same face, this one included. A web font often has one file per script. */
  filesOf(font: Font): Font[] {
    const used = this.#supplied.find((supplied) => supplied.font === font)
    if (!used) return []
    const family = used.family ?? font.family
    return this.#supplied
      .filter((other) => isOf(other, family) && distance(other.font, font) === 0)
      .map((other) => other.font)
  }

  #select(family: string, style: Style): Supplied | undefined {
    for (const name of [family, ...substitutesOf(family)]) {
      const found = closest(this.#supplied.filter((supplied) => isOf(supplied, name)), style)
      if (found) return found
    }
    return closest(this.#supplied, style)
  }
}

const closest = (supplied: readonly Supplied[], style: Style): Supplied | undefined =>
  supplied.reduce<Supplied | undefined>(
    (best, one) => (best && distance(best.font, style) <= distance(one.font, style) ? best : one),
    undefined,
  )

const distance = (a: Style, b: Style) => Number(a.bold !== b.bold) + Number(a.italic !== b.italic)

const isOf = ({ font, family }: Supplied, name: string) =>
  isSameName(font.family, name) || (family !== undefined && isSameName(family, name))

export const isSameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
