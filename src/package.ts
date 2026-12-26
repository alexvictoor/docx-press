import type { Codec } from './codec.ts'
import { invalidXml, notADocx } from './errors.ts'

/** Parts of `word/` that change what the page shows. Their names may carry a number. */
const VISIBLE_PARTS = ['word/endnotes', 'word/footer', 'word/footnotes', 'word/header']

const END_OF_DIRECTORY = 0x06054b50
const DIRECTORY_ENTRY = 0x02014b50
const LOCAL_FILE = 0x04034b50
const END_SIZE = 22
const MAX_COMMENT = 0xffff

interface Entry {
  readonly method: number
  readonly size: number
  readonly offset: number
}

/** The zip file that a docx is. */
export class Package {
  readonly #data: Uint8Array
  readonly #view: DataView
  readonly #entries = new Map<string, Entry>()
  readonly #codec: Codec

  constructor(data: Uint8Array, codec: Codec) {
    this.#data = data
    this.#view = new DataView(data.buffer, data.byteOffset, data.byteLength)
    this.#codec = codec
    try {
      this.#readDirectory()
    } catch (error) {
      if (error instanceof RangeError) throw notADocx('the zip file is truncated')
      throw error
    }
  }

  async read(name: string): Promise<string> {
    const xml = await this.readOptional(name)
    if (xml === undefined) throw notADocx(`no part named ${name}`)
    return xml
  }

  async readOptional(name: string): Promise<string | undefined> {
    const bytes = await this.readBytes(name)
    if (!bytes) return undefined
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      throw invalidXml('the text is not UTF-8')
    }
  }

  /** Returns nothing when the package has no such part. */
  async readBytes(name: string): Promise<Uint8Array | undefined> {
    const entry = this.#entries.get(name)
    if (!entry) return undefined
    try {
      const { offset, size, method } = entry
      if (this.#view.getUint32(offset, true) !== LOCAL_FILE) throw new Error('a part is misplaced')
      const start = offset + 30 + this.#view.getUint16(offset + 26, true) + this.#view.getUint16(offset + 28, true)
      const stored = this.#data.subarray(start, start + size)
      if (stored.length < size) throw new Error('the zip file is truncated')
      if (method === 0) return stored
      if (method === 8) return await this.#codec.inflateRaw(stored)
      throw new Error('a part uses an unknown compression')
    } catch (error) {
      throw notADocx((error as Error).message)
    }
  }

  /** The parts that change what the page shows, except the known ones. */
  unreadParts(known: ReadonlySet<string>): string[] {
    return [...this.#entries.keys()].filter((name) => !known.has(name) && VISIBLE_PARTS.some((part) => name.startsWith(part)))
  }

  #readDirectory(): void {
    const view = this.#view
    const end = this.#findEnd()
    const count = view.getUint16(end + 10, true)
    let at = view.getUint32(end + 16, true)
    for (let index = 0; index < count; index++) {
      if (view.getUint32(at, true) !== DIRECTORY_ENTRY) throw notADocx('the zip directory is damaged')
      const nameLength = view.getUint16(at + 28, true)
      const name = new TextDecoder().decode(this.#data.subarray(at + 46, at + 46 + nameLength))
      this.#entries.set(name, {
        method: view.getUint16(at + 10, true),
        size: view.getUint32(at + 20, true),
        offset: view.getUint32(at + 42, true),
      })
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    }
  }

  #findEnd(): number {
    const last = this.#data.length - END_SIZE
    for (let at = last; at >= Math.max(0, last - MAX_COMMENT); at--) {
      if (this.#view.getUint32(at, true) === END_OF_DIRECTORY) return at
    }
    throw notADocx('it is not a zip file')
  }
}
