/** A value that only the pages tell. */
export interface PageField {
  readonly value: 'page' | 'pageCount'
  /** The number format that it asks for, over the one of the section. */
  readonly format: string | undefined
}

const VALUES: Readonly<Record<string, PageField['value']>> = { PAGE: 'page', NUMPAGES: 'pageCount' }
const FORMATS: Readonly<Record<string, string>> = {
  Arabic: 'decimal',
  arabic: 'decimal',
  roman: 'lowerRoman',
  ROMAN: 'upperRoman',
  alphabetic: 'lowerLetter',
  ALPHABETIC: 'upperLetter',
}

/** Reads an instruction such as `PAGE \* roman`. */
export function pageFieldOf(instruction: string): PageField | undefined {
  const value = VALUES[nameOf(instruction)]
  const formats = [...instruction.matchAll(/\\\*\s*(\w+)/g)].flatMap(([, name = '']) => FORMATS[name] ?? [])
  return value && { value, format: formats[0] }
}

export const nameOf = (instruction: string) => /\w+/.exec(instruction)?.[0].toUpperCase() ?? ''

/** A field that has started: first its instruction, then the result that the file holds for it. */
export interface OpenField {
  instruction: string
  isResult: boolean
  /** Whether the engine writes the result itself. */
  isReplaced: boolean
}
