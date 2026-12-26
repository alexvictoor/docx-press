import {
  type Alignment,
  type ParagraphProperties,
  type RunProperties,
  readParagraphProperties,
  readRunProperties,
} from './properties.ts'
import type { Theme } from './theme.ts'
import { XmlReader } from './xml.ts'

interface Level {
  start: number
  format: string
  /** With `%1` for the number of the first level. */
  text: string
  alignment: Alignment
  suffix: 'tab' | 'space' | 'nothing'
  /** Whether the numbers of the other levels show as decimals. */
  isLegal: boolean
  /** The paragraph style that is numbered on this level. */
  style?: string | undefined
  run: RunProperties
  paragraph: ParagraphProperties
  unsupported: Set<string>
}

interface AbstractList {
  readonly levels: Map<number, Level>
  /** The last number of each level. */
  readonly counters: Map<number, number>
  /** The name under which other lists refer to this one, or the name it refers to. */
  link?: string | undefined
  reference?: string | undefined
}

interface List {
  readonly abstractId: string | undefined
  readonly starts: Map<number, number>
  readonly levels: Map<number, Level>
  isStarted: boolean
}

/** What stands before the text of a list item. */
export interface Label {
  readonly text: string
  readonly alignment: Alignment
  readonly suffix: Level['suffix']
  readonly run: RunProperties
  readonly paragraph: ParagraphProperties
  readonly unsupported: Iterable<string>
}

/** The lists of a document. It counts the items, so ask for the labels in the order of the text. */
export class Numbering {
  readonly #abstracts = new Map<string, AbstractList>()
  readonly #lists = new Map<number, List>()

  static read(xml: string, theme: Theme): Numbering {
    const reader = new XmlReader(xml)
    const numbering = new Numbering()
    reader.elements((name) => {
      if (name === 'abstractNum') {
        numbering.#abstracts.set(reader.attribute('w:abstractNumId') ?? '', readAbstractList(reader, theme))
      } else if (name === 'num') {
        const id = reader.number('w:numId')
        const list = readList(reader, theme)
        if (id !== undefined) numbering.#lists.set(id, list)
      }
    })
    return numbering
  }

  /** Counts one more item. The style tells the level of a heading that names none. */
  next(id: number, wanted: number | undefined, style: string | undefined): Label | undefined {
    const list = this.#lists.get(id)
    const abstract = this.#abstractOf(list)
    if (!list || !abstract) return undefined
    const levels = new Map([...abstract.levels, ...list.levels])
    const index = wanted ?? [...levels].find(([, level]) => style !== undefined && level.style === style)?.[0] ?? 0
    const level = levels.get(index)
    if (!level) return undefined
    const { counters } = abstract
    if (!list.isStarted) {
      for (const [at, start] of list.starts) counters.set(at, start - 1)
      list.isStarted = true
    }
    counters.set(index, (counters.get(index) ?? level.start - 1) + 1)
    for (const at of [...counters.keys()]) if (at > index) counters.delete(at)
    const unsupported = new Set(level.unsupported)
    const text = level.text.replace(/%([1-9])/g, (_, digit: string) => {
      const at = Number(digit) - 1
      const other = levels.get(at)
      const number = counters.get(at) ?? other?.start ?? 1
      const format = level.isLegal && at !== index ? 'decimal' : (other?.format ?? 'decimal')
      const formatted = formatNumber(number, format)
      if (formatted === undefined) unsupported.add(`numFmt ${format}`)
      return formatted ?? String(number)
    })
    const { alignment, suffix, run, paragraph } = level
    return { text: level.format === 'none' ? '' : text, alignment, suffix, run, paragraph, unsupported }
  }

  #abstractOf(list: List | undefined): AbstractList | undefined {
    const abstract = this.#abstracts.get(list?.abstractId ?? '')
    if (abstract?.reference === undefined) return abstract
    return [...this.#abstracts.values()].find(({ link }) => link === abstract.reference) ?? abstract
  }
}

function readAbstractList(reader: XmlReader, theme: Theme): AbstractList {
  const list: AbstractList = { levels: new Map(), counters: new Map() }
  reader.children('abstractNum', (name) => {
    if (name === 'lvl') list.levels.set(reader.number('w:ilvl') ?? 0, readLevel(reader, theme))
    else if (name === 'styleLink') list.link = reader.attribute('w:val')
    else if (name === 'numStyleLink') list.reference = reader.attribute('w:val')
  })
  return list
}

function readList(reader: XmlReader, theme: Theme): List {
  let abstractId: string | undefined
  let index = 0
  const starts = new Map<number, number>()
  const levels = new Map<number, Level>()
  reader.children('num', (name) => {
    if (name === 'abstractNumId') abstractId = reader.attribute('w:val')
    else if (name === 'lvlOverride') index = reader.number('w:ilvl') ?? 0
    else if (name === 'startOverride') starts.set(index, reader.number('w:val') ?? 1)
    else if (name === 'lvl') levels.set(index, readLevel(reader, theme))
  })
  return { abstractId, starts, levels, isStarted: false }
}

const ALIGNMENTS: Readonly<Record<string, Alignment>> = { center: 'centre', right: 'right', end: 'right' }

function readLevel(reader: XmlReader, theme: Theme): Level {
  const [level, unsupported] = reader.capture(() => {
    const level: Level = {
      start: 0,
      format: 'decimal',
      text: '',
      alignment: 'left',
      suffix: 'tab',
      isLegal: false,
      run: {},
      paragraph: {},
      unsupported: new Set(),
    }
    reader.children('lvl', (name) => {
      const value = reader.attribute('w:val') ?? ''
      if (name === 'start') level.start = reader.number('w:val') ?? 0
      else if (name === 'numFmt') level.format = value
      else if (name === 'lvlText') level.text = value
      else if (name === 'lvlJc') level.alignment = ALIGNMENTS[value] ?? 'left'
      else if (name === 'suff') level.suffix = value === 'space' || value === 'nothing' ? value : 'tab'
      else if (name === 'isLgl') level.isLegal = reader.isOn()
      else if (name === 'pStyle') level.style = value
      else if (name === 'rPr') level.run = readRunProperties(reader, theme)
      else if (name === 'pPr') level.paragraph = readParagraphProperties(reader, theme)
      else reader.skip()
    })
    return level
  })
  return { ...level, unsupported }
}

/** Nothing for a format that is not supported. */
export function formatNumber(number: number, format: string): string | undefined {
  switch (format) {
    case 'decimal':
    case 'bullet':
      return String(number)
    case 'decimalZero':
      return String(number).padStart(2, '0')
    case 'none':
      return ''
    case 'upperLetter':
      return letters(number)
    case 'lowerLetter':
      return letters(number).toLowerCase()
    case 'upperRoman':
      return roman(number)
    case 'lowerRoman':
      return roman(number).toLowerCase()
    default:
      return undefined
  }
}

/** After Z come AA, BB and so on. */
function letters(number: number): string {
  if (number < 1) return ''
  const letter = String.fromCharCode(65 + ((number - 1) % 26))
  // Word stops at 780, which is thirty letters.
  return letter.repeat(Math.min(30, Math.ceil(number / 26)))
}

const ROMAN = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
  [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
] as const

function roman(number: number): string {
  let rest = Math.min(number, 32767)
  let text = ''
  for (const [value, digits] of ROMAN) for (; rest >= value; rest -= value) text += digits
  return text
}
