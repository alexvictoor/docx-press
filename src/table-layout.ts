import { NO_FILL } from './colours.ts'
import { type Band, Column, type Fill, addFill, closeGap, emptyBand, place } from './columns.ts'
import type { Block } from './document.ts'
import type { Border } from './borders.ts'
import type { Cell, Row, Table } from './tables.ts'

/** The horizontal space of a column. */
export interface Span {
  readonly left: number
  readonly width: number
}

export type Compose = (blocks: readonly Block[], column: Column, span: Span) => void

/** Some content of a cell, from the top of its row. */
interface Piece {
  readonly top: number
  readonly band: Band
}

/** The content of a cell that falls in one row. */
interface Content {
  readonly pieces: readonly Piece[]
  /** Where the content starts, and what must stay free below it. */
  readonly inset: number
  readonly below: number
}

interface RowLayout {
  readonly height: number
  readonly contents: readonly Content[]
}

/** The content of a cell, stacked without an end. */
class CellColumn extends Column {
  readonly pieces: Piece[] = []
  #height = 0

  get room(): number {
    return Infinity
  }

  get isEmpty(): boolean {
    return false
  }

  add(band: Band): void {
    const top = this.#height + this.gap
    closeGap(band, this.gap)
    this.gap = 0
    this.pieces.push({ top, band })
    this.#height = top + band.height
  }

  /** A cell has no pages. */
  continueOnNextPage(): void {}

  finish(): number {
    this.startOther()
    return this.#height + this.gap
  }
}

/** Hides the noise of adding fractions, in points. */
const TOLERANCE = 0.001
const NONE: Border = { width: 0, colour: '' }

const wider = (a: Border | undefined, b: Border | undefined): Border => {
  const [one, other] = [a ?? NONE, b ?? NONE]
  return other.width > one.width ? other : one
}

const bottomOf = ({ top, band }: Piece) => top + band.height

interface TableOptions {
  /** Whether the text of the first cell, and not its edge, stands on the left margin. */
  readonly alignsText: boolean
  readonly addsSpacing: boolean
}

export function drawTable(table: Table, column: Column, span: Span, compose: Compose, { alignsText, addsSpacing }: TableOptions): void {
  const { rows } = table
  if (rows.length === 0) return
  const widths = columnWidths(table, span.width)
  const total = widths.reduce((sum, width) => sum + width, 0)
  const free = span.width - total
  const shift = alignsText ? (rows[0]?.cells[0]?.margins.left ?? 0) : 0
  const indent = { left: table.indent - shift, centre: free / 2, right: free }[table.alignment]
  const edges = [span.left + indent]
  for (const width of widths) edges.push((edges.at(-1) ?? 0) + width)
  new TableDrawing(rows, edges, compose, addsSpacing).drawOn(column)
}

function columnWidths({ rows, grid, width, isFixed }: Table, available: number): number[] {
  const cells = rows.flatMap((row) => row.cells)
  const count = cells.reduce((most, cell) => Math.max(most, cell.column + cell.span), grid.length)
  const inPoints = ({ unit, value }: NonNullable<Cell['width']>, whole: number) => (unit === 'share' ? value * whole : value)
  const wanted = width && inPoints(width, available)
  const widths: (number | undefined)[] = new Array(count).fill(undefined)
  for (const cell of cells) {
    if (cell.span === 1 && cell.width) widths[cell.column] ??= inPoints(cell.width, wanted ?? available)
  }
  const known = widths.map((own, index) => own ?? (grid[index] || undefined))
  const sum = known.reduce<number>((total, one) => total + (one ?? 0), 0)
  const missing = known.filter((one) => one === undefined).length
  // Columns that say nothing share what is left.
  const left = (wanted ?? available) - sum
  const share = missing === 0 ? 0 : left > 0 ? left / missing : available / count
  const all = known.map((one) => one ?? share)
  const total = sum + share * missing
  const target = wanted ?? (isFixed ? total : Math.min(total, available))
  return total > 0 ? all.map((one) => (one * target) / total) : all
}

class TableDrawing {
  readonly #rows: readonly Row[]
  /** The left edge of each column, then the right edge of the last. */
  readonly #edges: readonly number[]
  readonly #compose: Compose
  readonly #thicknesses: number[] = []
  readonly #addsSpacing: boolean
  /** The cell at each row and column. */
  readonly #grid: readonly (readonly (Cell | undefined)[])[]

