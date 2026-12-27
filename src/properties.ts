import { type ParagraphBorders, readParagraphBorders } from './borders.ts'
import { BLACK, type Colour, colourOf, readHighlight, readShading } from './colours.ts'
import { type Theme, themeFamily } from './theme.ts'
import type { XmlReader } from './xml.ts'

export type Alignment = 'left' | 'centre' | 'right'

/** The run properties that one place sets. An absent one is inherited. */
export interface RunProperties {
  style?: string | undefined
  family?: string | undefined
  size?: number | undefined
  bold?: boolean | undefined
  italic?: boolean | undefined
  colour?: Colour | undefined
  highlight?: Colour | undefined
  shade?: Colour | undefined
  /** Added after each character, in points. */
  spacing?: number | undefined
  position?: Position | undefined
}

/** Above the line of text, below it or on it. */
export type Position = 'above' | 'below' | 'on'

export type LineRule = 'auto' | 'exact' | 'atLeast'

export interface TabStop {
  /** From the left edge of the column, in points. */
  readonly at: number
  readonly kind: 'left' | 'centre' | 'right' | 'decimal' | 'clear'
}

/** The paragraph properties that one place sets. Lengths are in points. */
export interface ParagraphProperties {
  style?: string | undefined
  alignment?: Alignment | undefined
  left?: number | undefined
  right?: number | undefined
  /** Added to the left indent on the first line. A hanging indent is negative. */
  firstLine?: number | undefined
  before?: number | undefined
  after?: number | undefined
  automaticBefore?: boolean | undefined
  automaticAfter?: boolean | undefined
  /** In 240ths of a line for the rule `auto`, else in twentieths of a point. */
  line?: number | undefined
  lineRule?: LineRule | undefined
  /** Whether paragraphs of the same style touch each other. */
  contextual?: boolean | undefined
  shade?: Colour | undefined
  borders?: ParagraphBorders | undefined
  /** Whether it stays on the page of what follows. */
  keepsNext?: boolean | undefined
  /** Whether its first or its last line may stand alone on a page. */
  allowsLoneLines?: boolean | undefined
  tabs?: readonly TabStop[] | undefined
  /** The numbering and the level of a list item. */
  list?: number | undefined
  level?: number | undefined
  /** Those of the paragraph mark, which gives an empty line its height. */
  mark?: RunProperties | undefined
}

/** Completes the properties with those of a place further away. */
export function inherit<T extends RunProperties | ParagraphProperties>(properties: T, from: T | undefined): T {
  for (const key in from) {
    if (key === 'tabs') {
      // The stops of every place count, and the nearest place has the last word.
      const [near, far] = [properties as ParagraphProperties, from as ParagraphProperties]
      near.tabs = [...(far.tabs ?? []), ...(near.tabs ?? [])]
    } else {
      properties[key] ??= from[key]
    }
  }
  return properties
}

const POSITIONS: Readonly<Record<string, Position>> = { superscript: 'above', subscript: 'below', baseline: 'on' }

export function readRunProperties(reader: XmlReader, theme: Theme): RunProperties {
  const properties: RunProperties = {}
  reader.children('rPr', (name) => {
    if (name === 'rStyle') properties.style = reader.attribute('w:val')
    else if (name === 'rFonts') properties.family = readFamily(reader, theme)
    else if (name === 'sz') properties.size = halved(reader.number('w:val'))
    else if (name === 'b') properties.bold = reader.isOn()
    else if (name === 'i') properties.italic = reader.isOn()
    else if (name === 'color') properties.colour = colourOf(reader.attribute('w:val')) ?? BLACK
    else if (name === 'highlight') properties.highlight = readHighlight(reader)
    else if (name === 'shd') properties.shade = readShading(reader)
    else if (name === 'spacing') properties.spacing = twips(reader, 'w:val')
    else if (name === 'vertAlign') properties.position = POSITIONS[reader.attribute('w:val') ?? '']
    else reader.skip()
  })
  return properties
}

