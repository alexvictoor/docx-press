import { type Colour, NO_FILL } from './colours.ts'
import type { Block } from './document.ts'
import { type Alignment, inherit, twips } from './properties.ts'
import type { Styles, Surroundings } from './styles.ts'
import type { Border } from './borders.ts'
import {
  type CellProperties,
  type Look,
  type Side,
  type TableProperties,
  type VerticalAlignment,
  type Width,
  readCellProperties,
  readTableProperties,
} from './table-properties.ts'
import { type Region, type RegionName, borderOf, complete, regionsAt } from './table-styles.ts'
import { END, END_OF_FILE, START, type XmlReader } from './xml.ts'

export interface Cell {
  /** The first column it covers, and how many. */
  readonly column: number
  readonly span: number
  readonly width: Width | undefined
  /** Whether the cell above goes on into this one. */
  readonly continues: boolean
  readonly alignment: VerticalAlignment
  readonly shade: Colour
  readonly margins: Readonly<Record<Side, number>>
  readonly borders: Readonly<Record<Side, Border | undefined>>
  readonly blocks: readonly Block[]
}

export interface Row {
  readonly cells: readonly Cell[]
  /** In points. */
  readonly height: number
  readonly isExact: boolean
  readonly canSplit: boolean
  readonly isHeader: boolean
}

export interface Table {
  readonly type: 'table'
  /** The widths of the columns according to the grid, in points. */
  readonly grid: readonly number[]
  readonly width: Width | undefined
  readonly isFixed: boolean
  readonly indent: number
  readonly alignment: Alignment
  readonly rows: readonly Row[]
}

/** In points, when no style sets them. */
const DEFAULT_MARGINS: Readonly<Record<Side, number>> = { top: 0, left: 5.75, bottom: 0, right: 5.75 }
const NO_LOOK: Look = { firstRow: false, lastRow: false, firstColumn: false, lastColumn: false, rowBands: true, columnBands: true }
const SILENT = new Set(['cnfStyle', 'wBefore', 'wAfter', 'gridAfter', 'jc', 'divId'])
/** Word has at most 63 columns. */
const MAX_COLUMNS = 1000

interface OpenCell extends Omit<Cell, 'borders'> {
  readonly own: CellProperties
  readonly regions: readonly [RegionName, Region][]
}

/** Reads the blocks of a cell up to the end of `w:tc`. */
export type ReadCell = (surroundings: Surroundings, onProperties: () => void) => Block[]