  constructor(rows: readonly Row[], edges: readonly number[], compose: Compose, addsSpacing: boolean) {
    this.#addsSpacing = addsSpacing
    this.#rows = rows
    this.#edges = edges
    this.#compose = compose
    this.#grid = rows.map(({ cells }) => {
      const line: (Cell | undefined)[] = new Array(edges.length - 1).fill(undefined)
      for (const cell of cells) line.fill(cell, cell.column, cell.column + cell.span)
      return line
    })
  }

  drawOn(column: Column): void {
    const rows = this.#rows
    const layouts = this.#layOut(rows.length)
    const firstBody = rows.findIndex(({ isHeader }) => !isHeader)
    const headerCount = Math.max(0, firstBody)
    const headerHeight = layouts.slice(0, headerCount).reduce((sum, { height }) => sum + height, 0)
    column.startOther()
    for (const [index, row] of rows.entries()) {
      let { height, contents } = layouts[index] ?? { height: 0, contents: [] }
      // Whether the row already has all the height that a page can give.
      let isFresh = column.isEmpty
      let isStarted = index > 0
      const turnPage = () => {
        if (isStarted) column.add(this.#bottomEdge(index, 0))
        column.continueOnNextPage()
        isFresh = column.isEmpty
        // A header that leaves no space for the text would repeat for ever.
        if (index >= headerCount && headerHeight < column.room / 2) {
          for (const [at, header] of this.#layOut(headerCount).entries()) column.add(this.#paint(at, header))
        }
      }
      while (height > column.room + TOLERANCE) {
        const cut = row.canSplit || isFresh ? split(contents, column.room, isFresh) : undefined
        if (cut) {
          column.add(this.#paint(index, { height: Math.min(cut.height, column.room), contents: cut.head }))
          isStarted = true
          contents = cut.tail
          height = heightOf(contents)
          turnPage()
        } else if (isFresh) {
          break
        } else {
          turnPage()
        }
      }
      column.add(this.#paint(index, { height: Math.min(height, Math.max(column.room, heightOf(contents))), contents }))
    }
    const edge = this.#bottomEdge(rows.length, this.#thickness(rows.length))
    column.add(edge.height <= column.room ? edge : { ...edge, height: 0 })
  }

  /** Lays out the first rows. The content of a merged cell flows over the rows it covers. */
  #layOut(count: number): RowLayout[] {
    const heights: number[] = []
    const contents: Content[][] = []
    const boxes: { cell: Cell; pieces: Piece[]; needed: number; first: number; last: number }[] = []
    let merged: typeof boxes = []
    for (let index = 0; index < count; index++) {
      const row = this.#rows[index]
      if (!row) break
      contents.push([])
      let height = row.height
      for (const cell of row.cells) {
        if (this.#continues(index, cell.column)) continue
        const inset = this.#thickness(index) + cell.margins.top
        const { pieces, height: own } = this.#contentOf(cell)
        const box = { cell, pieces: pieces.map(({ top, band }) => ({ top: top + inset, band })), needed: inset + own + cell.margins.bottom, first: index, last: index }
        while (box.last + 1 < count && this.#continues(box.last + 1, cell.column)) box.last++
        if (box.last === index && !row.isExact) height = Math.max(height, box.needed)
        boxes.push(box)
        if (box.last > index) merged.push(box)
      }
      // A merged cell that ends here makes the row taller when its content does not fit.
      for (const { needed, first, last } of merged) {
        if (last !== index || row.isExact) continue
        height = Math.max(height, needed - heights.slice(first).reduce((sum, one) => sum + one, 0))
      }
      merged = merged.filter(({ last }) => last > index)
      heights.push(height)
    }
    for (const { cell, pieces, needed, first, last } of boxes) {
      const covered = heights.slice(first, last + 1)
      const free = Math.max(0, covered.reduce((sum, one) => sum + one, 0) - needed)
      const shift = cell.alignment === 'top' ? 0 : cell.alignment === 'centre' ? free / 2 : free
      let start = 0
      for (let index = first; index <= last; index++) {
        const end = index === last ? Infinity : start + (heights[index] ?? 0)
        const inRow = pieces
          .filter(({ top }) => (index === first || top + shift >= start) && top + shift < end)
          .map(({ top, band }) => ({ top: top + shift - start, band }))
        contents[index]?.push({
          pieces: inRow,
          inset: this.#thickness(index) + cell.margins.top,
          below: index === last ? cell.margins.bottom : 0,
        })
        start = end
      }
    }
    return heights.map((height, index) => ({ height, contents: contents[index] ?? [] }))
  }

  #contentOf(cell: Cell): { pieces: Piece[]; height: number } {
    const [left, right] = this.#sidesOf(cell)
    const column = new CellColumn(this.#addsSpacing)
    const width = Math.max(0, right - left - cell.margins.left - cell.margins.right)
    this.#compose(cell.blocks, column, { left: left + cell.margins.left, width })
    return { height: column.finish(), pieces: column.pieces }
  }

  #sidesOf({ column, span }: Cell): [number, number] {
    return [this.#edges[column] ?? 0, this.#edges[column + span] ?? 0]
  }

  /** Whether the cell above goes on into this place. */
  #continues(row: number, column: number): boolean {
    const [above, cell] = [this.#grid[row - 1]?.[column], this.#grid[row]?.[column]]
    return cell !== undefined && cell.continues && above !== undefined && above.column === cell.column
  }

  /** The line above a row, in one column. */
  #lineAbove(row: number, column: number): Border {
    if (this.#continues(row, column)) return NONE
    return wider(this.#grid[row - 1]?.[column]?.borders.bottom, this.#grid[row]?.[column]?.borders.top)
  }

  /** The line on the left of a column, in one row. */
  #lineBefore(row: number, column: number): Border {
    const [before, after] = [this.#grid[row]?.[column - 1], this.#grid[row]?.[column]]
    return before === after ? NONE : wider(before?.borders.right, after?.borders.left)
  }

  /** The height that the line above a row takes. */
  #thickness(row: number): number {
    return (this.#thicknesses[row] ??= this.#edges.reduce((most, _, column) => Math.max(most, this.#lineAbove(row, column).width), 0))
  }

  /** The line under the last row on a page. */
  #bottomEdge(row: number, height: number): Band {
    const band = emptyBand(height)
    band.fills.push(...this.#linesAbove(row))
    return band
  }

  /** The lines above a row, in one piece where they look the same. */
  #linesAbove(row: number): Fill[] {
    const fills: Fill[] = []
    const count = this.#edges.length - 1
    // A line covers the corners it shares with the columns.
    const corner = (column: number) => Math.max(this.#lineBefore(row - 1, column).width, this.#lineBefore(row, column).width) / 2
    for (let first = 0; first < count; ) {
      const { width, colour } = this.#lineAbove(row, first)
      let end = first + 1
      while (end < count) {
        const next = this.#lineAbove(row, end)
        if (next.width !== width || next.colour !== colour) break
        end++
      }
      if (width > 0) {
        const x = (this.#edges[first] ?? 0) - corner(first)
        fills.push({ x, y: 0, width: (this.#edges[end] ?? 0) + corner(end) - x, height: width, colour })
      }
      first = end
    }
    return fills
  }

  #paint(index: number, { height, contents }: RowLayout): Band {
    const band = emptyBand(height)
    for (const cell of this.#rows[index]?.cells ?? []) {
      if (cell.shade === NO_FILL) continue
      const [left, right] = this.#sidesOf(cell)
      addFill(band.fills, { x: left, y: 0, width: right - left, height, colour: cell.shade })
    }
    band.fills.push(...this.#linesAbove(index))
    for (const [column, x] of this.#edges.entries()) {
      const { width, colour } = this.#lineBefore(index, column)
      if (width > 0) band.fills.push({ x: x - width / 2, y: 0, width, height, colour })
    }
    for (const { pieces } of contents) for (const piece of pieces) place(piece.band, piece.top, band)
    return band
  }
}

const heightOf = (contents: readonly Content[]) =>
  contents.reduce((most, { pieces, inset, below }) => {
    const last = pieces.at(-1)
    return Math.max(most, (last ? bottomOf(last) : inset) + below)
  }, 0)

/** Cuts a row where the page ends. Nothing when a cell would leave its first line behind, unless the row stands at
 * the top of a page: something must then stay on it. */
function split(contents: readonly Content[], room: number, isForced: boolean) {
  const cuts = contents.map(({ pieces }) => {
    const over = pieces.findIndex((piece) => bottomOf(piece) > room + TOLERANCE)
    return over < 0 ? pieces.length : isForced ? Math.max(1, over) : over
  })
  const isWhole = cuts.every((cut, index) => cut === contents[index]?.pieces.length)
  if (isWhole || cuts.some((cut, index) => cut === 0 && contents[index]?.pieces.length !== 0)) return undefined
  const head = contents.map((content, index) => ({ ...content, pieces: content.pieces.slice(0, cuts[index]) }))
  const tail = contents.map(({ pieces, ...content }, index) => {
    const rest = pieces.slice(cuts[index])
    const shift = (rest[0]?.top ?? 0) - content.inset
    return { ...content, pieces: rest.map(({ top, band }) => ({ top: top - shift, band })) }
  })
  return { head, tail, height: heightOf(head) }
}
