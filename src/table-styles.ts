import { type ParagraphProperties, type RunProperties, inherit } from './properties.ts'
import type { BorderSide, Borders, CellProperties, Look, Side, TableProperties } from './table-properties.ts'

/** The part of a table that a style dresses apart, in the order in which each one wins over those before it. */
const REGIONS = [
  'wholeTable',
  'band1Vert',
  'band2Vert',
  'band1Horz',
  'band2Horz',
  'firstRow',
  'lastRow',
  'firstCol',
  'lastCol',
  'neCell',
  'nwCell',
  'seCell',
  'swCell',
] as const

export type RegionName = (typeof REGIONS)[number]

/** How a table style dresses one region. */
export interface Region {
  run: RunProperties
  paragraph: ParagraphProperties
  cell: CellProperties
}

export interface TableStyle {
  table: TableProperties
  regions: Map<RegionName, Region>
}

export const emptyRegion = (): Region => ({ run: {}, paragraph: {}, cell: { borders: {}, margins: {} } })
export const emptyTableStyle = (): TableStyle => ({ table: { borders: {}, margins: {} }, regions: new Map() })
export const isRegion = (name: string): name is RegionName => (REGIONS as readonly string[]).includes(name)

/** Completes the properties with those of a place further away. */
export function complete<T extends TableProperties | CellProperties>(near: T, far: T): T {
  const borders = { ...far.borders, ...near.borders }
  const margins = { ...far.margins, ...near.margins }
  for (const key in far) near[key] ??= far[key]
  near.borders = borders
  near.margins = margins
  return near
}

export function inheritTableStyle(style: TableStyle, from: TableStyle): void {
  complete(style.table, from.table)
  for (const [name, far] of from.regions) {
    const near = style.regions.get(name) ?? emptyRegion()
    inherit(near.run, far.run)
    inherit(near.paragraph, far.paragraph)
    complete(near.cell, far.cell)
    style.regions.set(name, near)
  }
}

/** Where a cell is in its table. */
export interface Position {
  readonly row: number
  readonly column: number
  readonly isLastRow: boolean
  readonly isLastColumn: boolean
}

/** The regions that a cell belongs to, the one that wins first. */
export function regionsAt({ regions, table }: TableStyle, look: Look, position: Position): [RegionName, Region][] {
  if (regions.size === 0) return []
  const { row, column, isLastRow, isLastColumn } = position
  const first = { row: look.firstRow && row === 0, column: look.firstColumn && column === 0 }
  const last = { row: look.lastRow && isLastRow, column: look.lastColumn && isLastColumn }
  const band = (index: number, size = 1) => Math.floor(index / Math.max(1, size)) % 2
  // The first row and the first column stand outside the bands.
  const rowBand = look.rowBands ? band(row - Number(look.firstRow), table.rowBand) : undefined
  const columnBand = look.columnBands ? band(column - Number(look.firstColumn), table.columnBand) : undefined
  const isIn: Record<RegionName, boolean> = {
    wholeTable: true,
    band1Vert: columnBand === 0,
    band2Vert: columnBand === 1,
    band1Horz: rowBand === 0,
    band2Horz: rowBand === 1,
    firstRow: first.row,
    lastRow: last.row,
    firstCol: first.column,
    lastCol: last.column,
    neCell: first.row && last.column,
    nwCell: first.row && first.column,
    seCell: last.row && last.column,
    swCell: last.row && first.column,
  }
  return REGIONS.toReversed().flatMap((name): [RegionName, Region][] => {
    const region = isIn[name] ? regions.get(name) : undefined
    return region ? [[name, region]] : []
  })
}

const ROWS = new Set<RegionName>(['band1Horz', 'band2Horz', 'firstRow', 'lastRow'])
const COLUMNS = new Set<RegionName>(['band1Vert', 'band2Vert', 'firstCol', 'lastCol'])

/** Which border of a region a side of one of its cells shows. `isEdge` tells the sides of the table. */
export function borderOf(name: RegionName | 'table', borders: Borders, side: Side, isEdge: boolean): Borders[BorderSide] {
  const isHorizontal = side === 'top' || side === 'bottom'
  const runsAlong = name === 'table' || name === 'wholeTable' ? true : isHorizontal ? COLUMNS.has(name) : ROWS.has(name)
  return borders[!runsAlong || isEdge ? side : isHorizontal ? 'insideH' : 'insideV']
}