export function readTable(reader: XmlReader, styles: Styles, readCell: ReadCell): Table {
  let direct: TableProperties = { borders: {}, margins: {} }
  let style = styles.tableStyle(undefined)
  const grid: number[] = []
  const rows: (Omit<Row, 'cells'> & { cells: OpenCell[]; borders: TableProperties['borders'] })[] = []
  let rowCount: number | undefined
  let table = complete({ borders: {}, margins: {} }, style.table)
  reader.children('tbl', (name) => {
    if (name === 'tblPr') {
      direct = readTableProperties(reader)
      style = styles.tableStyle(direct.style)
      reader.warnAll(styles.unsupportedInTable(direct.style))
      table = complete(direct, style.table)
      rowCount = table.look?.lastRow ? countRows(reader) : undefined
    } else if (name === 'gridCol') {
      grid.push(twips(reader, 'w:w') ?? 0)
    } else if (name === 'tr') {
      rows.push(readRow())
    } else if (!['tblGrid', 'sdt', 'sdtContent', 'ins'].includes(name)) {
      reader.skip()
    }
  })

  function readRow() {
    const index = rows.length
    // Those of the table, with the exceptions of the row.
    let own = table
    const cells: OpenCell[] = []
    let column = 0
    let [height, isExact, canSplit, isHeader] = [0, false, true, false]
    reader.children('tr', (name) => {
      if (name === 'tblPrEx') {
        const exceptions = readTableProperties(reader)
        if (isPlacedApart(exceptions, table)) reader.warnAll(['tblPrEx'])
        own = complete(exceptions, table)
      } else if (name === 'trHeight') {
        height = twips(reader, 'w:val') ?? 0
        isExact = reader.attribute('w:hRule') === 'exact'
      } else if (name === 'cantSplit') canSplit = !reader.isOn()
      else if (name === 'tblHeader') isHeader = reader.isOn()
      else if (name === 'gridBefore') column = countOf(reader.number('w:val'), 0)
      else if (name === 'tc') {
        const cell = readOpenCell(index, column, own)
        cells.push(cell)
        column += cell.span
      } else if (SILENT.has(name)) reader.skipSilently()
      else if (!['trPr', 'sdt', 'sdtContent'].includes(name)) reader.skip()
    })
    return { cells, height, isExact, canSplit, isHeader, borders: own.borders }
  }

  function readOpenCell(row: number, column: number, { look = NO_LOOK, shade, margins }: TableProperties): OpenCell {
    let own: CellProperties = { borders: {}, margins: {} }
    let span = 1
    let regions: [RegionName, Region][] = []
    const surroundings: { tableRun: Region['run']; tableParagraph: Region['paragraph'] } = { tableRun: {}, tableParagraph: {} }
    const enter = () => {
      span = countOf(own.span, 1)
      const isLastColumn = grid.length > 0 && column + span >= grid.length
      regions = regionsAt(style, look, { row, column, isLastRow: row + 1 === rowCount, isLastColumn })
      surroundings.tableRun = {}
      surroundings.tableParagraph = {}
      for (const [, region] of regions) {
        inherit(surroundings.tableRun, region.run)
        inherit(surroundings.tableParagraph, region.paragraph)
      }
      inherit(surroundings.tableRun, style.run)
      inherit(surroundings.tableParagraph, style.paragraph)
    }
    enter()
    const blocks = readCell(surroundings, () => {
      own = readCellProperties(reader)
      enter()
    })
    const from = <K extends 'shade' | 'alignment'>(key: K): CellProperties[K] =>
      own[key] ?? regions.find(([, { cell }]) => cell[key] !== undefined)?.[1].cell[key]
    return {
      column,
      span,
      width: own.width,
      continues: own.merge === 'continue',
      alignment: from('alignment') ?? 'top',
      shade: from('shade') ?? shade ?? NO_FILL,
      margins: withoutGaps(own.margins, ...regions.map(([, { cell }]) => cell.margins), margins, DEFAULT_MARGINS),
      blocks,
      own,
      regions,
    }
  }

  const columnCount = rows.reduce(
    (most, { cells }) => cells.reduce((most, { column, span }) => Math.max(most, column + span), most),
    grid.length,
  )
  if (!table.isFixed && !hasWidths(grid, rows)) reader.warnAll(['autofit'])
  return {
    type: 'table',
    grid,
    width: table.width,
    isFixed: table.isFixed ?? false,
    indent: table.indent ?? 0,
    alignment: table.alignment ?? 'left',
    rows: rows.map(({ borders: around, ...row }, index) => ({
      ...row,
      cells: row.cells.map(({ own, regions, ...cell }) => {
        const isEdge: Record<Side, boolean> = {
          top: index === 0,
          left: cell.column === 0,
          bottom: index === rows.length - 1,
          right: cell.column + cell.span >= columnCount,
        }
        const border = (side: Side) =>
          own.borders[side] ??
          regions.map(([name, region]) => borderOf(name, region.cell.borders, side, isEdge[side])).find(Boolean) ??
          borderOf('table', around, side, isEdge[side])
        const borders = { top: border('top'), left: border('left'), bottom: border('bottom'), right: border('right') }
        return { ...cell, borders }
      }),
    })),
  }
}

/** Whether a row asks for a place of its own, which is not supported. */
const isPlacedApart = (row: TableProperties, table: TableProperties) =>
  (row.width !== undefined && (row.width.unit !== table.width?.unit || row.width.value !== table.width.value)) ||
  (row.indent !== undefined && row.indent !== (table.indent ?? 0)) ||
  (row.alignment !== undefined && row.alignment !== (table.alignment ?? 'left'))

/** The first margin that is set, side by side. */
function withoutGaps(...margins: readonly CellProperties['margins'][]): Record<Side, number> {
  const first = (side: Side) => margins.find((one) => one[side] !== undefined)?.[side] ?? 0
  return { top: first('top'), left: first('left'), bottom: first('bottom'), right: first('right') }
}

const hasWidths = (grid: readonly number[], rows: readonly { cells: readonly OpenCell[] }[]) =>
  rows.length === 0 || grid.some((width) => width > 0) || rows.some(({ cells }) => cells.some(({ width }) => width !== undefined))

const countOf = (value: number | undefined, least: number) =>
  Math.min(MAX_COLUMNS, Math.max(least, Math.floor(value ?? least)))

/** Counts the rows that are left, without moving the reader. */
function countRows(reader: XmlReader): number {
  return reader.ahead(() => {
    let count = 0
    for (let depth = 1; depth > 0; ) {
      const token = reader.next()
      if (token === END_OF_FILE) return count
      if (token === START && reader.name === 'tbl') depth++
      else if (token === END && reader.name === 'tbl') depth--
      else if (token === START && reader.name === 'tr' && depth === 1) count++
    }
    return count
  })
}
