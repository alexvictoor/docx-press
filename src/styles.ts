import { NO_BORDERS, type ParagraphBorders } from './borders.ts'
import { BLACK, type Colour, NO_FILL } from './colours.ts'
import {
  type Alignment,
  type LineRule,
  type ParagraphProperties,
  type RunProperties,
  type TabStop,
  inherit,
  readParagraphProperties,
  readRunProperties,
} from './properties.ts'
import { readCellProperties, readTableProperties } from './table-properties.ts'
import { type Region, type TableStyle, complete, emptyRegion, emptyTableStyle, inheritTableStyle, isRegion } from './table-styles.ts'
import type { Theme } from './theme.ts'
import { XmlReader } from './xml.ts'

export interface TextStyle {
  readonly family: string | undefined
  /** Of the characters as they are drawn. */
  readonly size: number
  /** The size that gives the line its height. */
  readonly lineSize: number
  /** How far the text stands above the line, in points. */
  readonly rise: number
  readonly bold: boolean
  readonly italic: boolean
  readonly colour: Colour
  /** The colour behind the text, or `NO_FILL`. */
  readonly shade: Colour
  /** Added after each character, in points. */
  readonly spacing: number
}

export const isSameStyle = (a: TextStyle, b: TextStyle) =>
  a.family === b.family &&
  a.size === b.size &&
  a.lineSize === b.lineSize &&
  a.rise === b.rise &&
  a.bold === b.bold &&
  a.italic === b.italic &&
  a.colour === b.colour &&
  a.shade === b.shade &&
  a.spacing === b.spacing

/** How a paragraph looks. Lengths are in points. */
export interface ParagraphStyle {
  readonly id: string | undefined
  readonly alignment: Alignment
  readonly left: number
  readonly right: number
  readonly firstLine: number
  readonly before: number
  readonly after: number
  readonly automaticBefore: boolean
  readonly automaticAfter: boolean
  /** A factor for the rule `auto`, else points. */
  readonly line: number
  readonly lineRule: LineRule
  readonly contextual: boolean
  readonly shade: Colour
  readonly borders: ParagraphBorders
  readonly keepsNext: boolean
  readonly allowsLoneLines: boolean
  /** By position. */
  readonly tabs: readonly TabStop[]
}

/** The properties that come from around a paragraph: its list level and its table. */
export interface Surroundings {
  readonly level?: ParagraphProperties | undefined
  readonly tableParagraph?: ParagraphProperties | undefined
  readonly tableRun?: RunProperties | undefined
}

interface Style {
  basedOn?: string | undefined
  run: RunProperties
  paragraph: ParagraphProperties
  /** The paragraph properties set at the level of the numbering or nearer. They win over those of the list. */
  overList: ParagraphProperties
  /** Only a table style fills these. */
  table: TableStyle
  unsupported: Set<string>
}

/** The size Word uses when no style sets one. */
const DEFAULT_SIZE = 10

/** The size of text above or below the line, and how far it moves, as shares of the size it would have. */
const SMALL = 0.65
const RISE = { above: 1 / 3, below: -0.14 }

const emptyStyle = (): Style => ({ run: {}, paragraph: {}, overList: {}, table: emptyTableStyle(), unsupported: new Set() })

/** The styles of a document, with their inheritance resolved. */
export class Styles {
  #defaults = emptyStyle()
  #defaultParagraph: string | undefined
  #defaultTable: string | undefined
  readonly #byId = new Map<string, Style>()

