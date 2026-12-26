import type { XmlReader } from './xml.ts'

/** Six hexadecimal digits, in capitals. */
export type Colour = string

export const BLACK: Colour = '000000'

/** The value of a fill that hides the one it would inherit. */
export const NO_FILL = ''

const HIGHLIGHTS: Readonly<Record<string, Colour>> = {
  black: '000000',
  blue: '0000FF',
  cyan: '00FFFF',
  darkBlue: '000080',
  darkCyan: '008080',
  darkGray: '808080',
  darkGreen: '008000',
  darkMagenta: '800080',
  darkRed: '800000',
  darkYellow: '808000',
  green: '00FF00',
  lightGray: 'C0C0C0',
  magenta: 'FF00FF',
  red: 'FF0000',
  white: 'FFFFFF',
  yellow: 'FFFF00',
}

/** Word stores the computed colour next to a theme colour, so the theme is not needed. */
export const colourOf = (value: string | undefined): Colour | undefined =>
  value && /^[\da-f]{6}$/i.test(value) ? value.toUpperCase() : undefined

export const readHighlight = (reader: XmlReader): Colour => HIGHLIGHTS[reader.attribute('w:val') ?? ''] ?? NO_FILL

/** Reads `w:shd`. A pattern of dots becomes the mix of its two colours. */
export function readShading(reader: XmlReader): Colour {
  const pattern = reader.attribute('w:val') ?? 'clear'
  const fill = colourOf(reader.attribute('w:fill'))
  const share = pattern === 'solid' ? 100 : Number(/^pct(\d+)$/.exec(pattern)?.[1] ?? 0)
  if (share === 0) return fill ?? NO_FILL
  return mix(colourOf(reader.attribute('w:color')) ?? BLACK, fill ?? 'FFFFFF', share / 100)
}

function mix(front: Colour, back: Colour, share: number): Colour {
  const channel = (colour: Colour, at: number) => Number.parseInt(colour.slice(at, at + 2), 16)
  return [0, 2, 4]
    .map((at) => Math.round(channel(front, at) * share + channel(back, at) * (1 - share)))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
}
