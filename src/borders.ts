import { BLACK, type Colour, colourOf } from './colours.ts'
import type { XmlReader } from './xml.ts'

/** A line. One of no width hides the border it would inherit. */
export interface Border {
  readonly width: number
  readonly colour: Colour
}

export function readBorder(reader: XmlReader): Border {
  const style = reader.attribute('w:val') ?? 'single'
  const isHidden = style === 'nil' || style === 'none'
  if (!isHidden && style !== 'single' && style !== 'thick') reader.warnAll([`border ${style}`])
  // In eighths of a point.
  const width = isHidden ? 0 : (reader.number('w:sz') ?? 4) / 8
  return { width, colour: colourOf(reader.attribute('w:color')) ?? BLACK }
}

/** A border at a distance from the text, in points. */
export interface ParagraphBorder extends Border {
  readonly space: number
}

export type ParagraphBorders = { readonly [side in 'top' | 'left' | 'bottom' | 'right' | 'between']?: ParagraphBorder }

export const NO_BORDERS: ParagraphBorders = {}

const SIDES: Readonly<Record<string, keyof ParagraphBorders>> = {
  top: 'top',
  left: 'left',
  start: 'left',
  bottom: 'bottom',
  right: 'right',
  end: 'right',
  between: 'between',
}

export function readParagraphBorders(reader: XmlReader): ParagraphBorders {
  const borders: { -readonly [side in keyof ParagraphBorders]: ParagraphBorders[side] } = {}
  reader.children('pBdr', (name) => {
    const side = SIDES[name]
    if (!side) return reader.skip()
    const border = readBorder(reader)
    borders[side] = { ...border, space: border.width > 0 ? (reader.number('w:space') ?? 0) : 0 }
  })
  return borders
}