  static read(xml: string, theme: Theme): Styles {
    const reader = new XmlReader(xml)
    const styles = new Styles()
    const own = new Map<string, Style>()
    reader.children('styles', (name) => {
      if (name === 'docDefaults') {
        styles.#defaults = readStyle(reader, theme)
      } else if (name === 'style') {
        const id = reader.attribute('w:styleId')
        const isDefault = ['1', 'true', 'on'].includes(reader.attribute('w:default') ?? '')
        const isParagraph = reader.attribute('w:type') === 'paragraph'
        const isTable = reader.attribute('w:type') === 'table'
        const style = readStyle(reader, theme)
        if (id === undefined) return
        if (isParagraph && isDefault) styles.#defaultParagraph = id
        if (isTable && isDefault) styles.#defaultTable = id
        own.set(id, style)
      } else if (name !== 'styles') {
        reader.skipSilently()
      }
    })
    for (const id of own.keys()) styles.#byId.set(id, resolve(id, own))
    return styles
  }

  /** The style of a paragraph, by its name in the file. */
  idOf(direct: ParagraphProperties): string | undefined {
    return direct.style ?? this.#defaultParagraph
  }

  /** The numbering and the level of a paragraph, from itself or from its style. */
  listOf(direct: ParagraphProperties): { list: number | undefined; level: number | undefined } {
    const style = this.#paragraph(direct)?.paragraph
    return { list: direct.list ?? style?.list, level: direct.level ?? style?.level }
  }

  paragraphStyle(direct: ParagraphProperties, { level, tableParagraph }: Surroundings = {}): ParagraphStyle {
    const style = this.#paragraph(direct)
    const all = inherit({}, direct)
    if (level) {
      if (direct.list === undefined) inherit(all, style?.overList)
      inherit(all, level)
    }
    inherit(all, style?.paragraph)
    inherit(all, tableParagraph)
    inherit(all, this.#defaults.paragraph)
    const lineRule = all.lineRule ?? 'auto'
    return {
      id: this.idOf(direct),
      alignment: all.alignment ?? 'left',
      left: all.left ?? 0,
      right: all.right ?? 0,
      firstLine: all.firstLine ?? 0,
      before: all.before ?? 0,
      after: all.after ?? 0,
      automaticBefore: all.automaticBefore ?? false,
      automaticAfter: all.automaticAfter ?? false,
      line: lineRule === 'auto' ? (all.line ?? 240) / 240 : (all.line ?? 0) / 20,
      lineRule,
      contextual: all.contextual ?? false,
      shade: all.shade ?? NO_FILL,
      borders: all.borders ?? NO_BORDERS,
      keepsNext: all.keepsNext ?? false,
      allowsLoneLines: all.allowsLoneLines ?? false,
      tabs: all.tabs ? stopsOf(all.tabs) : [],
    }
  }

  textStyle(paragraph: ParagraphProperties, direct: RunProperties, { tableRun = {} }: Surroundings = {}): TextStyle {
    const character = this.#character(direct)?.run ?? {}
    const block = this.#paragraph(paragraph)?.run ?? {}
    const base = this.#defaults.run
    const first = <K extends keyof RunProperties>(key: K): RunProperties[K] =>
      direct[key] ?? character[key] ?? block[key] ?? tableRun[key] ?? base[key]
    const toggle = (key: 'bold' | 'italic') =>
      direct[key] ?? toggled(block[key], character[key]) ?? tableRun[key] ?? base[key] ?? false
    const lineSize = first('size') ?? DEFAULT_SIZE
    const position = first('position') ?? 'on'
    return {
      family: first('family'),
      size: position === 'on' ? lineSize : lineSize * SMALL,
      lineSize,
      rise: position === 'on' ? 0 : lineSize * RISE[position],
      bold: toggle('bold'),
      italic: toggle('italic'),
      colour: first('colour') ?? BLACK,
      shade: first('highlight') || (first('shade') ?? NO_FILL),
      spacing: first('spacing') ?? 0,
    }
  }

  /** How a table style dresses a table and its text. */
  tableStyle(id: string | undefined): TableStyle & Pick<Style, 'run' | 'paragraph'> {
    const { table, run, paragraph } = this.#table(id) ?? emptyStyle()
    return { ...table, run, paragraph }
  }

  unsupportedInTable(id: string | undefined): Iterable<string> {
    return this.#table(id)?.unsupported ?? []
  }

  /** The unsupported elements that apply to every document. */
  unsupportedDefaults(): Iterable<string> {
    return this.#defaults.unsupported
  }

  unsupportedInParagraph(properties: ParagraphProperties): Iterable<string> {
    return this.#paragraph(properties)?.unsupported ?? []
  }

  unsupportedInRun(properties: RunProperties): Iterable<string> {
    return this.#character(properties)?.unsupported ?? []
  }

  /** The style of a paragraph, or the default one when it names none that exists. */
  #paragraph({ style }: ParagraphProperties): Style | undefined {
    return this.#byId.get(style ?? '') ?? this.#byId.get(this.#defaultParagraph ?? '')
  }

