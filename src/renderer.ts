import type { Codec } from './codec.ts'
import { type FontNeed, openDocument } from './document.ts'
import { type EmbeddedFont, readEmbeddedFonts } from './embedded.ts'
import { noFont } from './errors.ts'
import { type Font, readFont } from './font.ts'
import { type FontRequest, FontSet, describeRequest, isSameName } from './fonts.ts'
import { layOut } from './layout.ts'
import { writePdf } from './pdf.ts'
import { EMBEDDED, type FontSource } from './sources.ts'

/** A docx names its own fonts, so an untrusted one could otherwise trigger any number of requests. */
const MAX_FACES = 64

export type FontInput = Uint8Array | FontSource | typeof EMBEDDED

export interface RendererOptions {
  /** Tried in order. */
  readonly fonts: readonly FontInput[]
}

export interface Rendered {
  readonly pdf: Uint8Array
  readonly warnings: string[]
}

export interface Renderer {
  render(docx: Uint8Array): Promise<Rendered>
}

type Finder = (need: FontNeed, embedded: (request: FontRequest) => Promise<Font[]>) => Promise<Font[]>

export async function rendererFor({ fonts }: RendererOptions, codec: Codec): Promise<Renderer> {
  if (fonts.length === 0) throw noFont()
  const files: Font[] = []
  const finders: Finder[] = []
  for (const font of fonts) {
    if (font === EMBEDDED) {
      finders.push((need, embedded) => embedded(need))
    } else if (typeof font === 'function') {
      finders.push(cached(font, codec))
    } else if (font instanceof Uint8Array) {
      const file = await readFont(font, codec)
      files.push(file)
      finders.push(async (need) => (isExactly(file, need) ? [file] : []))
    } else {
      throw new TypeError('a font is a Uint8Array or a source such as fontsFrom()')
    }
  }
  return { render: (docx) => render(docx, files, finders, codec) }
}

async function render(
  docx: Uint8Array,
  files: readonly Font[],
  finders: readonly Finder[],
  codec: Codec,
): Promise<Rendered> {
  const document = await openDocument(docx, codec)
  const failures = new Map<string, string>()
  const embedded = embeddedIn(docx, codec)
  const needed = document.requiredFonts()
  const found = await Promise.all(needed.slice(0, MAX_FACES).map((need) => find(need, finders, embedded, failures)))
  const supplied = new FontSet()
  for (const file of files) supplied.add(file)
  for (const { family, fonts } of found.flat()) for (const font of fonts) supplied.add(font, family)
  if (supplied.isEmpty && needed.length > 0) {
    throw new Error([`no font found for ${needed.map(describeRequest).join(', ')}`, ...failures.values()].join('; '))
  }
  const layout = layOut(document, supplied)
  return { pdf: await writePdf(layout, codec), warnings: [...layout.warnings, ...failures.values()] }
}

/** Tries the exact family in every source, then each substitute. */
async function find(
  need: FontNeed,
  finders: readonly Finder[],
  embedded: (request: FontRequest) => Promise<Font[]>,
  failures: Map<string, string>,
): Promise<{ family: string; fonts: Font[] }[]> {
  for (const family of [need.family, ...need.substitutes]) {
    for (const [index, finder] of finders.entries()) {
      const request = { ...need, family }
      try {
        const fonts = await finder(request, embedded)
        if (fonts.length > 0) return [{ family, fonts }]
      } catch (error) {
        const { message } = error as Error
        const cause = `${index} ${message}`
        if (!failures.has(cause)) {
          failures.set(cause, `font source failed for ${describeRequest(request)}: ${message}`)
        }
      }
    }
  }
  return []
}

/** Keeps the answers of a source and the files it loaded. */
function cached(source: FontSource, codec: Codec): Finder {
  const answer = keepingSuccesses(async (request: FontRequest) => {
    const found = await source(request)
    if (!found) return []
    if (found instanceof Uint8Array) {
      const font = await readFont(found, codec)
      return [{ covers: () => true, load: async () => font }]
    }
    return found.map((part) => {
      const load = keepingSuccesses(async (_: FontRequest) => readFont(await part.load(), codec))
      return { covers: (codePoint: number) => part.covers(codePoint), load: () => load(request) }
    })
  })
  return async ({ family, bold, italic, characters }) => {
    // An empty paragraph draws nothing, but the font gives its height.
    const codePoints = Array.from(` ${characters}`, (character) => character.codePointAt(0) ?? 0)
    const parts = (await answer({ family, bold, italic })).filter(({ covers }) => codePoints.some(covers))
    return Promise.all(parts.map(({ load }) => load()))
  }
}

/** Calls once per request, but again after a failure: a refused permission may be granted later. */
function keepingSuccesses<T>(call: (request: FontRequest) => Promise<T>): (request: FontRequest) => Promise<T> {
  const answers = new Map<string, Promise<T>>()
  return (request) => {
    const key = JSON.stringify([request.family.toLowerCase(), request.bold, request.italic])
    const known = answers.get(key)
    if (known) return known
    const answer = call(request)
    answers.set(key, answer)
    answer.catch(() => answers.delete(key))
    return answer
  }
}

/** Reads the fonts of one document at the first request. */
function embeddedIn(docx: Uint8Array, codec: Codec): (request: FontRequest) => Promise<Font[]> {
  let faces: Promise<EmbeddedFont[]> | undefined
  return async (request) => {
    faces ??= readEmbeddedFonts(docx, codec)
    const face = (await faces).find(
      ({ family, bold, italic }) =>
        isSameName(family, request.family) && bold === request.bold && italic === request.italic,
    )
    return face ? [await readFont(face.file, codec)] : []
  }
}

const isExactly = (font: Font, { family, bold, italic }: FontRequest) =>
  isSameName(font.family, family) && font.bold === bold && font.italic === italic
