import { invalidXml } from './errors.ts'

export const START = 0
export const END = 1
export const TEXT = 2
export const END_OF_FILE = 3
export type Token = typeof START | typeof END | typeof TEXT | typeof END_OF_FILE

const PREDEFINED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/** Elements that change nothing on the page. */
const INERT = new Set([
  // The next three apply to complex scripts only.
  'bCs',
  'iCs',
  'szCs',
  'bookmarkEnd',
  'bookmarkStart',
  'lang',
  'lastRenderedPageBreak',
  'noProof',
  'outlineLvl',
  'proofErr',
  'sdtPr',
])

/** Reads XML one token at a time. The fields describe the current token. */
export class XmlReader {
  /** The name of the current element, without its prefix. */
  name = ''
  text = ''
  unsupported = new Set<string>()
  readonly #xml: string
  readonly #open: string[] = []
  #at = 0
  #attributes = ''
  #closesNext = false

  constructor(xml: string) {
    this.#xml = xml
  }

  /** An empty element gives a start and an end. */
  next(): Token {
    if (this.#closesNext) {
      this.#closesNext = false
      return this.#close(this.#open.at(-1) ?? '')
    }
    const xml = this.#xml
    for (;;) {
      const at = this.#at
      if (at >= xml.length) return END_OF_FILE
      if (xml.charCodeAt(at) !== 60 /* < */) {
        const end = xml.indexOf('<', at)
        this.#at = end < 0 ? xml.length : end
        this.text = decode(xml.slice(at, this.#at))
        return TEXT
      }
      const kind = xml.charCodeAt(at + 1)
      if (kind === 47 /* / */) {
        const end = this.#find('>', at)
        this.#at = end + 1
        return this.#close(xml.slice(at + 2, end).trimEnd())
      }
      if (kind === 63 /* ? */) {
        this.#at = this.#find('?>', at) + 2
      } else if (kind === 33 /* ! */) {
        if (xml.startsWith('<![CDATA[', at)) {
          const end = this.#find(']]>', at)
          this.text = xml.slice(at + 9, end)
          this.#at = end + 3
          return TEXT
        }
        this.#at = xml.startsWith('<!--', at) ? this.#find('-->', at) + 3 : this.#find('>', at) + 1
      } else {
        return this.#start(at + 1)
      }
    }
  }

  /** The value of an attribute of the element that just started. The name includes its prefix. */
  attribute(name: string): string | undefined {
    const attributes = this.#attributes
    for (let at = attributes.indexOf(name); at >= 0; at = attributes.indexOf(name, at + 1)) {
      const isWhole = at === 0 || isSpace(attributes.charCodeAt(at - 1))
      const value = isWhole && /^\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(attributes.slice(at + name.length))
      if (value) return decode((value[1] ?? value[2] ?? '').replace(/[\t\n\r]/g, ' '))
    }
    return undefined
  }

  /** Nothing when the attribute is absent or unreadable. */
  number(name: string): number | undefined {
    const value = this.attribute(name)
    return value && /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(value) ? Number(value) : undefined
  }

  /** A toggle without a value is on. */
  isOn(): boolean {
    const value = this.attribute('w:val')
    return value !== '0' && value !== 'false' && value !== 'off'
  }

  /** Visits the start of each element until the parent ends. A visitor that does not consume an element
   * gets its children next. */
  children(parent: string, visit: (name: string) => void): void {
    for (;;) {
      const token = this.next()
      if (token === START) visit(this.name)
      else if (token === END && this.name === parent) return
      else if (token === END_OF_FILE) throw truncated()
    }
  }

  /** Visits the start of every element that is left, at any depth. */
  elements(visit: (name: string) => void): void {
    for (let token = this.next(); token !== END_OF_FILE; token = this.next()) if (token === START) visit(this.name)
  }

  /** The text up to the end of the current element. */
  readText(): string {
    const element = this.name
    let text = ''
    for (;;) {
      const token = this.next()
      if (token === TEXT) text += this.text
      else if (token === END && this.name === element) return text
      else if (token === END_OF_FILE) throw truncated()
    }
  }

  skip(): void {
    this.warn()
    this.skipSilently()
  }

  skipSilently(): void {
    const depth = this.#open.length
    while (this.#open.length >= depth) if (this.next() === END_OF_FILE) throw truncated()
  }

  warn(): void {
    if (!INERT.has(this.name)) this.unsupported.add(this.name)
  }

  warnAll(elements: Iterable<string>): void {
    for (const element of elements) this.unsupported.add(element)
  }

  /** Runs a read, then comes back to where the reader was. */
  ahead<T>(read: () => T): T {
    const { name, text } = this
    const [at, attributes, closesNext, open] = [this.#at, this.#attributes, this.#closesNext, [...this.#open]]
    const value = read()
    this.name = name
    this.text = text
    this.#at = at
    this.#attributes = attributes
    this.#closesNext = closesNext
    this.#open.splice(0, this.#open.length, ...open)
    return value
  }

  /** Runs a read, and returns the unsupported elements it met instead of reporting them. */
  capture<T>(read: () => T): [T, Set<string>] {
    const reported = this.unsupported
    this.unsupported = new Set()
    const value = read()
    const captured = this.unsupported
    this.unsupported = reported
    return [value, captured]
  }

  #start(from: number): Token {
    const xml = this.#xml
    let end = from
    let nameEnd = 0
    for (let quote = 0; ; end++) {
      const c = xml.charCodeAt(end)
      if (Number.isNaN(c)) throw truncated()
      if (quote) {
        if (c === quote) quote = 0
      } else if (c === 62 /* > */) break
      else if (c === 34 || c === 39) quote = c
      else if (!nameEnd && isSpace(c)) nameEnd = end
    }
    this.#at = end + 1
    this.#closesNext = xml.charCodeAt(end - 1) === 47
    if (this.#closesNext) end--
    const name = xml.slice(from, nameEnd || end)
    this.#attributes = nameEnd ? xml.slice(nameEnd, end) : ''
    this.#open.push(name)
    this.name = localName(name)
    return START
  }

  #close(name: string): Token {
    if (this.#open.pop() !== name) throw invalidXml(`the end tag ${name} matches no start tag`)
    this.name = localName(name)
    return END
  }

  #find(text: string, from: number): number {
    const at = this.#xml.indexOf(text, from)
    if (at < 0) throw truncated()
    return at
  }
}

const truncated = () => invalidXml('the document ends inside an element')
const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13
const localName = (name: string) => name.slice(name.indexOf(':') + 1)

function decode(text: string): string {
  const lines = text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text
  return lines.includes('&') ? lines.replace(/&([^;&]*);/g, (_, name: string) => entity(name)) : lines
}

function entity(name: string): string {
  if (!name.startsWith('#')) return PREDEFINED[name] ?? ''
  const code = name[1] === 'x' ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10)
  if (!(code > 0 && code <= 0x10ffff)) throw invalidXml(`the character reference &${name}; is not valid`)
  return String.fromCodePoint(code)
}