  #table(id: string | undefined): Style | undefined {
    return this.#byId.get(id ?? '') ?? this.#byId.get(this.#defaultTable ?? '')
  }

  #character({ style }: RunProperties): Style | undefined {
    return this.#byId.get(style ?? '')
  }
}

/** The last word on each position, in the order of the positions. */
function stopsOf(tabs: readonly TabStop[]): TabStop[] {
  const byPosition = new Map(tabs.map((tab) => [tab.at, tab]))
  return [...byPosition.values()].filter(({ kind }) => kind !== 'clear').sort((a, b) => a.at - b.at)
}

/** A property that both styles turn on cancels out. */
function toggled(paragraph: boolean | undefined, character: boolean | undefined): boolean | undefined {
  if (paragraph === undefined || character === undefined) return paragraph ?? character
  return paragraph !== character
}

/** Merges a style with the ones it is based on. Stops where the chain comes back on itself. */
function resolve(id: string, own: ReadonlyMap<string, Style>): Style {
  const resolved = emptyStyle()
  const seen = new Set<string>()
  let next: string | undefined = id
  while (next !== undefined && !seen.has(next)) {
    const style = own.get(next)
    if (!style) break
    if (resolved.paragraph.list === undefined) inherit(resolved.overList, style.paragraph)
    inherit(resolved.run, style.run)
    inherit(resolved.paragraph, style.paragraph)
    inheritTableStyle(resolved.table, style.table)
    for (const element of style.unsupported) resolved.unsupported.add(element)
    seen.add(next)
    next = style.basedOn
  }
  return resolved
}

function readRegion(reader: XmlReader, theme: Theme, { regions }: TableStyle): void {
  const type = reader.attribute('w:type') ?? ''
  const region: Region = emptyRegion()
  reader.children('tblStylePr', (name) => {
    if (name === 'rPr') region.run = readRunProperties(reader, theme)
    else if (name === 'pPr') region.paragraph = readParagraphProperties(reader, theme)
    else if (name === 'tcPr') region.cell = readCellProperties(reader)
    // Some styles keep the borders of a region here.
    else if (name === 'tblPr') region.cell = complete(region.cell, { borders: readTableProperties(reader).borders, margins: {} })
    else reader.skipSilently()
  })
  if (isRegion(type)) regions.set(type, region)
}

function readStyle(reader: XmlReader, theme: Theme): Style {
  const [style, unsupported] = reader.capture(() => {
    const style = emptyStyle()
    reader.children(reader.name, (name) => {
      if (name === 'basedOn') style.basedOn = reader.attribute('w:val')
      else if (name === 'rPr') style.run = readRunProperties(reader, theme)
      else if (name === 'pPr') style.paragraph = readParagraphProperties(reader, theme)
      else if (name === 'tblPr') complete(style.table.table, readTableProperties(reader))
      else if (name === 'tcPr') style.table.regions.set('wholeTable', { ...emptyRegion(), cell: readCellProperties(reader) })
      else if (name === 'tblStylePr') readRegion(reader, theme, style.table)
      else if (name !== 'rPrDefault' && name !== 'pPrDefault') reader.skipSilently()
    })
    return style
  })
  return { ...style, unsupported }
}
