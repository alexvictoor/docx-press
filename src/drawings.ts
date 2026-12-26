import type { XmlReader } from './xml.ts'

/** An image in the text. Lengths are in points. */
export interface Picture {
  /** The part of the docx that holds the file, or the reference when it leads nowhere. */
  readonly part: string
  readonly width: number
  readonly height: number
}

const UNITS_PER_POINT = 12700

/** Elements on the way to the image. */
const WRAPPERS = new Set(['inline', 'graphic', 'graphicData', 'pic', 'blipFill', 'spPr'])

/** Reads a `w:drawing` that holds one image. Warns about any other. */
export function readDrawing(reader: XmlReader, relationships: ReadonlyMap<string, string>): Picture | undefined {
  let width = 0
  let height = 0
  let reference: string | undefined
  let isFloating = false
  const [, unsupported] = reader.capture(() =>
    reader.children('drawing', (name) => {
      if (name === 'anchor') {
        isFloating = true
      } else if (name === 'extent') {
        width = (reader.number('cx') ?? 0) / UNITS_PER_POINT
        height = (reader.number('cy') ?? 0) / UNITS_PER_POINT
      } else if (name === 'blip') {
        reference = reader.attribute('r:embed') ?? reader.attribute('r:link')
        reader.skipSilently()
      } else if (name === 'srcRect') {
        if (['l', 't', 'r', 'b'].some((side) => (reader.number(side) ?? 0) !== 0)) reader.warn()
      } else if (name === 'xfrm') {
        if ((reader.number('rot') ?? 0) !== 0) reader.warnAll(['rot'])
        reader.skipSilently()
      } else if (!WRAPPERS.has(name)) {
        reader.skipSilently()
      }
    }),
  )
  if (reference === undefined) {
    reader.warnAll(['drawing'])
    return undefined
  }
  reader.warnAll(unsupported)
  if (isFloating) reader.warnAll(['anchor'])
  return { part: relationships.get(reference) ?? reference, width, height }
}
