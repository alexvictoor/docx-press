import { BLACK, type Colour, colourOf, readShading } from './colours.ts'
import { type Alignment, isSet, twips } from './properties.ts'
import type { XmlReader } from './xml.ts'

export type Side = 'top' | 'left' | 'bottom' | 'right'
export type BorderSide = Side | 'insideH' | 'insideV'

/** A line. One of no width hides the border it would inherit. */
export interface Border {
  readonly width: number
  readonly colour: Colour
}

export type Borders = { [side in BorderSide]?: Border | undefined }
/** In points. */
export type Margins = { [side in Side]?: number | undefined }

/** A width in points, or as a share of the space there is. */
export type Width = { readonly unit: 'points' | 'share'; readonly value: number }

/** The parts of a table that its style dresses apart. */
export interface Look {
  firstRow: boolean
  lastRow: boolean
  firstColumn: boolean
  lastColumn: boolean
  rowBands: boolean
  columnBands: boolean
}

/** What one place sets for a table. An absent property is inherited. */
export interface TableProperties {
  style?: string | undefined
  width?: Width | undefined
  indent?: number | undefined
  alignment?: Alignment | undefined
  isFixed?: boolean | undefined
  look?: Look | undefined
  shade?: Colour | undefined
  /** How many rows, or columns, make a band. */
  rowBand?: number | undefined
  columnBand?: number | undefined
  borders: Borders
  margins: Margins
}

export type VerticalAlignment = 'top' | 'centre' | 'bottom'

export interface CellProperties {
  width?: Width | undefined
  span?: number | undefined
  merge?: 'start' | 'continue' | undefined
  alignment?: VerticalAlignment | undefined
  shade?: Colour | undefined
  borders: Borders
  margins: Margins
}

const SIDES: Readonly<Record<string, BorderSide>> = {
  top: 'top',
  left: 'left',
  start: 'left',
  bottom: 'bottom',
  right: 'right',
  end: 'right',
  insideH: 'insideH',
  insideV: 'insideV',
}

/** Says nothing about the page, or repeats what the look of the table says. */
const SILENT = new Set(['cnfStyle', 'tblCaption', 'tblDescription', 'hideMark', 'tblOverlap'])

export function readTableProperties(reader: XmlReader): TableProperties {
  const properties: TableProperties = { borders: {}, margins: {} }
  reader.children('tblPr', (name) => {
    if (name === 'tblStyle') properties.style = reader.attribute('w:val')
    else if (name === 'tblW') properties.width = readWidth(reader)
    else if (name === 'tblInd') properties.indent = twips(reader, 'w:w')
    else if (name === 'jc') properties.alignment = readAlignment(reader)
    else if (name === 'tblLayout') properties.isFixed = reader.attribute('w:type') === 'fixed'
    else if (name === 'tblLook') properties.look = readLook(reader)
    else if (name === 'shd') properties.shade = readShading(reader)
    else if (name === 'tblStyleRowBandSize') properties.rowBand = reader.number('w:val')
    else if (name === 'tblStyleColBandSize') properties.columnBand = reader.number('w:val')
    else if (name === 'tblBorders') properties.borders = readBorders(reader)
    else if (name === 'tblCellMar') properties.margins = readMargins(reader)
    else if (SILENT.has(name)) reader.skipSilently()
    else reader.skip()
  })
  return properties
}

export function readCellProperties(reader: XmlReader): CellProperties {
  const properties: CellProperties = { borders: {}, margins: {} }
  reader.children('tcPr', (name) => {
    if (name === 'tcW') properties.width = readWidth(reader)
    else if (name === 'gridSpan') properties.span = reader.number('w:val')
    else if (name === 'vMerge') properties.merge = reader.attribute('w:val') === 'restart' ? 'start' : 'continue'
    else if (name === 'vAlign') properties.alignment = readVerticalAlignment(reader)
    else if (name === 'shd') properties.shade = readShading(reader)
    else if (name === 'tcBorders') properties.borders = readBorders(reader)
    else if (name === 'tcMar') properties.margins = readMargins(reader)
    else if (SILENT.has(name)) reader.skipSilently()
    else reader.skip()
  })
  return properties
}

/** Nothing for an automatic width. */
function readWidth(reader: XmlReader): Width | undefined {
  const type = reader.attribute('w:type') ?? 'dxa'
  const text = reader.attribute('w:w') ?? ''
  if (type === 'pct' || text.endsWith('%')) {
    // Either `50%` or fiftieths of a percent.
    const share = text.endsWith('%') ? Number.parseFloat(text) / 100 : (reader.number('w:w') ?? 0) / 5000
    return share > 0 ? { unit: 'share', value: share } : undefined
  }
  const value = twips(reader, 'w:w') ?? 0
  return type === 'dxa' && value > 0 ? { unit: 'points', value } : undefined
}

function readAlignment(reader: XmlReader): Alignment {
  const value = reader.attribute('w:val')
  return value === 'center' ? 'centre' : value === 'right' || value === 'end' ? 'right' : 'left'
}

function readVerticalAlignment(reader: XmlReader): VerticalAlignment {
  const value = reader.attribute('w:val')
  return value === 'center' ? 'centre' : value === 'bottom' ? 'bottom' : 'top'
}

function readLook(reader: XmlReader): Look {
  const bits = Number.parseInt(reader.attribute('w:val') ?? '0', 16) || 0
  const has = (name: string, bit: number) => isSet(reader, name) ?? (bits & bit) !== 0
  return {
    firstRow: has('w:firstRow', 0x20),
    lastRow: has('w:lastRow', 0x40),
    firstColumn: has('w:firstColumn', 0x80),
    lastColumn: has('w:lastColumn', 0x100),
    rowBands: !has('w:noHBand', 0x200),
    columnBands: !has('w:noVBand', 0x400),
  }
}

function readBorders(reader: XmlReader): Borders {
  const borders: Borders = {}
  reader.children(reader.name, (name) => {
    const side = SIDES[name]
    if (!side) return reader.skip()
    const style = reader.attribute('w:val') ?? 'single'
    const isHidden = style === 'nil' || style === 'none'
    if (!isHidden && style !== 'single' && style !== 'thick') reader.warnAll([`border ${style}`])
    // In eighths of a point.
    const width = isHidden ? 0 : (reader.number('w:sz') ?? 4) / 8
    borders[side] = { width, colour: colourOf(reader.attribute('w:color')) ?? BLACK }
  })
  return borders
}

function readMargins(reader: XmlReader): Margins {
  const margins: Margins = {}
  reader.children(reader.name, (name) => {
    const side = SIDES[name]
    if (side && side !== 'insideH' && side !== 'insideV') margins[side] = twips(reader, 'w:w')
  })
  return margins
}
