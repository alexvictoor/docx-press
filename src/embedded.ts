import type { Codec } from './codec.ts'
import type { FontRequest } from './fonts.ts'
import { Package } from './package.ts'
import { XmlReader } from './xml.ts'

/** A font file that travels inside a docx. It may hold only the characters of that document. */
export interface EmbeddedFont extends FontRequest {
  readonly file: Uint8Array
}

/** How many bytes at the start of an embedded font are scrambled with its key. */
const SCRAMBLED = 32

const STYLES: Readonly<Record<string, { bold: boolean; italic: boolean }>> = {
  embedRegular: { bold: false, italic: false },
  embedBold: { bold: true, italic: false },
  embedItalic: { bold: false, italic: true },
  embedBoldItalic: { bold: true, italic: true },
}

/** Reads every font embedded in a docx. A reference without a file is left out. */
export async function readEmbeddedFonts(docx: Uint8Array, codec: Codec): Promise<EmbeddedFont[]> {
  const zip = new Package(docx, codec)
  const table = await zip.readOptional('word/fontTable.xml')
  if (table === undefined) return []
  const targets = readTargets((await zip.readOptional('word/_rels/fontTable.xml.rels')) ?? '<Relationships/>')
  const fonts = await Promise.all(
    readReferences(table).map(async ({ relationship, key, ...request }) => {
      const target = targets.get(relationship)
      const file = target === undefined ? undefined : await zip.readBytes(partName(target))
      return file ? [{ ...request, file: key ? unscrambled(file, key) : file }] : []
    }),
  )
  return fonts.flat()
}

interface Reference extends FontRequest {
  readonly relationship: string
  readonly key: readonly number[] | undefined
}

function readReferences(xml: string): Reference[] {
  const reader = new XmlReader(xml)
  const references: Reference[] = []
  let family = ''
  reader.children('fonts', (name) => {
    if (name === 'font') family = reader.attribute('w:name') ?? ''
    const style = STYLES[name]
    const relationship = reader.attribute('r:id')
    if (!style || relationship === undefined) return
    references.push({ family, ...style, relationship, key: parseKey(reader.attribute('w:fontKey') ?? '') })
  })
  return references
}

function readTargets(xml: string): Map<string, string> {
  const reader = new XmlReader(xml)
  const targets = new Map<string, string>()
  reader.children('Relationships', () => {
    const id = reader.attribute('Id')
    const target = reader.attribute('Target')
    if (id !== undefined && target !== undefined) targets.set(id, target)
  })
  return targets
}

/** A target is relative to `word/`, unless it starts with a slash. */
const partName = (target: string) => (target.startsWith('/') ? target.slice(1) : `word/${target}`)

/** Reads a GUID such as `{DC7B6525-41D4-01A2-CBB0-CA3AB14A0379}`, digit pairs in the order written. */
function parseKey(guid: string): number[] | undefined {
  const digits = guid.replace(/[{}-]/g, '')
  if (!/^[\da-f]{32}$/i.test(digits)) return undefined
  return Array.from({ length: 16 }, (_, index) => Number.parseInt(digits.slice(index * 2, index * 2 + 2), 16))
}

/** The key applies from its last byte to its first. */
function unscrambled(file: Uint8Array, key: readonly number[]): Uint8Array {
  return file.map((byte, index) => (index < SCRAMBLED ? byte ^ (key[15 - (index % 16)] ?? 0) : byte))
}