export function readParagraphProperties(reader: XmlReader, theme: Theme): ParagraphProperties {
  const properties: ParagraphProperties = {}
  reader.children('pPr', (name) => {
    if (name === 'pStyle') properties.style = reader.attribute('w:val')
    else if (name === 'jc') properties.alignment = readAlignment(reader)
    else if (name === 'spacing') readSpacing(reader, properties)
    else if (name === 'ind') readIndents(reader, properties)
    else if (name === 'contextualSpacing') properties.contextual = reader.isOn()
    else if (name === 'shd') properties.shade = readShading(reader)
    else if (name === 'pBdr') properties.borders = readParagraphBorders(reader)
    else if (name === 'keepNext') properties.keepsNext = reader.isOn()
    else if (name === 'widowControl') properties.allowsLoneLines = !reader.isOn()
    else if (name === 'tab') properties.tabs = [...(properties.tabs ?? []), ...readTabStop(reader)]
    else if (name === 'numId') properties.list = reader.number('w:val')
    else if (name === 'ilvl') properties.level = reader.number('w:val')
    else if (name === 'rPr') [properties.mark] = reader.capture(() => readRunProperties(reader, theme))
    else if (name !== 'tabs' && name !== 'numPr') reader.skip()
  })
  return properties
}

function readSpacing(reader: XmlReader, properties: ParagraphProperties): void {
  properties.before = twips(reader, 'w:before')
  properties.after = twips(reader, 'w:after')
  properties.automaticBefore = isSet(reader, 'w:beforeAutospacing')
  properties.automaticAfter = isSet(reader, 'w:afterAutospacing')
  properties.line = reader.number('w:line')
  const rule = reader.attribute('w:lineRule')
  if (rule === 'exact' || rule === 'atLeast') properties.lineRule = rule
  else if (rule !== undefined || properties.line !== undefined) properties.lineRule = 'auto'
}

function readIndents(reader: XmlReader, properties: ParagraphProperties): void {
  properties.left = twips(reader, 'w:left') ?? twips(reader, 'w:start')
  properties.right = twips(reader, 'w:right') ?? twips(reader, 'w:end')
  const hanging = twips(reader, 'w:hanging')
  properties.firstLine = hanging === undefined ? twips(reader, 'w:firstLine') : -hanging
}

const TAB_KINDS: Readonly<Record<string, TabStop['kind']>> = {
  left: 'left',
  start: 'left',
  // A stop of old lists.
  num: 'left',
  center: 'centre',
  right: 'right',
  end: 'right',
  decimal: 'decimal',
  clear: 'clear',
}

function readTabStop(reader: XmlReader): TabStop[] {
  const at = twips(reader, 'w:pos')
  const kind = TAB_KINDS[reader.attribute('w:val') ?? '']
  if (at === undefined || kind === undefined) {
    reader.warn()
    return []
  }
  const leader = reader.attribute('w:leader') ?? 'none'
  if (leader !== 'none') reader.warnAll(['leader'])
  return [{ at, kind }]
}

/** The family for Latin text. A theme font wins over a named one. */
function readFamily(reader: XmlReader, theme: Theme): string | undefined {
  return (
    themeFamily(theme, reader.attribute('w:asciiTheme')) ??
    reader.attribute('w:ascii') ??
    themeFamily(theme, reader.attribute('w:hAnsiTheme')) ??
    reader.attribute('w:hAnsi')
  )
}

function readAlignment(reader: XmlReader): Alignment {
  switch (reader.attribute('w:val')) {
    case 'center':
      return 'centre'
    case 'right':
    case 'end':
      return 'right'
    case 'left':
    case 'start':
    case undefined:
      return 'left'
    default:
      reader.warn()
      return 'left'
  }
}

const halved = (value: number | undefined) => (value === undefined ? undefined : value / 2)

/** A twip is a twentieth of a point. */
export function twips(reader: XmlReader, name: string): number | undefined {
  const value = reader.number(name)
  return value === undefined ? undefined : value / 20
}

export function isSet(reader: XmlReader, name: string): boolean | undefined {
  const value = reader.attribute(name)
  return value === undefined ? undefined : ['1', 'true', 'on'].includes(value)
}
